use crate::{
    AppState, auth,
    config::{self, Config},
    db, http, units,
};
use anyhow::{Result, ensure};
use clap::{Parser, Subcommand};
use std::{
    io::{self, IsTerminal, Read},
    path::PathBuf,
    sync::Arc,
};

#[derive(Parser)]
#[command(
    version,
    about = "Serve the TovaHive dashboard and MCP tools, or maintain the local database"
)]
struct Args {
    #[command(subcommand)]
    command: Option<Command>,
}

#[derive(Subcommand)]
enum Command {
    /// Initialize, verify or copy a SQLite database.
    #[command(subcommand)]
    Db(Storage),
    /// Read the password from standard input.
    #[command(subcommand)]
    Account(Account),
    /// Create groups atomically from a JSON array on standard input.
    InitUnits { project: String },
}

#[derive(Subcommand)]
enum Storage {
    Init,
    Check,
    Backup { destination: PathBuf },
    Restore { source: PathBuf },
}

#[derive(Subcommand)]
enum Account {
    Bootstrap {
        #[arg(default_value = "admin")]
        username: String,
        #[arg(long)]
        temporary: bool,
    },
    Reset {
        #[arg(default_value = "admin")]
        username: String,
    },
}

fn input(max: usize) -> Result<String> {
    ensure!(!io::stdin().is_terminal(), "Supply input through a pipe");
    let mut s = String::new();
    io::stdin().take(max as u64 + 1).read_to_string(&mut s)?;
    ensure!(s.len() <= max, "Input too long");
    Ok(s)
}

pub async fn run() -> Result<()> {
    let args = Args::parse();
    let settings = config::Settings::read()?;
    let path = settings.database_path()?;
    match args.command {
        Some(Command::Db(op)) => {
            match op {
                Storage::Init => db::initialize(&path)?,
                Storage::Check => db::check(&path)?,
                Storage::Backup { destination } => {
                    ensure!(destination.as_os_str() != "-", "Provide a backup file");
                    db::snapshot(&path, &destination)?
                }
                Storage::Restore { source } if source.as_os_str() == "-" => {
                    ensure!(
                        !io::stdin().is_terminal(),
                        "Pipe a backup into standard input"
                    );
                    db::restore_stdin(&path)?
                }
                Storage::Restore { source } => db::snapshot(&source, &path)?,
            }
            println!("SQLite verification passed.");
        }
        Some(Command::Account(action)) => {
            let mut password = input(1024)?;
            if password.ends_with('\n') {
                password.pop();
                if password.ends_with('\r') {
                    password.pop();
                }
            }
            let mut db = db::open(&path)?;
            match action {
                Account::Bootstrap {
                    username,
                    temporary,
                } => auth::session::bootstrap(&db, &username, &password, temporary)?,
                Account::Reset { username } => auth::session::reset(&mut db, &username, &password)?,
            }
            println!("Account updated.");
        }
        Some(Command::InitUnits { project }) => {
            let rows = serde_json::from_str(&input(500_000)?)
                .map_err(|_| anyhow::anyhow!("Invalid group input"))?;
            units::bootstrap(&mut db::open(&path)?, &project, rows)?;
            println!("Groups created.");
        }
        None => {
            let config = Arc::new(Config::load(&settings)?);
            let managed = settings.get("TOVAHIVE_DB").is_none()
                || settings.get("TOVAHIVE_LOCAL_SETUP").as_deref() == Some("1");
            if config.local_setup && managed && !path.try_exists()? {
                db::initialize_empty_directory(&path)?;
            }
            let conn = db::open(&path)?;
            if auth::session::needs_setup(&conn)? {
                ensure!(
                    config.local_setup,
                    "Create the first administrator locally before enabling public access."
                );
            }
            let db = db::Database::start(conn)?;
            let listener =
                tokio::net::TcpListener::bind((config.bind.as_str(), config.port)).await?;
            tracing::info!(address = %listener.local_addr()?, "TovaHive listening");
            if config.local_setup {
                let url = format!("http://127.0.0.1:{}{}/", config.port, config.base);
                println!("Open {url}");
                #[cfg(all(feature = "dashboard", any(target_os = "macos", windows)))]
                if settings.get("TOVAHIVE_DB").is_none()
                    && io::stdout().is_terminal()
                    && std::env::var_os("SSH_CONNECTION").is_none()
                {
                    tokio::task::spawn_blocking(move || open_dashboard(&url));
                }
            }
            let app = http::router(AppState::new(db, config));
            axum::serve(
                listener,
                app.into_make_service_with_connect_info::<std::net::SocketAddr>(),
            )
            .await?;
        }
    }
    Ok(())
}

#[cfg(all(feature = "dashboard", any(target_os = "macos", windows)))]
fn open_dashboard(url: &str) {
    #[cfg(target_os = "macos")]
    let mut browser = std::process::Command::new("/usr/bin/open");
    #[cfg(windows)]
    let mut browser = {
        let mut command = std::process::Command::new("rundll32.exe");
        command.arg("url.dll,FileProtocolHandler");
        command
    };
    if !browser
        .arg(url)
        .status()
        .is_ok_and(|status| status.success())
    {
        tracing::warn!("Open the dashboard manually at {url}");
    }
}
