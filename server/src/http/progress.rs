use super::AdminProject;
use crate::{
    AppState, Result,
    error::INVALID,
    progress::{Filter, Timeline},
};
use axum::{
    Json,
    extract::{Query, State, rejection::QueryRejection},
};

pub(super) async fn list(
    State(s): State<AppState>,
    AdminProject(p): AdminProject,
    q: std::result::Result<Query<Filter>, QueryRejection>,
) -> Result<Json<Timeline>> {
    let Query(filter) = q.map_err(|_| INVALID)?;
    s.db.call(move |db| p.timeline(db, filter, true))
        .await
        .map(Json)
}
