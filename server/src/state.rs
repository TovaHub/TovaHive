use crate::{config::Config, db::Database};
use std::{collections::HashMap, sync::Arc, time::Instant};
use tokio::sync::{Mutex, Semaphore, broadcast};

#[derive(Clone)]
pub(crate) struct AppState {
    pub config: Arc<Config>,
    pub db: Database,
    pub changes: broadcast::Sender<String>,
    pub password_slots: Arc<Semaphore>,
    pub failures: Arc<Mutex<HashMap<String, (Instant, u32)>>>,
}

impl AppState {
    pub fn new(db: Database, config: Arc<Config>) -> Self {
        Self {
            db,
            config,
            changes: broadcast::channel(128).0,
            password_slots: Arc::new(Semaphore::new(4)),
            failures: Default::default(),
        }
    }

    #[cfg(test)]
    pub fn for_test() -> (tempfile::TempDir, Self) {
        use crate::db;
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("test.sqlite");
        db::initialize(&path).unwrap();
        let config = Config {
            bind: "127.0.0.1".into(),
            port: 3302,
            base: "/team".into(),
            hosts: vec!["localhost:3302".into()],
            origins: vec!["http://localhost:3302".into()],
            secure: false,
            local_setup: true,
        };
        let db = db::Database::start(db::open(&path).unwrap()).unwrap();
        (dir, Self::new(db, Arc::new(config)))
    }

    pub fn changed(&self, slug: &str) {
        let _ = self.changes.send(slug.to_owned());
    }
}
