use anyhow::{Result, ensure};
use rusqlite::{Connection, OpenFlags, TransactionBehavior};
use std::path::Path;

const APPLICATION_ID: i32 = 0x544f5641;
const MIGRATIONS: &[&str] = &[
    include_str!("../../migrations/001_initial.sql"),
    include_str!("../../migrations/002_activity.sql"),
];

pub(super) fn version(db: &Connection) -> Result<usize> {
    let id: i32 = db.query_row("PRAGMA application_id", [], |r| r.get(0))?;
    let v = db.query_row("PRAGMA user_version", [], |r| r.get::<_, u32>(0))? as usize;
    ensure!(
        id == APPLICATION_ID && (1..=MIGRATIONS.len()).contains(&v),
        "Unrecognized database or unsupported schema version"
    );
    Ok(v)
}

// Use the numbered migrations as the single source of truth, including for old backups.
pub(super) fn check_schema(db: &Connection, version: usize) -> Result<()> {
    const COLUMNS: &str = r#"
        SELECT json_group_array(json_array(name, type, "notnull", pk) ORDER BY cid)
        FROM pragma_table_info(?)"#;
    const UNIQUE_KEYS: &str = r#"
        SELECT json_group_array(cols ORDER BY cols) FROM (
            SELECT (SELECT json_group_array(name ORDER BY seqno)
                    FROM pragma_index_info(i.name)) AS cols
            FROM pragma_index_list(?) i WHERE i."unique" AND NOT i.partial
        )"#;

    let reference = Connection::open_in_memory()?;
    for sql in &MIGRATIONS[..version] {
        reference.execute_batch(sql)?;
    }
    let mut tables = reference.prepare(
        "SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'",
    )?;
    for table in tables.query_map([], |r| r.get::<_, String>(0))? {
        let table = table?;
        for (part, sql) in [("columns", COLUMNS), ("unique keys", UNIQUE_KEYS)] {
            let signature =
                |conn: &Connection| conn.query_row(sql, [&table], |r| r.get::<_, String>(0));
            ensure!(
                signature(db)? == signature(&reference)?,
                "Unexpected {part} in {table}"
            );
        }
    }
    Ok(())
}

pub(crate) fn open(path: &Path) -> Result<Connection> {
    ensure!(
        path.is_file(),
        "Database not found. Initialize new installations with tovahive db init."
    );
    let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_WRITE)?;
    version(&db)?;
    migrate(db, false)
}

pub(super) fn migrate(mut db: Connection, fresh: bool) -> Result<Connection> {
    db.execute_batch(
        "PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF",
    )?;
    let mode: String = db.query_row("PRAGMA journal_mode=WAL", [], |r| r.get(0))?;
    ensure!(mode == "wal", "WAL mode is required");
    db.execute_batch("PRAGMA synchronous=FULL")?;
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let current = if fresh { 0 } else { version(&tx)? };
    for (index, sql) in MIGRATIONS.iter().enumerate().skip(current) {
        tx.execute_batch(sql)?;
        tx.pragma_update(None, "application_id", APPLICATION_ID)?;
        tx.pragma_update(None, "user_version", (index + 1) as u32)?;
    }
    // Old catalogs can acquire their first group after the schema upgrade.
    tx.execute_batch(include_str!("../../migrations/inherit_catalog.sql"))?;
    check_schema(&tx, MIGRATIONS.len())?;
    tx.commit()?;
    Ok(db)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_schema_drift_before_serving_or_publishing_a_backup() {
        for (sql, expected) in [
            (
                "ALTER TABLE employees RENAME COLUMN avatar TO oldAvatar",
                "columns in employees",
            ),
            (
                "CREATE UNIQUE INDEX unexpected ON employees(name)",
                "unique keys in employees",
            ),
        ] {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join("store.sqlite");
            let backup = dir.path().join("backup.sqlite");
            crate::db::initialize(&path).unwrap();
            Connection::open(&path).unwrap().execute_batch(sql).unwrap();
            assert!(
                crate::db::check(&path)
                    .unwrap_err()
                    .to_string()
                    .contains(expected)
            );
            assert!(open(&path).is_err());
            assert!(crate::db::snapshot(&path, &backup).is_err());
            assert!(!backup.exists());
        }
    }
}
