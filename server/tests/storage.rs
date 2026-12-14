use rusqlite::Connection;
use std::{
    io::Write,
    path::Path,
    process::{Command, Stdio},
};

fn cli(path: &Path) -> Command {
    let mut cmd = Command::new(env!("CARGO_BIN_EXE_tovahive"));
    cmd.env_clear()
        .env("TOVAHIVE_DB", path)
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    cmd
}

#[test]
fn refuses_legacy_settings_unknown_files_and_overwrites() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("store.sqlite");
    assert!(
        !cli(&path)
            .env("TOVAHIVE_LEGACY", "1")
            .args(["db", "init"])
            .status()
            .unwrap()
            .success()
    );
    assert!(!cli(&path).args(["db", "check"]).status().unwrap().success());
    assert!(!path.exists());
    assert!(cli(&path).args(["db", "init"]).status().unwrap().success());
    assert!(!cli(&path).args(["db", "init"]).status().unwrap().success());
    Connection::open(&path)
        .unwrap()
        .execute_batch("PRAGMA user_version=999")
        .unwrap();
    assert!(!cli(&path).args(["db", "check"]).status().unwrap().success());
}

#[test]
fn upgrades_v1_without_releasing_thread_claims() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("v1.sqlite");
    let db = Connection::open(&path).unwrap();
    db.execute_batch(include_str!("../migrations/001_initial.sql"))
        .unwrap();
    db.execute_batch("PRAGMA application_id=0x544f5641; PRAGMA user_version=1;
      INSERT INTO projects VALUES('demo','Demo','2026-01-01','obsolete');
      INSERT INTO employees(project,id,name,role,kind,currentThread,threadTitle,state) VALUES('demo','editor','Editor','Editor','support','one','old','working');
      INSERT INTO threads VALUES('demo','one','editor');
      INSERT INTO work_records(project,id,employeeId,summary,at,implicitUnit)
        VALUES('demo','test','editor','Retained entry',1,1);").unwrap();
    drop(db);
    assert!(cli(&path).args(["db", "check"]).status().unwrap().success());
    let mut child = cli(&path)
        .args(["account", "bootstrap"])
        .stdin(Stdio::piped())
        .spawn()
        .unwrap();
    child
        .stdin
        .take()
        .unwrap()
        .write_all(uuid::Uuid::new_v4().to_string().as_bytes())
        .unwrap();
    assert!(child.wait().unwrap().success());
    let db = Connection::open(&path).unwrap();
    let v: i64 = db
        .query_row("PRAGMA user_version", [], |r| r.get(0))
        .unwrap();
    assert_eq!(v, 2);
    let summary: String = db
        .query_row(
            "SELECT summary FROM work_records WHERE id='test'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(summary, "Retained entry");
    assert!(db.prepare("SELECT threadTitle FROM employees").is_err());
    assert!(db.prepare("SELECT monitorHash FROM projects").is_err());
    assert!(
        db.prepare(
            "SELECT 1
             FROM employees e JOIN threads t ON t.project=e.project AND e.id=t.employeeId
             WHERE e.currentThread=t.thread AND e.state IS NULL"
        )
        .unwrap()
        .exists([])
        .unwrap()
    );
}

#[test]
fn backup_is_standalone_and_cannot_replace_an_existing_database() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("db.sqlite");
    let copy = dir.path().join("copy.sqlite");
    assert!(cli(&path).args(["db", "init"]).status().unwrap().success());
    let db = Connection::open(&path).unwrap();
    db.execute_batch(
        "PRAGMA journal_mode=WAL; INSERT INTO projects VALUES('test','Test','2026-01-01')",
    )
    .unwrap();
    let backup = || {
        cli(&path)
            .args(["db", "backup"])
            .arg(&copy)
            .status()
            .unwrap()
            .success()
    };
    assert!(backup());
    assert!(!backup());
    assert!(cli(&copy).args(["db", "check"]).status().unwrap().success());
    assert!(
        Connection::open(&copy)
            .unwrap()
            .prepare("SELECT 1 FROM projects WHERE slug='test'")
            .unwrap()
            .exists([])
            .unwrap()
    );
}
