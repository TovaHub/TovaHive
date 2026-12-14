mod board;
mod dashboard;
mod live;
mod progress;
mod projects;
mod router;
mod session;
mod units;
mod work_types;
pub(crate) use router::router;

use crate::{AppState, Error, Result, db::projects::Project, error::INVALID};
use axum::{
    Json,
    extract::{FromRequest, FromRequestParts, Path, Request},
    http::{StatusCode, request::Parts},
    response::{IntoResponse, Response},
};
use serde::de::DeserializeOwned;
use serde_json::json;

impl Error {
    pub(crate) fn status(&self) -> StatusCode {
        match self {
            Self::Invalid(_) => StatusCode::BAD_REQUEST,
            Self::Unauthorized(_) => StatusCode::UNAUTHORIZED,
            Self::Forbidden(_) => StatusCode::FORBIDDEN,
            Self::Missing(_) => StatusCode::NOT_FOUND,
            Self::Conflict(_) => StatusCode::CONFLICT,
            Self::Limited => StatusCode::TOO_MANY_REQUESTS,
            Self::Unavailable => StatusCode::SERVICE_UNAVAILABLE,
        }
    }
}

impl IntoResponse for Error {
    fn into_response(self) -> Response {
        (self.status(), Json(json!({"error":self.to_string()}))).into_response()
    }
}

struct Input<T>(T);
impl<T: DeserializeOwned> FromRequest<AppState> for Input<T> {
    type Rejection = Error;
    async fn from_request(req: Request, state: &AppState) -> Result<Self> {
        // Serde also accepts positional arrays for structs. The API accepts objects only.
        let Json(body) =
            Json::<serde_json::Map<String, serde_json::Value>>::from_request(req, state)
                .await
                .map_err(|_| INVALID)?;
        serde_json::from_value(serde_json::Value::Object(body))
            .map(Self)
            .map_err(|_| INVALID)
    }
}

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Empty {}

#[derive(Clone)]
struct Admin {
    db: crate::db::Database,
    key: String,
}

impl Admin {
    // The session can expire or be revoked while an authenticated request is queued.
    async fn write<T: Send + 'static>(
        self,
        f: impl FnOnce(&rusqlite::Transaction<'_>) -> Result<T> + Send + 'static,
    ) -> Result<T> {
        use crate::auth::session::{LOGIN, read};
        self.db
            .call(move |db| {
                crate::db::write(db, |tx| {
                    read(tx, &self.key, false)?
                        .filter(|s| !s.user.temporary)
                        .ok_or(LOGIN)?;
                    f(tx)
                })
            })
            .await
    }
}

struct AdminProject(Project);
impl FromRequestParts<AppState> for AdminProject {
    type Rejection = Error;
    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self> {
        let Path(slug) = Path::<String>::from_request_parts(parts, state)
            .await
            .map_err(|_| INVALID)?;
        let project = state.db.call(move |db| Project::find(db, slug)).await?;
        Ok(Self(project))
    }
}

#[cfg(test)]
mod tests;
