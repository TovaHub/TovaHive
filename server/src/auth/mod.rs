pub(crate) mod session;
use crate::{Error, Result, db::projects::Project};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use rand::{RngCore, rngs::OsRng};
use rusqlite::{Connection, OptionalExtension, params};
use sha2::{Digest, Sha256};

pub(crate) const LEAD: &str = "staff-project-lead";

pub(crate) fn secret() -> String {
    let mut buf = [0u8; 32];
    OsRng.fill_bytes(&mut buf);
    URL_SAFE_NO_PAD.encode(buf)
}

pub(crate) fn digest(s: impl AsRef<[u8]>) -> String {
    hex::encode(Sha256::digest(s))
}

pub(crate) fn valid_secret(s: &str) -> bool {
    s.len() == 43
        && s.bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
}

#[derive(Clone)]
pub(crate) struct Actor {
    pub project: Project,
    pub id: String,
    token_hash: String,
    manages_types: bool,
}

impl Actor {
    pub fn authenticate(db: &Connection, slug: String, token_hash: String) -> Result<Self> {
        let project = Project::find(db, slug)?;
        let (id, manages_types, lead): (String, bool, Option<bool>) = db
            .query_row(
                "SELECT id, canManageWorkTypes, leadCredential
                 FROM employees WHERE project=? AND tokenHash=?",
                params![project.slug(), token_hash],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()?
            .ok_or(Error::Unauthorized("Invalid employee token"))?;
        if id == LEAD && lead != Some(true) {
            return Err(Error::Unauthorized("Invalid project lead token"));
        }
        Ok(Self {
            project,
            id,
            token_hash,
            manages_types,
        })
    }

    pub fn revalidate(&self, db: &Connection) -> Result<()> {
        let fresh =
            Self::authenticate(db, self.project.slug().to_owned(), self.token_hash.clone())?;
        if fresh.id != self.id || fresh.manages_types() != self.manages_types() {
            return Err(Error::Forbidden("Permissions changed. Retry the request"));
        }
        Ok(())
    }

    pub fn token_hash(&self) -> &str {
        &self.token_hash
    }

    pub fn is_lead(&self) -> bool {
        self.id == LEAD
    }

    pub fn manages_types(&self) -> bool {
        self.is_lead() || self.manages_types
    }

    pub fn member_filter(&self) -> Option<&str> {
        (!self.is_lead()).then_some(&self.id)
    }
}
