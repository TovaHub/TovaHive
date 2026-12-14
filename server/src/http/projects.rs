use super::{Admin, AdminProject, Empty, Input};
use crate::{
    AppState, Result,
    db::projects::{self, LeadStatus, Project},
};
use axum::{Extension, Json, extract::State, http::StatusCode};
use serde::Deserialize;
use serde_json::{Value, json};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Create {
    slug: String,
    name: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Rename {
    name: String,
}

pub(super) async fn list(State(s): State<AppState>) -> Result<Json<Vec<Project>>> {
    s.db.call(|db| projects::list(db)).await.map(Json)
}

pub(super) async fn create(
    Extension(admin): Extension<Admin>,
    Input(body): Input<Create>,
) -> Result<(StatusCode, Json<Project>)> {
    let p = admin
        .write(move |db| projects::create(db, &body.slug, &body.name))
        .await?;
    Ok((StatusCode::CREATED, Json(p)))
}

pub(super) async fn rename(
    Extension(admin): Extension<Admin>,
    AdminProject(p): AdminProject,
    Input(body): Input<Rename>,
) -> Result<Json<Project>> {
    admin
        .write(move |db| p.rename(db, &body.name))
        .await
        .map(Json)
}

pub(super) async fn lead_status(
    State(s): State<AppState>,
    AdminProject(p): AdminProject,
) -> Result<Json<LeadStatus>> {
    s.db.call(move |db| p.lead_status(db)).await.map(Json)
}

pub(super) async fn issue(
    Extension(admin): Extension<Admin>,
    AdminProject(p): AdminProject,
    Input(_): Input<Empty>,
) -> Result<Json<Value>> {
    let token = admin.write(move |db| p.issue_lead(db)).await?;
    Ok(Json(json!({"token":token})))
}

pub(super) async fn revoke(
    Extension(admin): Extension<Admin>,
    AdminProject(p): AdminProject,
    Input(_): Input<Empty>,
) -> Result<Json<Value>> {
    admin.write(move |db| p.revoke_lead(db)).await?;
    Ok(Json(json!({"tokenActive":false})))
}
