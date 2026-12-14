use crate::AppState;
use axum::Router;

#[cfg(not(feature = "dashboard"))]
pub(super) fn routes() -> Router<AppState> {
    Router::new()
}

#[cfg(feature = "dashboard")]
pub(super) fn routes() -> Router<AppState> {
    use axum::{
        extract::{Path, State},
        http::{HeaderMap, StatusCode, header},
        response::{Html, IntoResponse, Response},
        routing::get,
    };
    #[derive(rust_embed::RustEmbed)]
    #[folder = "../dist/"]
    struct Assets;
    async fn index(State(state): State<AppState>) -> Response {
        let Some(asset) = Assets::get("index.html") else {
            return StatusCode::NOT_FOUND.into_response();
        };
        // Vite emits relative asset URLs and data-base="./". Resolve both for deep links.
        let html = String::from_utf8_lossy(&asset.data);
        Html(html.replace("=\"./", &format!("=\"{}/", state.config.base))).into_response()
    }

    fn file(path: &str) -> Response {
        match Assets::get(path) {
            None => StatusCode::NOT_FOUND.into_response(),
            Some(asset) => {
                let mime = mime_guess::from_path(path).first_or_octet_stream();
                (
                    [(header::CONTENT_TYPE, mime.to_string())],
                    asset.data.into_owned(),
                )
                    .into_response()
            }
        }
    }
    Router::new()
        .route("/", get(index))
        .route("/index.html", get(index))
        .route(
            "/assets/{*path}",
            get(|Path(path): Path<String>| async move { file(&format!("assets/{path}")) }),
        )
        .route(
            "/projects/{slug}",
            get(
                |state: State<AppState>, Path(slug): Path<String>, headers: HeaderMap| async move {
                    if crate::validation::id(&slug)
                        && headers
                            .get(header::ACCEPT)
                            .and_then(|v| v.to_str().ok())
                            .is_some_and(|v| v.contains("text/html"))
                    {
                        index(state).await
                    } else {
                        StatusCode::NOT_FOUND.into_response()
                    }
                },
            ),
        )
}
