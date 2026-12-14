use super::AdminProject;
use crate::{AppState, Result, auth::session, live::Board, now};
use axum::{
    Json,
    extract::State,
    http::HeaderMap,
    response::{IntoResponse, Sse, sse::Event},
};
use std::{convert::Infallible, time::Duration};
use tokio::sync::broadcast::error::RecvError;

pub(super) async fn current(
    State(s): State<AppState>,
    AdminProject(p): AdminProject,
) -> Result<Json<Board>> {
    s.db.call(move |db| p.live(db)).await.map(Json)
}

pub(super) async fn stream(
    State(s): State<AppState>,
    AdminProject(p): AdminProject,
    h: HeaderMap,
) -> Result<impl IntoResponse> {
    let id = super::session::key(&h).ok_or(session::LOGIN)?;
    let events = async_stream::stream! {
        loop {
            // Subscribe before reading so a write during the query cannot get lost.
            // A fresh receiver coalesces queued changes into the next snapshot.
            let mut changes = s.changes.subscribe();
            let project = p.clone();
            let key = id.clone();
            let data = s.db.call(move |db| {
                let session = session::read(db, &key, false)?;
                let Some(current) = session.filter(|s| !s.user.temporary) else {
                    return Ok(None);
                };
                Ok(Some((project.live(db)?, current.expires)))
            }).await;

            let (board, expiry) = match data {
                Ok(Some(value)) => value,
                Ok(None) => {
                    yield Ok::<_, Infallible>(Event::default().event("expired").data("{}"));
                    break;
                }
                Err(_) => break,
            };
            let refresh = board.refresh_at.unwrap_or(expiry).min(expiry);
            let deadline = tokio::time::sleep(Duration::from_millis((refresh - now()).max(10) as u64));
            tokio::pin!(deadline);
            let Ok(snapshot) = Event::default().json_data(board) else { break };
            yield Ok(snapshot);

            let mut pulse = tokio::time::interval(Duration::from_secs(20));
            pulse.tick().await;
            loop {
                tokio::select! {
                    _ = &mut deadline => break,
                    _ = pulse.tick() => yield Ok(Event::default().event("pulse").data("{}")),
                    update = changes.recv() => match update {
                        Ok(slug) if slug != p.slug() => continue,
                        Err(RecvError::Closed) => return,
                        _ => break,
                    }
                }
            }
        }
    };
    Ok(([("x-accel-buffering", "no")], Sse::new(events)))
}
