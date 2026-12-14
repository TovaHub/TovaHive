use super::AdminProject;
use crate::{
    AppState, Result, db::projects::Project, employees::Profile, now, timestamp, units::Unit,
};
use axum::{Json, extract::State};
use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Board {
    project: Project,
    employees: Vec<Profile>,
    units: Vec<Unit>,
    as_of: String,
}

pub(super) async fn get(
    State(state): State<AppState>,
    AdminProject(project): AdminProject,
) -> Result<Json<Board>> {
    state
        .db
        .call(move |db| {
            Ok(Board {
                employees: project.profiles(db)?,
                units: project.units(db, None)?,
                project,
                as_of: timestamp(now()),
            })
        })
        .await
        .map(Json)
}
