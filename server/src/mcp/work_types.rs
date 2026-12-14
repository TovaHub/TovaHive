use super::Server;
use crate::work_types::{CatalogQuery, SetWorkType};
use rmcp::{handler::server::wrapper::Parameters, model::CallToolResult, tool, tool_router};

#[tool_router(vis = "pub(super)", router = catalog)]
impl Server {
    #[tool(
        description = "List work types for one unit or all accessible groups. Employees without management permission see enabled types only. Default 20, maximum 50.",
        annotations(read_only_hint = true)
    )]
    async fn list_work_types(&self, Parameters(q): Parameters<CatalogQuery>) -> CallToolResult {
        self.query(move |a, db| a.catalog(db, q)).await
    }
}

#[tool_router(vis = "pub(super)", router = edit_types)]
impl Server {
    #[tool(
        description = "Create or update a work type by unit and key. Use 1 to 80 lowercase letters, digits, underscores or hyphens starting with a letter or digit. Omit icon or enabled to retain existing settings."
    )]
    async fn set_work_type(&self, Parameters(input): Parameters<SetWorkType>) -> CallToolResult {
        self.write(move |a, tx| a.project.set_type(tx, input, a.member_filter()))
            .await
    }
}
