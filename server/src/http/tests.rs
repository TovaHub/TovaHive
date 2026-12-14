use super::router;
use crate::{AppState, db};
use axum::{
    Router,
    body::{Body, to_bytes},
    http::{Method, Request, StatusCode},
    response::Response,
};
use serde_json::{Value, json};
use tower::ServiceExt;

fn app() -> (tempfile::TempDir, Router) {
    let (dir, state) = AppState::for_test();
    (dir, router(state))
}

fn request(path: &str) -> axum::http::request::Builder {
    Request::builder()
        .uri(path)
        .header("Host", "localhost:3302")
}

async fn send(app: &Router, request: Request<Body>) -> Response {
    app.clone().oneshot(request).await.unwrap()
}

async fn json_body(response: Response) -> Value {
    let bytes = to_bytes(response.into_body(), 65536).await.unwrap();
    serde_json::from_slice(&bytes).unwrap()
}

#[tokio::test]
async fn checks_host_origin_and_body_limits_on_both_paths() {
    let (_dir, app) = app();
    for path in ["/api/health", "/team/api/health"] {
        let response = send(&app, request(path).body(Body::empty()).unwrap()).await;
        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(response.headers()["cache-control"], "no-store");
        assert_eq!(json_body(response).await, json!({"ok":true}));
        let response = send(
            &app,
            Request::builder()
                .uri(path)
                .header("Host", "unexpected.invalid")
                .body(Body::empty())
                .unwrap(),
        )
        .await;
        assert_eq!(response.status(), StatusCode::FORBIDDEN);
        let response = send(
            &app,
            request(path)
                .header("Origin", "https://unexpected.invalid")
                .body(Body::empty())
                .unwrap(),
        )
        .await;
        assert_eq!(response.status(), StatusCode::FORBIDDEN);
    }
    let response = send(
        &app,
        request("/api/session")
            .method(Method::POST)
            .header("Content-Length", "65537")
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert_eq!(response.status(), StatusCode::PAYLOAD_TOO_LARGE);
}

#[tokio::test]
async fn unauthenticated_clients_cannot_access_project_routes_or_tools() {
    let (_dir, app) = app();
    for path in [
        "/api/projects",
        "/api/projects/demo/board",
        "/api/projects/demo/live-stream",
        "/projects/demo/mcp",
    ] {
        let response = send(&app, request(path).body(Body::empty()).unwrap()).await;
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED, "{path}");
    }
}
#[cfg(feature = "dashboard")]
#[tokio::test]
async fn embeds_dashboard_and_plugin_but_not_the_source_tree() {
    let (_dir, app) = app();
    for path in [
        "/",
        "/index.html",
        "/team/",
        "/projects/demo/",
        "/assets/tovahive-codex.tar.gz",
    ] {
        let response = send(
            &app,
            request(path)
                .header("accept", "text/html")
                .body(Body::empty())
                .unwrap(),
        )
        .await;
        assert_eq!(response.status(), StatusCode::OK, "{path}");
        assert!(
            !to_bytes(response.into_body(), 16_000_000)
                .await
                .unwrap()
                .is_empty()
        );
    }
    for path in [
        "/.env",
        "/Cargo.toml",
        "/projects/demo/",
        "/assets/../Cargo.toml",
    ] {
        assert_eq!(
            send(&app, request(path).body(Body::empty()).unwrap())
                .await
                .status(),
            StatusCode::NOT_FOUND
        );
    }
}

async fn mcp(app: &Router, token: &str, method: &str, params: Value) -> Value {
    let body = json!({"jsonrpc":"2.0","id":1,"method":method,"params":params});
    let request = request("/projects/demo/mcp")
        .method("POST")
        .header("Authorization", format!("Bearer {token}"))
        .header("Content-Type", "application/json")
        .header("Accept", "application/json, text/event-stream")
        .body(Body::from(body.to_string()))
        .unwrap();
    let response = send(app, request).await;
    assert_eq!(response.status(), StatusCode::OK);
    json_body(response).await["result"].take()
}

#[tokio::test]
async fn lead_and_employee_use_real_tool_schemas_and_scoped_permissions() {
    let (dir, app) = app();
    let db = db::open(&dir.path().join("test.sqlite")).unwrap();
    let project = db::projects::create(&db, "demo", "Demo").unwrap();
    let lead = project.issue_lead(&db).unwrap();
    let tools = mcp(&app, &lead, "tools/list", json!({})).await;
    let tools = tools["tools"].as_array().unwrap();
    assert_eq!(tools.len(), 11);
    let unit = tools.iter().find(|t| t["name"] == "set_unit").unwrap();
    let properties = &unit["inputSchema"]["properties"];
    assert!(properties.get("expectedRevision").is_some());
    assert!(properties.get("updatedAt").is_none());
    let input = json!({"id":"editor","name":"Editor","role":"Review","kind":"support"});
    let created = mcp(
        &app,
        &lead,
        "tools/call",
        json!({"name":"upsert_employee","arguments":input}),
    )
    .await;
    assert_eq!(created["structuredContent"]["id"], "editor");
    let issued = mcp(
        &app,
        &lead,
        "tools/call",
        json!({"name":"issue_employee_token","arguments":{"employeeId":"editor"}}),
    )
    .await;
    let token = issued["structuredContent"]["token"].as_str().unwrap();
    let tools = mcp(&app, token, "tools/list", json!({})).await;
    assert_eq!(tools["tools"].as_array().unwrap().len(), 4);
    let denied = mcp(
        &app,
        token,
        "tools/call",
        json!({"name":"list_units","arguments":{}}),
    )
    .await;
    assert_eq!(denied["isError"], true);
    let report = json!({"name":"report_progress","arguments":{"event_key":"first","summary":"Reviewed draft"}});
    let first = mcp(&app, token, "tools/call", report.clone()).await;
    let retry = mcp(&app, token, "tools/call", report.clone()).await;
    assert_eq!(first["structuredContent"]["employee_id"], "editor");
    assert_eq!(first["structuredContent"], retry["structuredContent"]);
    db.execute(
        "UPDATE employees SET name='Renamed' WHERE project='demo' AND id='editor'",
        [],
    )
    .unwrap();
    let renamed = mcp(&app, token, "tools/call", report).await;
    let mut expected = first["structuredContent"].clone();
    expected["employee_name"] = json!("Renamed");
    assert_eq!(renamed["structuredContent"], expected);
    let page = mcp(
        &app,
        &lead,
        "tools/call",
        json!({"name":"list_progress","arguments":{}}),
    )
    .await;
    assert_eq!(
        page["structuredContent"]["events"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
}

#[tokio::test]
async fn an_admin_write_cannot_outlive_its_session() {
    use crate::{Error, auth};
    let (dir, state) = AppState::for_test();
    let db = db::open(&dir.path().join("test.sqlite")).unwrap();
    let key = auth::digest(auth::secret());
    db.execute_batch(
        "INSERT INTO accounts VALUES ('1','alice','Alice','admin',1,'unused',0,1,0,0)",
    )
    .unwrap();
    db.execute(
        "INSERT INTO sessions VALUES (?, '1', 1, ?)",
        rusqlite::params![key, crate::now() + 60_000],
    )
    .unwrap();
    let admin = super::Admin { db: state.db, key };
    admin.clone().write(|_| Ok(())).await.unwrap();
    db.execute("DELETE FROM sessions", []).unwrap();
    let result = admin
        .write(|tx| db::projects::create(tx, "demo", "Demo"))
        .await;
    assert!(matches!(result, Err(Error::Unauthorized(_))));
    assert!(db::projects::list(&db).unwrap().is_empty());
}

#[tokio::test]
async fn only_one_local_browser_can_finish_setup() {
    use axum::extract::ConnectInfo;
    use std::net::SocketAddr;
    let (dir, app) = app();
    let setup = |origin: &str, peer: &str, password: String| {
        request("/api/setup")
            .extension(ConnectInfo(peer.parse::<SocketAddr>().unwrap()))
            .method("POST")
            .header("Content-Type", "application/json")
            .header("Origin", origin)
            .body(Body::from(json!({"password":password}).to_string()))
            .unwrap()
    };
    let origin = "http://localhost:3302";
    let local = "127.0.0.1:51942";
    let random = crate::auth::secret;
    for (site, peer) in [
        ("http://127.0.0.1:3302", local),
        ("", local),
        (origin, "192.0.2.1:51942"),
    ] {
        assert_eq!(
            send(&app, setup(site, peer, random())).await.status(),
            StatusCode::FORBIDDEN
        );
    }
    assert_eq!(
        send(&app, setup(origin, local, String::new()))
            .await
            .status(),
        StatusCode::BAD_REQUEST
    );
    let submit = || send(&app, setup(origin, local, random()));
    let (a, b) = tokio::join!(submit(), submit());
    let mut results = [a.status(), b.status()];
    results.sort();
    assert_eq!(results, [StatusCode::OK, StatusCode::CONFLICT]);
    assert_eq!(submit().await.status(), StatusCode::CONFLICT);
    let db = db::open(&dir.path().join("test.sqlite")).unwrap();
    for table in ["accounts", "sessions"] {
        let n: i64 = db
            .query_row(&format!("SELECT count(*) FROM {table}"), [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 1);
    }
}

#[tokio::test]
async fn an_existing_project_prevents_first_run_even_without_accounts() {
    let (dir, app) = app();
    let db = db::open(&dir.path().join("test.sqlite")).unwrap();
    db::projects::create(&db, "demo", "Demo").unwrap();
    let session = request("/api/session").body(Body::empty()).unwrap();
    let body = json_body(send(&app, session).await).await;
    assert_eq!(body, json!({"authenticated": false}));
}
