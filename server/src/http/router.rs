use super::{board, dashboard, live, progress, projects, session, units, work_types};
use crate::{AppState, Error, Result, error::INVALID, mcp};
use axum::{
    Router,
    extract::{DefaultBodyLimit, Request, State},
    http::{HeaderValue, StatusCode, header::*},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{any, get, post},
};

pub(crate) fn router(state: AppState) -> Router {
    let project = Router::new()
        .route("/rename", post(projects::rename))
        .route(
            "/lead-token",
            get(projects::lead_status).post(projects::issue),
        )
        .route("/lead-token/revoke", post(projects::revoke))
        .route("/board", get(board::get))
        .route("/progress", get(progress::list))
        .route("/work-types", get(work_types::list).post(work_types::set))
        .route("/units/members", post(units::members))
        .route("/units/avatar", post(units::avatar))
        .route("/live", get(live::current))
        .route("/live-stream", get(live::stream));
    let admin = Router::new()
        .route("/api/projects", get(projects::list).post(projects::create))
        .nest("/api/projects/{slug}", project)
        .route_layer(middleware::from_fn_with_state(state.clone(), admin_session));
    let app = Router::new()
        .route("/api/health", get(session::health))
        .route("/api/session", get(session::current).post(session::login))
        .route("/api/setup", post(session::setup))
        .route("/api/session/password", post(session::password))
        .route("/api/session/logout", post(session::logout))
        .route("/projects/{slug}/mcp", any(mcp::handle))
        .merge(admin)
        .merge(dashboard::routes())
        .layer(DefaultBodyLimit::max(65536))
        .layer(middleware::from_fn_with_state(state.clone(), guard));
    let app = app.with_state(state.clone());
    // Normalize before Axum matches routes. Proxies may already strip the base path.
    Router::new()
        .fallback_service(app)
        .layer(middleware::from_fn_with_state(state, normalize_path))
}

async fn normalize_path(
    State(state): State<AppState>,
    mut req: Request,
    next: Next,
) -> Result<Response> {
    let uri = req.uri();
    let path = uri
        .path()
        .strip_prefix(&state.config.base)
        .filter(|v| v.is_empty() || v.starts_with('/'))
        .unwrap_or(uri.path());
    let path = path.strip_suffix('/').unwrap_or(path);
    let path = if path.is_empty() { "/" } else { path };
    if path != uri.path() {
        let target = match uri.query() {
            Some(q) => format!("{path}?{q}"),
            None => path.to_owned(),
        };
        *req.uri_mut() = target.parse().map_err(|_| INVALID)?;
    }
    Ok(next.run(req).await)
}

async fn admin_session(
    State(state): State<AppState>,
    mut req: Request,
    next: Next,
) -> Result<Response> {
    let (key, current) = session::signed_in(&state, req.headers()).await?;
    if current.user.temporary {
        return Err(Error::Forbidden("Change your initial password first"));
    }
    req.extensions_mut()
        .insert(super::Admin { db: state.db, key });
    Ok(next.run(req).await)
}

async fn guard(State(state): State<AppState>, req: Request, next: Next) -> Response {
    let headers = req.headers();
    let host = headers
        .get(HOST)
        .and_then(|v| v.to_str().ok())
        .map(str::to_ascii_lowercase);
    let bad_origin = headers
        .get_all(ORIGIN)
        .iter()
        .any(|v| !state.config.origins.iter().any(|o| v == o));
    let path = req.uri().path();
    let bad_query = req.uri().query().is_some_and(|q| !q.is_empty())
        && path.starts_with("/api/")
        && !(req.method() == "GET"
            && (path.ends_with("/progress") || path.ends_with("/work-types")));
    let mut response = if host.is_none_or(|h| !state.config.hosts.contains(&h)) || bad_origin {
        Error::Forbidden("Request origin not allowed").into_response()
    } else if bad_query {
        INVALID.into_response()
    } else if headers
        .get(CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok()?.parse::<usize>().ok())
        .is_some_and(|n| n > 65536)
    {
        (
            StatusCode::PAYLOAD_TOO_LARGE,
            axum::Json(serde_json::json!({"error":"Request body too large"})),
        )
            .into_response()
    } else {
        next.run(req).await
    };
    let h = response.headers_mut();
    h.insert(CACHE_CONTROL, HeaderValue::from_static("no-store"));
    h.insert(REFERRER_POLICY, HeaderValue::from_static("no-referrer"));
    h.insert(X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    h.insert(
        CONTENT_SECURITY_POLICY,
        HeaderValue::from_static(concat!(
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; ",
            "img-src 'self' data:; object-src 'none'; font-src 'self'; ",
            "frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
        )),
    );
    response
}
