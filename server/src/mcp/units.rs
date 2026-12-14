use super::Server;
use crate::units::Unit;
use rmcp::{handler::server::wrapper::Parameters, model::CallToolResult, tool, tool_router};
use serde_json::json;
#[derive(serde::Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct Empty {}

#[tool_router(vis = "pub(super)", router = groups)]
impl Server {
    #[tool(
        description = "List groups and current revisions.",
        annotations(read_only_hint = true)
    )]
    async fn list_units(&self, Parameters(_): Parameters<Empty>) -> CallToolResult {
        self.query(|a, db| Ok(json!({"units":a.project.units(db,None)?})))
            .await
    }

    #[tool(
        description = "Save a complete group. Use expectedRevision 0 to create, or the current revision to edit. Include the owner in memberIds. Status is active, waiting, blocked (requires blocker), or paused. Supply nextDue with a time zone."
    )]
    async fn set_unit(&self, Parameters(input): Parameters<Unit>) -> CallToolResult {
        let result = self
            .write(move |a, tx| Ok(json!({"unit":a.project.save_unit(tx,input)?})))
            .await;
        self.publish(&result);
        result
    }
}
