use crate::{
    Error, Result,
    auth::{LEAD, digest, secret},
    now, timestamp,
    validation::{id, text},
};
use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Project {
    slug: String,
    name: String,
    created_at: String,
}

fn project(r: &rusqlite::Row) -> rusqlite::Result<Project> {
    Ok(Project {
        slug: r.get(0)?,
        name: r.get(1)?,
        created_at: r.get(2)?,
    })
}

const UNKNOWN: Error = Error::Missing("Project not found");
pub(crate) fn list(db: &Connection) -> Result<Vec<Project>> {
    Ok(db
        .prepare(
            "SELECT slug, name, createdAt
             FROM projects
             ORDER BY createdAt, slug",
        )?
        .query_map([], project)?
        .collect::<rusqlite::Result<_>>()?)
}

pub(crate) fn create(db: &Connection, slug: &str, name: &str) -> Result<Project> {
    crate::validation::require(id(slug))?;
    Ok(db.query_row(
        "INSERT INTO projects(slug, name, createdAt)
         VALUES(?, ?, ?)
         RETURNING slug, name, createdAt",
        params![slug, text(name, 100)?, timestamp(now())],
        project,
    )?)
}

impl Project {
    pub fn slug(&self) -> &str {
        &self.slug
    }

    pub fn find(db: &Connection, slug: String) -> Result<Self> {
        if !id(&slug) {
            return Err(UNKNOWN);
        }
        db.query_row(
            "SELECT slug,name,createdAt FROM projects WHERE slug=?",
            [slug],
            project,
        )
        .optional()?
        .ok_or(UNKNOWN)
    }

    pub fn rename(&self, db: &Connection, name: &str) -> Result<Self> {
        db.query_row(
            "UPDATE projects
             SET name=?
             WHERE slug=?
             RETURNING slug, name, createdAt",
            params![text(name, 100)?, self.slug],
            project,
        )
        .optional()?
        .ok_or(UNKNOWN)
    }

    pub fn lead_status(&self, db: &Connection) -> Result<LeadStatus> {
        let suffix: Option<Option<String>> = db
            .query_row(
                "SELECT leadTokenSuffix
                 FROM employees
                 WHERE project=? AND id=? AND leadCredential=1 AND tokenHash IS NOT NULL",
                [self.slug(), LEAD],
                |r| r.get(0),
            )
            .optional()?;
        Ok(LeadStatus {
            token_active: suffix.is_some(),
            token_suffix: suffix.flatten(),
        })
    }

    pub fn issue_lead(&self, db: &Connection) -> Result<String> {
        let token = secret();
        db.execute(
            "INSERT INTO employees(project, id, name, role, kind, canManageWorkTypes,
             leadCredential, tokenHash, leadTokenSuffix)
             VALUES(?, ?, 'AI Project Lead', 'Project Lead', 'support', 1, 1, ?, ?)
             ON CONFLICT(project, id) DO UPDATE
             SET name=excluded.name, role=excluded.role, kind=excluded.kind,
             canManageWorkTypes=1, leadCredential=1, tokenHash=excluded.tokenHash,
             leadTokenSuffix=excluded.leadTokenSuffix",
            params![self.slug, LEAD, digest(&token), &token[token.len() - 4..]],
        )?;
        Ok(token)
    }

    pub fn revoke_lead(&self, db: &Connection) -> Result<()> {
        db.execute(
            "UPDATE employees
             SET tokenHash=NULL, leadTokenSuffix=NULL, leadCredential=NULL
             WHERE project=? AND id=?",
            [self.slug(), LEAD],
        )?;
        Ok(())
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LeadStatus {
    token_active: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    token_suffix: Option<String>,
}
