use super::{Admin, AdminProject, Input};
use crate::{
    AppState, Result,
    error::INVALID,
    work_types::{SetWorkType, WorkType},
};
use axum::{
    Extension, Json,
    extract::{Query, State, rejection::QueryRejection},
};
use serde::Deserialize;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Scope {
    unit: Option<String>,
}

pub(super) async fn list(
    State(s): State<AppState>,
    AdminProject(p): AdminProject,
    q: std::result::Result<Query<Scope>, QueryRejection>,
) -> Result<Json<Vec<WorkType>>> {
    let Query(scope) = q.map_err(|_| INVALID)?;
    s.db.call(move |db| {
        let groups = scope
            .unit
            .as_deref()
            .map(|k| p.groups(db, Some(k), None))
            .transpose()?;
        p.work_types(db, groups.as_deref(), false, "", -1)
    })
    .await
    .map(Json)
}

pub(super) async fn set(
    Extension(admin): Extension<Admin>,
    AdminProject(p): AdminProject,
    Input(input): Input<SetWorkType>,
) -> Result<Json<WorkType>> {
    admin
        .write(move |tx| p.set_type(tx, input, None))
        .await
        .map(Json)
}
