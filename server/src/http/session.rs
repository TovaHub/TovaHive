use super::{Empty, Input};
use crate::{
    AppState, Error, Result,
    auth::{
        self,
        session::{
            Account, LOGIN, NORMAL, Session, TEMPORARY, credentials, encode, read, replace, verify,
        },
    },
    now,
    validation::require,
};
use axum::{
    Json,
    extract::{ConnectInfo, State},
    http::{HeaderMap, header::*},
    response::{IntoResponse, Response},
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{net::SocketAddr, time::Instant};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Credentials {
    username: String,
    password: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct Change {
    current_password: String,
    new_password: String,
}

fn cookie(headers: &HeaderMap) -> Option<&str> {
    headers
        .get(COOKIE)?
        .to_str()
        .ok()?
        .split(';')
        .find_map(|v| v.trim().strip_prefix("staff_manager="))
        .filter(|v| auth::valid_secret(v))
}

pub(super) fn key(headers: &HeaderMap) -> Option<String> {
    cookie(headers).map(auth::digest)
}

pub(super) async fn signed_in(state: &AppState, headers: &HeaderMap) -> Result<(String, Session)> {
    let key = key(headers).ok_or(LOGIN)?;
    state
        .db
        .call(move |db| {
            read(db, &key, false)?
                .map(|session| (key, session))
                .ok_or(LOGIN)
        })
        .await
}

fn view(user: &Account) -> Json<Value> {
    Json(json!({
        "authenticated": true,
        "passwordChangeRequired": user.temporary,
        "user": {
            "id": user.id,
            "username": user.username,
            "displayName": user.display_name,
        }
    }))
}

fn with_cookie(state: &AppState, secret: &str, seconds: i64, body: Json<Value>) -> Response {
    let secure = if state.config.secure { "; Secure" } else { "" };
    let cookie = format!(
        "staff_manager={secret}; Max-Age={seconds}; Path={}/; HttpOnly; SameSite=Strict{secure}",
        state.config.base
    );
    ([(SET_COOKIE, cookie)], body).into_response()
}

fn signed_out(state: &AppState) -> Response {
    with_cookie(state, "", 0, Json(json!({"authenticated":false})))
}

pub(super) async fn health(State(state): State<AppState>) -> Result<Json<Value>> {
    state
        .db
        .call(|db| {
            db.prepare("SELECT 1 FROM projects LIMIT 1")?.exists([])?;
            Ok(())
        })
        .await?;
    Ok(Json(json!({"ok":true})))
}

pub(super) async fn current(State(state): State<AppState>, headers: HeaderMap) -> Result<Response> {
    let secret = cookie(&headers);
    let key = secret.map(auth::digest);
    let setup = state.config.local_setup;
    let (current, needs_setup) = state
        .db
        .call(move |db| {
            let current = match key {
                Some(key) => read(db, &key, true)?,
                None => None,
            };
            let needs_setup = current.is_none() && setup && auth::session::needs_setup(db)?;
            Ok((current, needs_setup))
        })
        .await?;
    let anonymous = || {
        if needs_setup {
            Json(json!({"authenticated":false, "setupRequired":true})).into_response()
        } else {
            Json(json!({"authenticated":false})).into_response()
        }
    };
    let (Some(secret), Some(current)) = (secret, current) else {
        return Ok(anonymous());
    };
    if current.user.temporary {
        return Ok(view(&current.user).into_response());
    }
    let remaining = (current.expires - now() + 999) / 1000;
    if remaining <= 0 {
        return Ok(anonymous());
    }
    Ok(with_cookie(&state, secret, remaining, view(&current.user)))
}

// Hold the permit on the blocking thread even if the HTTP client disconnects.
async fn password_job<T: Send + 'static>(
    state: &AppState,
    name: String,
    work: impl FnOnce() -> Result<T> + Send + 'static,
) -> Result<T> {
    let permit = state
        .password_slots
        .clone()
        .try_acquire_owned()
        .map_err(|_| Error::Limited)?;
    let failures = state.failures.clone();
    tokio::task::spawn_blocking(move || {
        let _guard = permit;
        {
            let mut counts = failures.blocking_lock();
            counts.retain(|_, (start, _)| start.elapsed().as_secs() < 60);
            if counts.get(&name).is_some_and(|(_, count)| *count >= 12) {
                return Err(Error::Limited);
            }
        }
        let result = work();
        let mut counts = failures.blocking_lock();
        match &result {
            Err(Error::Unauthorized(_)) => {
                counts.entry(name).or_insert_with(|| (Instant::now(), 0)).1 += 1;
            }
            Ok(_) => {
                counts.remove(&name);
            }
            _ => {}
        }
        result
    })
    .await
    .map_err(|_| Error::Unavailable)?
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct FirstAdmin {
    password: String,
}

pub(super) async fn setup(
    State(state): State<AppState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Input(input): Input<FirstAdmin>,
) -> Result<Response> {
    let local_peer =
        peer.ip().is_loopback() || matches!(peer.ip(), std::net::IpAddr::V4(ip) if ip.is_private());
    let host = headers.get(HOST).and_then(|v| v.to_str().ok());
    let origin = headers
        .get(ORIGIN)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.strip_prefix("http://"));
    if !state.config.local_setup || !local_peer || origin.is_none() || origin != host {
        return Err(Error::Forbidden("Complete setup on the local dashboard"));
    }
    if !state.db.call(|db| auth::session::needs_setup(db)).await? {
        return Err(Error::Conflict("Setup is complete. Sign in to continue."));
    }
    let hash = password_job(&state, "admin".into(), move || {
        encode(&input.password, false)
    })
    .await?;
    let secret = auth::secret();
    let key = auth::digest(&secret);
    let admin = state
        .db
        .call(move |db| auth::session::create_admin(db, &hash, &key))
        .await?;
    Ok(with_cookie(&state, &secret, NORMAL, view(&admin)))
}

pub(super) async fn login(
    State(state): State<AppState>,
    headers: HeaderMap,
    Input(input): Input<Credentials>,
) -> Result<Response> {
    let name = input.username.trim().to_lowercase();
    require(
        (2..=64).contains(&name.encode_utf16().count())
            && (1..=250).contains(&input.password.encode_utf16().count()),
    )?;
    let account_name = name.clone();
    let found = state
        .db
        .call(move |db| credentials(db, &account_name, false))
        .await?;
    let user = password_job(&state, name, move || {
        let verified = verify(
            &input.password,
            found.as_ref().map(|(_, hash)| hash.as_str()),
        )?;
        found
            .filter(|_| verified)
            .map(|(u, _)| u)
            .ok_or(Error::Unauthorized("Invalid username or password"))
    })
    .await?;
    let age = if user.temporary { TEMPORARY } else { NORMAL };
    let secret = auth::secret();
    let id = auth::digest(&secret);
    let previous = key(&headers);
    let body = view(&user);
    state
        .db
        .call(move |db| {
            crate::db::write(db, |tx| auth::session::login(tx, previous, &id, &user, age))
        })
        .await?;
    Ok(with_cookie(&state, &secret, age, body))
}

pub(super) async fn logout(
    State(state): State<AppState>,
    headers: HeaderMap,
    Input(_): Input<Empty>,
) -> Result<Response> {
    if let Some(id) = key(&headers) {
        state
            .db
            .call(move |db| {
                db.execute("DELETE FROM sessions WHERE id=?", [id])?;
                Ok(())
            })
            .await?;
    }
    Ok(signed_out(&state))
}

pub(super) async fn password(
    State(state): State<AppState>,
    headers: HeaderMap,
    Input(input): Input<Change>,
) -> Result<Response> {
    let host = headers.get(HOST).and_then(|v| v.to_str().ok());
    let origin = headers
        .get(ORIGIN)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.split_once("://"))
        .map(|(_, h)| h);
    if origin.is_none() || host != origin {
        return Err(Error::Forbidden(
            "Password changes require a same-origin request",
        ));
    }
    let (key, session) = signed_in(&state, &headers).await?;
    let user = session.user;
    require((1..=250).contains(&input.current_password.encode_utf16().count()))?;
    let name = user.username.clone();
    let (account, original) = state
        .db
        .call(move |db| credentials(db, &name, false)?.ok_or(LOGIN))
        .await?;
    if user.id != account.id || user.version != account.version {
        return Err(LOGIN);
    }
    let hash = password_job(&state, account.username, move || {
        if !verify(&input.current_password, Some(&original))? {
            return Err(Error::Unauthorized("Incorrect current password"));
        }
        if input.current_password == input.new_password {
            return Err(Error::Invalid(
                "The new password must differ from the current password",
            ));
        }
        encode(&input.new_password, false)
    })
    .await?;
    state
        .db
        .call(move |db| {
            crate::db::write(db, |tx| {
                read(tx, &key, false)?.ok_or(LOGIN)?;
                replace(tx, &user, &hash)
            })
        })
        .await?;
    Ok(signed_out(&state))
}

#[tokio::test]
async fn password_failures_are_account_scoped_and_expire() {
    use std::time::Duration;
    let (_dir, state) = AppState::for_test();
    let attempt = |name: &str| password_job(&state, name.to_owned(), || Ok(()));
    let wrong = || password_job(&state, "alice".into(), || Err::<(), _>(LOGIN));
    for _ in 0..11 {
        assert!(matches!(wrong().await, Err(Error::Unauthorized(_))));
    }
    let invalid = password_job(&state, "alice".into(), || {
        Err::<(), _>(Error::Invalid("invalid input"))
    });
    assert!(matches!(invalid.await, Err(Error::Invalid(_))));
    assert!(matches!(wrong().await, Err(Error::Unauthorized(_))));
    attempt("bob").await.unwrap();
    assert!(matches!(attempt("alice").await, Err(Error::Limited)));
    state.failures.lock().await.get_mut("alice").unwrap().0 -= Duration::from_secs(61);
    attempt("alice").await.unwrap();
    wrong().await.unwrap_err();
    attempt("alice").await.unwrap();
    assert!(state.failures.lock().await.is_empty());
}
