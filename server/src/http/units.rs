use super::{Admin, AdminProject, Input};
use crate::{AppState, Result, employees::Avatar, units::Members};
use axum::{Extension, Json, extract::State};
use serde_json::{Value, json};

pub(super) async fn members(
    State(s): State<AppState>,
    Extension(admin): Extension<Admin>,
    AdminProject(p): AdminProject,
    Input(input): Input<Members>,
) -> Result<Json<Value>> {
    let slug = p.slug().to_owned();
    let unit = admin.write(move |tx| p.members(tx, input)).await?;
    s.changed(&slug);
    Ok(Json(json!({"unit":unit})))
}

pub(super) async fn avatar(
    Extension(admin): Extension<Admin>,
    AdminProject(p): AdminProject,
    Input(input): Input<Avatar>,
) -> Result<Json<Value>> {
    admin
        .write(move |db| {
            p.avatar(db, &input)?;
            Ok(Json(
                json!({"employeeId":input.employee_id,"avatar":input.avatar}),
            ))
        })
        .await
}
