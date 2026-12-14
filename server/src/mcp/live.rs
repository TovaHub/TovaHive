use super::{Server, output};
use crate::live::{Activity, Start};
use rmcp::{handler::server::wrapper::Parameters, model::CallToolResult, tool, tool_router};
use serde_json::json;

#[tool_router(vis = "pub(super)", router = hooks)]
impl Server {
    #[tool(
        description = "Register your main session using CODEX_THREAD_ID from your environment. Never guess or reuse another employee's ID.",
        annotations(idempotent_hint = true, destructive_hint = false)
    )]
    async fn start_work(&self, Parameters(input): Parameters<Start>) -> CallToolResult {
        let result = self.write(move |a, tx| a.bind(tx, input)).await;
        self.publish(&result);
        result
    }

    #[tool(
        description = "Reserved for TovaHive lifecycle hooks. Models must never call this tool directly.",
        annotations(destructive_hint = false)
    )]
    async fn sync_status(&self, Parameters(input): Parameters<Activity>) -> CallToolResult {
        let actor = self.actor.clone();
        let changed = self
            .state
            .db
            .call(move |db| actor.activity(db, input))
            .await;
        if matches!(changed, Ok(true)) {
            self.state.changed(self.actor.project.slug());
        }
        output(changed.map(|_| json!({})))
    }
}
