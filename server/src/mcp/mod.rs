//! A request gets a fresh actor and the same role-specific router for discovery and execution.
mod employees;
mod live;
mod progress;
mod units;
mod work_types;

use crate::{
    AppState, Error, Result,
    auth::{self, Actor},
    db,
};
use axum::{
    Json,
    body::{self, Body},
    extract::{Path, Request, State},
    http::{Method, StatusCode, header},
    response::{IntoResponse, Response},
};
use rmcp::{
    ErrorData, RoleServer, ServerHandler,
    handler::server::{router::tool::ToolRouter, tool::ToolCallContext},
    model::{
        CallToolRequestParams, CallToolResult, Content, ListToolsResult, PaginatedRequestParams,
        ServerCapabilities, ServerInfo,
    },
    service::RequestContext,
    transport::streamable_http_server::{
        StreamableHttpServerConfig, StreamableHttpService, session::local::LocalSessionManager,
    },
};
use rusqlite::Connection;
use serde::Serialize;
use serde_json::json;
use std::sync::Arc;

struct Server {
    state: AppState,
    actor: Actor,
    tools: ToolRouter<Self>,
}

impl Server {
    fn new(state: AppState, actor: Actor) -> Self {
        let mut tools = Self::reports() + Self::catalog();
        if actor.is_lead() {
            tools = tools + Self::employees() + Self::groups() + Self::history();
        } else {
            tools += Self::hooks();
        }
        if actor.manages_types() {
            tools += Self::edit_types();
        }
        Self {
            state,
            actor,
            tools,
        }
    }

    async fn query<T: Serialize + Send + 'static>(
        &self,
        f: impl FnOnce(&Actor, &Connection) -> Result<T> + Send + 'static,
    ) -> CallToolResult {
        let actor = self.actor.clone();
        output(
            self.state
                .db
                .call(move |db| {
                    let tx = db.transaction()?;
                    actor.revalidate(&tx)?;
                    f(&actor, &tx)
                })
                .await,
        )
    }

    async fn write<T: Serialize + Send + 'static>(
        &self,
        f: impl FnOnce(&Actor, &rusqlite::Transaction<'_>) -> Result<T> + Send + 'static,
    ) -> CallToolResult {
        let actor = self.actor.clone();
        let result = self
            .state
            .db
            .call(move |db| {
                db::write(db, |tx| {
                    // A credential can be rotated while a request waits for the writer.
                    actor.revalidate(tx)?;
                    f(&actor, tx)
                })
            })
            .await;
        output(result)
    }

    fn publish(&self, result: &CallToolResult) {
        if result.is_error != Some(true) {
            self.state.changed(self.actor.project.slug());
        }
    }
}

fn failure(error: Error) -> CallToolResult {
    CallToolResult::error(vec![Content::text(error.to_string())])
}

fn output<T: Serialize>(result: Result<T>) -> CallToolResult {
    match result.and_then(|v| serde_json::to_value(v).map_err(|_| Error::Unavailable)) {
        Ok(value) => CallToolResult::structured(value),
        Err(e) => failure(e),
    }
}

impl ServerHandler for Server {
    fn get_info(&self) -> ServerInfo {
        ServerInfo::new(ServerCapabilities::builder().enable_tools().build()).with_server_info(
            rmcp::model::Implementation::new("tovahive", env!("CARGO_PKG_VERSION")),
        )
    }

    async fn list_tools(
        &self,
        _: Option<PaginatedRequestParams>,
        _: RequestContext<RoleServer>,
    ) -> std::result::Result<ListToolsResult, ErrorData> {
        Ok(ListToolsResult {
            tools: self.tools.list_all(),
            ..Default::default()
        })
    }

    async fn call_tool(
        &self,
        request: CallToolRequestParams,
        ctx: RequestContext<RoleServer>,
    ) -> std::result::Result<CallToolResult, ErrorData> {
        if !self.tools.has_route(&request.name) {
            return Ok(failure(Error::Forbidden(
                "You do not have permission to use this tool",
            )));
        }
        // Optional means omitted in the original MCP contract. No tool accepts null.
        if request
            .arguments
            .as_ref()
            .is_some_and(|args| args.values().any(serde_json::Value::is_null))
        {
            return Ok(failure(crate::error::INVALID));
        }
        // Do not expose parser diagnostics or raw input to a tool caller.
        Ok(self
            .tools
            .call(ToolCallContext::new(self, request, ctx))
            .await
            .unwrap_or_else(|_| failure(crate::error::INVALID)))
    }
}

fn rejection(status: StatusCode, message: &str) -> Response {
    let body = json!({
        "jsonrpc": "2.0",
        "id": null,
        "error": {
            "code": -32000,
            "message": message,
            "data": { "status": status.as_u16() }
        }
    });
    let mut r = (status, Json(body)).into_response();
    if status == StatusCode::UNAUTHORIZED {
        r.headers_mut().insert(
            header::WWW_AUTHENTICATE,
            header::HeaderValue::from_static("Bearer realm=\"TovaHive\""),
        );
    }
    if status == StatusCode::METHOD_NOT_ALLOWED {
        r.headers_mut()
            .insert(header::ALLOW, header::HeaderValue::from_static("POST"));
    }
    r
}

pub(crate) async fn handle(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    request: Request,
) -> Response {
    let Some((_, token)) = request
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.split_once(' '))
        .filter(|(s, t)| s.eq_ignore_ascii_case("bearer") && auth::valid_secret(t))
    else {
        return rejection(StatusCode::UNAUTHORIZED, "Invalid employee token");
    };
    let hash = auth::digest(token);
    let actor = match state
        .db
        .call(move |db| Actor::authenticate(db, slug, hash))
        .await
    {
        Ok(a) => a,
        Err(e) => return rejection(e.status(), &e.to_string()),
    };
    if request.method() != Method::POST {
        return rejection(StatusCode::METHOD_NOT_ALLOWED, "Use POST for this endpoint");
    }
    let (parts, content) = request.into_parts();
    let Ok(bytes) = body::to_bytes(content, 65536).await else {
        return rejection(StatusCode::PAYLOAD_TOO_LARGE, "Request body too large");
    };
    // Host and Origin are checked against the exact deployment origins in http::router.
    let options = StreamableHttpServerConfig::default()
        .with_stateful_mode(false)
        .with_json_response(true)
        .with_allowed_hosts(state.config.hosts.clone())
        .with_allowed_origins(state.config.origins.clone());
    let transport = StreamableHttpService::new(
        move || Ok(Server::new(state.clone(), actor.clone())),
        Arc::new(LocalSessionManager::default()),
        options,
    );
    transport
        .handle(Request::from_parts(parts, Body::from(bytes)))
        .await
        .into_response()
}

#[tokio::test]
async fn queued_tools_recheck_the_authenticated_actor() {
    let (dir, state) = AppState::for_test();
    let db = db::open(&dir.path().join("test.sqlite")).unwrap();
    let project = db::projects::create(&db, "demo", "Demo").unwrap();
    let token = project.issue_lead(&db).unwrap();
    let actor = Actor::authenticate(&db, "demo".into(), auth::digest(token)).unwrap();
    let server = Server::new(state, actor);
    let query = || server.query(|actor, db| actor.project.units(db, None));
    assert_ne!(query().await.is_error, Some(true));
    project.revoke_lead(&db).unwrap();
    assert_eq!(query().await.is_error, Some(true));
    let write = server
        .write(|actor, tx| actor.project.rename(tx, "Unexpected"))
        .await;
    assert_eq!(write.is_error, Some(true));
    let name: String = db
        .query_row("SELECT name FROM projects", [], |r| r.get(0))
        .unwrap();
    assert_eq!(name, "Demo");
}
