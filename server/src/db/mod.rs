mod files;
mod migrations;
pub(crate) mod projects;
pub(crate) use files::{check, initialize, initialize_empty_directory, restore_stdin, snapshot};
pub(crate) use migrations::open;

use crate::{Error, Result};
use rusqlite::{Connection, TransactionBehavior};
use tokio::sync::{mpsc, oneshot};

type Job = Box<dyn FnOnce(&mut Connection) + Send>;

/// One bounded queue and one SQLite owner. No blocking query runs on Tokio.
#[derive(Clone)]
pub(crate) struct Database(mpsc::Sender<Job>);

impl Database {
    pub fn start(mut conn: Connection) -> std::io::Result<Self> {
        let (tx, mut rx) = mpsc::channel::<Job>(256);
        std::thread::Builder::new()
            .name("sqlite".into())
            .spawn(move || {
                while let Some(job) = rx.blocking_recv() {
                    job(&mut conn)
                }
            })?;
        Ok(Self(tx))
    }

    pub async fn call<T: Send + 'static>(
        &self,
        f: impl FnOnce(&mut Connection) -> Result<T> + Send + 'static,
    ) -> Result<T> {
        let (tx, rx) = oneshot::channel();
        self.0
            .try_send(Box::new(move |db| {
                let _ = tx.send(f(db));
            }))
            .map_err(|_| Error::Unavailable)?;
        rx.await.map_err(|_| Error::Unavailable)?
    }
}

pub(crate) fn write<T>(
    db: &mut Connection,
    f: impl FnOnce(&rusqlite::Transaction<'_>) -> Result<T>,
) -> Result<T> {
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let result = f(&tx)?;
    tx.commit()?;
    Ok(result)
}
