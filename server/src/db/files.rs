use super::migrations;
use anyhow::{Result, ensure};
use rusqlite::{Connection, MAIN_DB, OpenFlags, backup::NO_PROGRESS};
use std::{fs, io, path::Path};

fn readonly(path: &Path) -> Result<Connection> {
    let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    db.execute_batch("PRAGMA busy_timeout=5000; PRAGMA trusted_schema=OFF")?;
    Ok(db)
}

fn verify(db: &Connection) -> Result<()> {
    migrations::check_schema(db, migrations::version(db)?)?;
    let result: String = db.query_row("PRAGMA integrity_check", [], |r| r.get(0))?;
    ensure!(
        result == "ok" && !db.prepare("PRAGMA foreign_key_check")?.exists([])?,
        "Database integrity check failed"
    );
    Ok(())
}

pub(crate) fn check(path: &Path) -> Result<()> {
    verify(&readonly(path)?)
}

fn unused(path: &Path) -> Result<()> {
    for suffix in ["", "-wal", "-shm", "-journal"] {
        let mut name = path.as_os_str().to_owned();
        name.push(suffix);
        match fs::symlink_metadata(name) {
            Err(e) if e.kind() == io::ErrorKind::NotFound => {}
            Err(e) => return Err(e.into()),
            Ok(_) => anyhow::bail!("Destination or sidecar already exists"),
        }
    }
    Ok(())
}

/// Check a private, self-contained file before publishing without replacement.
fn publish(path: &Path, build: impl FnOnce(&Path) -> Result<()>) -> Result<()> {
    unused(path)?;
    let dir = tempfile::Builder::new().prefix(".tovahive-").tempdir_in(
        path.parent()
            .ok_or_else(|| anyhow::anyhow!("Missing directory"))?,
    )?;
    let file = dir.path().join("staged.sqlite");
    let mut options = fs::OpenOptions::new();
    options.create_new(true).write(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    options.open(&file)?;
    build(&file)?;
    {
        let db = Connection::open(&file)?;
        db.execute_batch("PRAGMA trusted_schema=OFF")?;
        verify(&db)?;
        let mode: String = db.query_row("PRAGMA journal_mode=DELETE", [], |r| r.get(0))?;
        ensure!(mode == "delete", "Could not finalize database");
    }
    unused(path)?;
    fs::hard_link(file, path)?;
    Ok(())
}

/// Never silently replace a missing database in an existing data directory.
pub(crate) fn initialize_empty_directory(path: &Path) -> Result<()> {
    let dir = path
        .parent()
        .ok_or_else(|| anyhow::anyhow!("Missing database directory"))?;
    if !dir.try_exists()? {
        let mut builder = fs::DirBuilder::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            builder.mode(0o700);
        }
        builder.create(dir)?;
    }
    ensure!(
        dir.read_dir()?.next().is_none(),
        "Database missing from a nonempty directory. Verify the path or restore a backup."
    );
    initialize(path)
}

pub(crate) fn initialize(path: &Path) -> Result<()> {
    publish(path, |file| {
        migrations::migrate(Connection::open(file)?, true)?;
        Ok(())
    })
}

pub(crate) fn snapshot(source: &Path, target: &Path) -> Result<()> {
    publish(target, |file| {
        readonly(source)?.backup(MAIN_DB, file, NO_PROGRESS)?;
        Ok(())
    })
}

pub(crate) fn restore_stdin(target: &Path) -> Result<()> {
    publish(target, |file| {
        io::copy(&mut io::stdin().lock(), &mut fs::File::create(file)?)?;
        Ok(())
    })
}
