use super::Server;
use crate::progress::{EventRef, Filter, Report};
use rmcp::{handler::server::wrapper::Parameters, model::CallToolResult, tool, tool_router};
use serde_json::json;

#[tool_router(vis = "pub(super)", router = reports)]
impl Server {
    #[tool(
        description = "Log completed work. Reuse event_key only for an identical retry. Summary must fit in 200 characters. Use list_work_types to find groups and enabled types. Specify unit if in multiple groups.",
        annotations(idempotent_hint = true, destructive_hint = false)
    )]
    async fn report_progress(&self, Parameters(report): Parameters<Report>) -> CallToolResult {
        self.write(move |a, tx| a.report(tx, report)).await
    }
}

#[tool_router(vis = "pub(super)", router = history)]
impl Server {
    #[tool(
        description = "List current and legacy work logs, newest first. Combine unit, employee_id and work_type filters. Default 15, maximum 30.",
        annotations(read_only_hint = true)
    )]
    async fn list_progress(&self, Parameters(q): Parameters<Filter>) -> CallToolResult {
        self.query(move |a, db| a.project.timeline(db, q, false))
            .await
    }

    #[tool(
        description = "Retrieve a report by event_id, including available legacy links and receipts.",
        annotations(read_only_hint = true)
    )]
    async fn get_progress_event(&self, Parameters(q): Parameters<EventRef>) -> CallToolResult {
        self.query(move |a, db| Ok(json!({"event":a.project.event(db,&q.event_id,true)?})))
            .await
    }
}
