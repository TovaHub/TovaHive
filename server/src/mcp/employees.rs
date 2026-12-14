use super::Server;
use crate::{
    auth,
    employees::{EmployeeInput, EmployeeRef, RosterQuery},
};
use rmcp::{handler::server::wrapper::Parameters, model::CallToolResult, tool, tool_router};
use serde_json::json;

#[tool_router(vis = "pub(super)", router = employees)]
impl Server {
    #[tool(
        description = "Create or update an employee by stable ID. Omit canManageWorkTypes to keep current permissions."
    )]
    async fn upsert_employee(
        &self,
        Parameters(input): Parameters<EmployeeInput>,
    ) -> CallToolResult {
        let result = self
            .write(move |a, db| Ok(json!({"id":a.project.upsert(db,input)?})))
            .await;
        self.publish(&result);
        result
    }

    #[tool(
        description = "Issue a token for this employee, invalidating their previous token. The new token is shown only once."
    )]
    async fn issue_employee_token(
        &self,
        Parameters(input): Parameters<EmployeeRef>,
    ) -> CallToolResult {
        self.write(move |a, db| {
            let token = auth::secret();
            a.project
                .employee_token(db, &input.employee_id, Some(auth::digest(&token)))?;
            Ok(json!({"token":token}))
        })
        .await
    }

    #[tool(description = "Revoke an employee's credentials and retain their work history.")]
    async fn revoke_employee_token(
        &self,
        Parameters(input): Parameters<EmployeeRef>,
    ) -> CallToolResult {
        let result = self
            .write(move |a, db| {
                a.project.employee_token(db, &input.employee_id, None)?;
                Ok(json!({"tokenActive":false}))
            })
            .await;
        self.publish(&result);
        result
    }

    #[tool(
        description = "List project employees and token status. Pages default to 15 and allow up to 30.",
        annotations(read_only_hint = true)
    )]
    async fn list_employees(&self, Parameters(q): Parameters<RosterQuery>) -> CallToolResult {
        self.query(move |a, db| a.project.roster(db, q)).await
    }
}
