use anyhow::{Result, ensure};
use std::{env, path::PathBuf};
use url::Url;

/// Only source installs with no explicit database path fall back to the local .env.
#[derive(Default)]
pub(crate) struct Settings(std::collections::HashMap<String, String>);

impl Settings {
    pub fn read() -> Result<Self> {
        if env::var_os("TOVAHIVE_DB").is_some() || !std::path::Path::new(".env").try_exists()? {
            return Ok(Self::default());
        }
        let entries = dotenvy::from_path_iter(".env")?
            .collect::<std::result::Result<_, _>>()
            .map_err(|_| anyhow::anyhow!("Invalid .env file"))?;
        Ok(Self(entries))
    }

    pub fn get(&self, key: &str) -> Option<String> {
        env::var(key).ok().or_else(|| self.0.get(key).cloned())
    }

    pub fn database_path(&self) -> Result<PathBuf> {
        ensure!(
            !["MONGO_URI", "MONGO_DB_NAME"]
                .iter()
                .any(|name| self.get(name).is_some())
                && self.get("TOVAHIVE_LEGACY").unwrap_or_default().is_empty(),
            "Legacy database settings detected. Verify the SQLite migration before starting."
        );
        let path = match self.get("TOVAHIVE_DB") {
            Some(path) => PathBuf::from(path),
            None => env::home_dir()
                .ok_or_else(|| anyhow::anyhow!("Set TOVAHIVE_DB to an absolute database path"))?
                .join(".tovahive/tovahive.sqlite"),
        };
        ensure!(path.is_absolute(), "TOVAHIVE_DB must be an absolute path");
        Ok(path)
    }
}

pub(crate) struct Config {
    pub bind: String,
    pub port: u16,
    pub base: String,
    pub origins: Vec<String>,
    pub hosts: Vec<String>,
    pub secure: bool,
    pub local_setup: bool,
}

impl Config {
    pub fn load(settings: &Settings) -> Result<Self> {
        let bind = settings
            .get("TOVAHIVE_BIND")
            .unwrap_or_else(|| "127.0.0.1".into());
        ensure!(
            matches!(bind.as_str(), "127.0.0.1" | "0.0.0.0"),
            "Invalid TOVAHIVE_BIND"
        );
        let port = if env::var("NODE_ENV").as_deref() == Ok("test") {
            env::var("PORT").unwrap_or_else(|_| "3302".into()).parse()?
        } else {
            3302
        };
        ensure!(port > 0, "Invalid port");
        let base = settings.get("STAFF_BASE_PATH").unwrap_or_default();
        let base = base.strip_suffix('/').unwrap_or(&base).to_owned();
        ensure!(
            base.is_empty()
                || base
                    .strip_prefix('/')
                    .is_some_and(|s| s.split('/').all(|v| !v.is_empty()
                        && v.bytes()
                            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_')))),
            "Invalid STAFF_BASE_PATH"
        );
        let mut origins = vec![];
        let mut hosts = vec![];
        let public = settings.get("STAFF_ORIGIN").unwrap_or_default();
        let mut ports = vec![port];
        if public.is_empty() && env::var("NODE_ENV").as_deref() == Ok("development") {
            ports.push(3307)
        }
        for p in ports {
            for host in ["127.0.0.1", "localhost", "[::1]"] {
                origins.push(format!("http://{host}:{p}"));
                hosts.push(format!("{host}:{p}"));
            }
        }
        let mut secure = false;
        if !public.is_empty() {
            let origin = Url::parse(&public)?;
            let normalized = origin.origin().ascii_serialization();
            secure = origin.scheme() == "https";
            ensure!(
                normalized == public.strip_suffix('/').unwrap_or(&public)
                    && (secure
                        || (origin.scheme() == "http"
                            && matches!(
                                origin.host_str(),
                                Some("localhost" | "127.0.0.1" | "[::1]")
                            ))),
                "Invalid STAFF_ORIGIN"
            );
            hosts.push(origin[url::Position::BeforeHost..url::Position::AfterPort].to_owned());
            origins.push(normalized);
        }
        // A container listens on its bridge. The host must publish only on loopback.
        let local_setup = !secure
            && (bind == "127.0.0.1"
                || settings.get("TOVAHIVE_LOCAL_SETUP").as_deref() == Some("1"));
        Ok(Self {
            local_setup,
            bind,
            port,
            base,
            origins,
            hosts,
            secure,
        })
    }
}
