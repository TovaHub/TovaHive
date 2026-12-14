//! TovaHive server and administrative commands.
mod auth;
mod cli;
mod config;
mod db;
mod employees;
mod error;
mod http;
mod live;
mod mcp;
mod pagination;
mod progress;
mod state;
mod units;
mod validation;
mod work_types;

pub use cli::run;
use error::{Error, Result};
use state::AppState;

fn now() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

fn timestamp(ms: i64) -> String {
    chrono::DateTime::from_timestamp_millis(ms)
        .unwrap_or_default()
        .to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}
