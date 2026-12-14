use crate::{Error, Result, db, now, validation::require};
use rand::RngCore;
use rusqlite::{Connection, OptionalExtension, params};
use scrypt::{Params, scrypt};
use subtle::ConstantTimeEq;

pub(crate) const NORMAL: i64 = 185 * 86400;
pub(crate) const TEMPORARY: i64 = 7 * 86400;
const RENEW: i64 = 30 * 86400 * 1000;
pub(crate) const LOGIN: Error = Error::Unauthorized("Sign in to the admin dashboard");

pub(crate) struct Account {
    pub id: String,
    pub username: String,
    pub display_name: String,
    pub temporary: bool,
    pub version: i64,
}

pub(crate) struct Session {
    pub user: Account,
    pub expires: i64,
}

fn account(r: &rusqlite::Row) -> rusqlite::Result<Account> {
    Ok(Account {
        id: r.get(0)?,
        username: r.get(1)?,
        display_name: r.get(2)?,
        temporary: r.get(3)?,
        version: r.get(4)?,
    })
}

fn username(s: &str) -> Result<String> {
    let name = s.trim().to_ascii_lowercase();
    require(
        (2..=64).contains(&name.len())
            && name.as_bytes()[0].is_ascii_alphanumeric()
            && name
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-' | b'_')),
    )?;
    Ok(name)
}

// Existing scrypt-v1 accounts depend on these parameters and hex encoding.
fn derive(password: &str, salt: &[u8; 16]) -> Result<[u8; 32]> {
    let mut bytes = [0u8; 32];
    let params = Params::new(15, 8, 3, 32).map_err(|_| Error::Unavailable)?;
    scrypt(password.as_bytes(), salt, &params, &mut bytes).map_err(|_| Error::Unavailable)?;
    Ok(bytes)
}

pub fn encode(password: &str, temporary: bool) -> Result<String> {
    require(
        (if temporary { 1 } else { 8 }..=250).contains(&password.encode_utf16().count())
            && !password.contains(['\n', '\r']),
    )?;
    let mut salt = [0u8; 16];
    rand::rngs::OsRng.fill_bytes(&mut salt);
    Ok(format!(
        "scrypt-v1:{}:{}",
        hex::encode(salt),
        hex::encode(derive(password, &salt)?)
    ))
}

pub fn verify(password: &str, stored: Option<&str>) -> Result<bool> {
    let mut salt = [0; 16];
    let mut expected = [0; 32];
    let valid = stored
        .and_then(|s| s.strip_prefix("scrypt-v1:"))
        .and_then(|s| s.split_once(':'))
        .is_some_and(|(s, h)| {
            hex::decode_to_slice(s, &mut salt).is_ok()
                && hex::decode_to_slice(h, &mut expected).is_ok()
        });
    let matched = derive(password, &salt)?.ct_eq(&expected);
    Ok(valid && bool::from(matched))
}

pub fn bootstrap(db: &Connection, name: &str, password: &str, temporary: bool) -> Result<()> {
    let name = username(name)?;
    require(!temporary || name == "admin")?;
    let hash = encode(password, temporary)?;
    insert(db, &name, &hash, temporary)?;
    Ok(())
}

fn insert(db: &Connection, name: &str, hash: &str, temporary: bool) -> Result<Account> {
    Ok(db.query_row(
        "INSERT INTO accounts
         VALUES(lower(hex(randomblob(12))), ?1, ?1, 'admin', 1, ?2, ?3, 1, ?4, ?4)
         RETURNING id, username, displayName, mustChangePassword, credentialVersion",
        params![name, hash, temporary, now()],
        account,
    )?)
}

pub fn needs_setup(db: &Connection) -> Result<bool> {
    Ok(db.query_row(
        "SELECT NOT EXISTS(SELECT 1 FROM accounts) AND NOT EXISTS(SELECT 1 FROM projects)",
        [],
        |r| r.get(0),
    )?)
}

pub fn create_admin(db: &mut Connection, hash: &str, key: &str) -> Result<Account> {
    db::write(db, |tx| {
        // A second browser or the CLI may have finished setup during password hashing.
        if !needs_setup(tx)? {
            return Err(Error::Conflict("Setup is complete. Sign in to continue."));
        }
        let admin = insert(tx, "admin", hash, false)?;
        login(tx, None, key, &admin, NORMAL)?;
        Ok(admin)
    })
}

pub fn credentials(
    db: &Connection,
    name: &str,
    include_disabled: bool,
) -> Result<Option<(Account, String)>> {
    Ok(db
        .query_row(
            "SELECT id, username, displayName, mustChangePassword, credentialVersion,
             passwordHash
             FROM accounts
             WHERE username=? AND role='admin' AND (enabled=1 OR ?)",
            params![name, include_disabled],
            |r| Ok((account(r)?, r.get(5)?)),
        )
        .optional()?)
}

pub fn reset(db: &mut Connection, name: &str, password: &str) -> Result<()> {
    let (user, _) =
        credentials(db, &username(name)?, true)?.ok_or(Error::Missing("Account not found"))?;
    let hash = encode(password, false)?;
    db::write(db, |tx| replace(tx, &user, &hash))
}

pub fn replace(tx: &rusqlite::Transaction<'_>, user: &Account, hash: &str) -> Result<()> {
    let changed = tx.execute(
        "UPDATE accounts
             SET passwordHash=?, mustChangePassword=0, credentialVersion=credentialVersion+1,
             updatedAt=?
             WHERE id=? AND credentialVersion=?",
        params![hash, now(), user.id, user.version],
    )?;
    if changed == 0 {
        return Err(Error::Conflict("Credentials changed. Try again."));
    }
    tx.execute(
        "DELETE
             FROM sessions
             WHERE accountId=? AND credentialVersion<=?",
        params![user.id, user.version],
    )?;
    Ok(())
}

pub fn login(
    tx: &rusqlite::Transaction<'_>,
    previous: Option<String>,
    key: &str,
    user: &Account,
    age: i64,
) -> Result<()> {
    tx.execute("DELETE FROM sessions WHERE id=?", [previous])?;
    tx.execute(
        "DELETE
             FROM sessions
             WHERE id IN (SELECT id
             FROM sessions
             WHERE expiresAt<=? LIMIT 500)",
        [now()],
    )?;
    if tx.execute(
        "INSERT INTO sessions SELECT ?, id, credentialVersion, ?
             FROM accounts
             WHERE id=? AND enabled=1 AND credentialVersion=?",
        params![key, now() + age * 1000, user.id, user.version],
    )? == 0
    {
        return Err(LOGIN);
    }
    Ok(())
}

pub fn read(db: &Connection, key: &str, renew: bool) -> Result<Option<Session>> {
    if renew {
        let time = now();
        db.execute(
            "UPDATE sessions
             SET expiresAt=?
             WHERE id=? AND expiresAt>unixepoch('subsec')*1000 AND expiresAt<?
             AND EXISTS (SELECT 1
             FROM accounts a
             WHERE a.id=sessions.accountId AND a.credentialVersion=sessions.credentialVersion
             AND a.enabled=1 AND a.mustChangePassword=0)",
            params![time + NORMAL * 1000, key, time + RENEW],
        )?;
    }
    let current = db
        .query_row(
            "SELECT a.id, a.username, a.displayName, a.mustChangePassword, a.credentialVersion,
             s.expiresAt
             FROM sessions s JOIN accounts a ON a.id=s.accountId
             WHERE s.id=? AND s.expiresAt>? AND a.enabled=1 AND a.role='admin' AND
             a.credentialVersion=s.credentialVersion",
            params![key, now()],
            |r| {
                Ok(Session {
                    user: account(r)?,
                    expires: r.get(5)?,
                })
            },
        )
        .optional()?;
    if current.is_none() {
        db.execute(
            "DELETE
             FROM sessions
             WHERE id=? AND (expiresAt<=? OR NOT EXISTS (SELECT 1
             FROM accounts a
             WHERE a.id=sessions.accountId AND a.enabled=1 AND
             a.credentialVersion=sessions.credentialVersion))",
            params![key, now()],
        )?;
    }
    Ok(current)
}
