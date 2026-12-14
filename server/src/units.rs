use crate::{
    Error, Result,
    db::{self, projects::Project},
    error::INVALID,
    now, timestamp,
    validation::{employee, key, require, text},
};
use rusqlite::{Connection, params};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

const CONFLICT: Error =
    Error::Conflict("Group revision mismatch. Fetch the current revision before updating.");

#[derive(Deserialize, Serialize, JsonSchema, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Status {
    Active,
    Waiting,
    Blocked,
    Paused,
}

impl Status {
    fn as_str(&self) -> &'static str {
        match self {
            Self::Active => "active",
            Self::Waiting => "waiting",
            Self::Blocked => "blocked",
            Self::Paused => "paused",
        }
    }
}

#[derive(Deserialize, Serialize, JsonSchema)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct Unit {
    pub key: String,
    pub name: String,
    pub owner_id: String,
    pub member_ids: Vec<String>,
    goal: String,
    status: Status,
    result: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    blocker: Option<String>,
    next_action: String,
    next_due: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    evidence_url: Option<String>,
    #[schemars(
        rename = "expectedRevision",
        range(min = 0, max = 9007199254740990_i64)
    )]
    #[serde(rename(deserialize = "expectedRevision", serialize = "revision"))]
    revision: i64,
    #[schemars(skip)]
    #[serde(skip_deserializing)]
    updated_at: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct Members {
    key: String,
    owner_id: String,
    member_ids: Vec<String>,
    expected_revision: i64,
}

impl Unit {
    fn prepare(&mut self) -> Result<()> {
        require(key(&self.key) && (0..9_007_199_254_740_991).contains(&self.revision))?;
        require((1..=50).contains(&self.member_ids.len()))?;
        for id in &self.member_ids {
            employee(id)?;
        }
        require(
            self.member_ids.iter().collect::<HashSet<_>>().len() == self.member_ids.len()
                && self.member_ids.contains(&self.owner_id),
        )?;
        if self.status == Status::Blocked && self.blocker.is_none() {
            return Err(Error::Invalid(
                "Specify a blocker when the group is blocked",
            ));
        }
        self.name = text(&self.name, 80)?.into();
        self.goal = text(&self.goal, 1000)?.into();
        self.next_action = text(&self.next_action, 500)?.into();
        self.result = self.result.trim().to_owned();
        require(self.result.encode_utf16().count() <= 1000 && self.next_due.len() <= 35)?;
        self.next_due = timestamp(
            chrono::DateTime::parse_from_rfc3339(&self.next_due)
                .map_err(|_| INVALID)?
                .timestamp_millis(),
        );
        if let Some(s) = &mut self.blocker {
            *s = text(s, 500)?.to_owned()
        }
        if let Some(s) = &self.evidence_url {
            let url = url::Url::parse(s).map_err(|_| INVALID)?;
            require(
                s.len() <= 2048
                    && !s.contains(['\\', '\n', '\r', '\t', ' '])
                    && url.scheme() == "https"
                    && s.get(..8)
                        .is_some_and(|v| v.eq_ignore_ascii_case("https://"))
                    && !s[8..]
                        .split(['/', '?', '#'])
                        .next()
                        .unwrap_or_default()
                        .contains('@')
                    && url.username().is_empty()
                    && url.password().is_none(),
            )?;
        }
        self.updated_at = timestamp(now());
        self.revision += 1;
        Ok(())
    }
}

#[derive(Serialize)]
pub(crate) struct Group {
    pub key: String,
    pub name: String,
}

impl Project {
    pub fn units(&self, db: &Connection, filter: Option<&str>) -> Result<Vec<Unit>> {
        let mut stmt = db.prepare(
            "SELECT key, name, ownerId, memberIds, goal, status, result, blocker, nextAction,
             nextDue, evidenceUrl, updatedAt, revision
             FROM units
             WHERE project=?1 AND (?2 IS NULL OR key=?2)
             ORDER BY key",
        )?;
        let mut rows = stmt.query(params![self.slug(), filter])?;
        let mut units = Vec::new();
        while let Some(r) = rows.next()? {
            units.push(Unit {
                key: r.get(0)?,
                name: r.get(1)?,
                owner_id: r.get(2)?,
                member_ids: serde_json::from_str(&r.get::<_, String>(3)?)
                    .map_err(|_| Error::Unavailable)?,
                goal: r.get(4)?,
                status: match r.get_ref(5)?.as_str().map_err(|_| Error::Unavailable)? {
                    "active" => Status::Active,
                    "waiting" => Status::Waiting,
                    "blocked" => Status::Blocked,
                    "paused" => Status::Paused,
                    _ => return Err(Error::Unavailable),
                },
                result: r.get(6)?,
                blocker: r.get(7)?,
                next_action: r.get(8)?,
                next_due: r.get(9)?,
                evidence_url: r.get(10)?,
                updated_at: r.get(11)?,
                revision: r.get(12)?,
            });
        }
        Ok(units)
    }

    pub fn groups(
        &self,
        db: &Connection,
        unit: Option<&str>,
        member: Option<&str>,
    ) -> Result<Vec<Group>> {
        require(unit.is_none_or(key))?;
        let rows = db
            .prepare(
                "SELECT key, name
                 FROM units
                 WHERE project=?1 AND (?2 IS NULL OR key=?2) AND (?3 IS NULL OR ?3 IN (SELECT
                 value
                 FROM json_each(memberIds)))
                 ORDER BY key",
            )?
            .query_map(params![self.slug(), unit, member], |r| {
                Ok(Group {
                    key: r.get(0)?,
                    name: r.get(1)?,
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        if unit.is_some() && rows.is_empty() {
            return Err(Error::Invalid("Group not found or you are not a member"));
        }
        Ok(rows)
    }

    pub fn members(&self, tx: &rusqlite::Transaction<'_>, input: Members) -> Result<Unit> {
        let mut unit = self
            .units(tx, Some(&input.key))?
            .pop()
            .ok_or(Error::Missing("Group not found"))?;
        if unit.revision != input.expected_revision {
            return Err(CONFLICT);
        }
        unit.member_ids = input.member_ids;
        unit.owner_id = input.owner_id;
        self.save_unit(tx, unit)
    }

    pub fn save_unit(&self, tx: &rusqlite::Transaction<'_>, mut unit: Unit) -> Result<Unit> {
        unit.prepare()?;
        let members = serde_json::to_string(&unit.member_ids).map_err(|_| INVALID)?;
        let n: i64 = tx.query_row(
            "SELECT count(*)
             FROM employees
             WHERE project=? AND id IN (SELECT value
             FROM json_each(?))",
            params![self.slug(), members],
            |r| r.get(0),
        )?;
        if n != unit.member_ids.len() as i64 {
            return Err(Error::Invalid(
                "All group members must be employees of this project",
            ));
        }
        let sql = if unit.revision == 1 {
            "INSERT INTO units(name, ownerId, memberIds, goal, status, result, blocker,
             nextAction, nextDue, evidenceUrl, updatedAt, revision, project, key)
             VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        } else {
            "UPDATE units
             SET name=?, ownerId=?, memberIds=?, goal=?, status=?, result=?, blocker=?,
             nextAction=?, nextDue=?, evidenceUrl=?, updatedAt=?, revision=?
             WHERE project=? AND key=? AND revision=?12-1"
        };
        if tx.execute(
            sql,
            params![
                unit.name,
                unit.owner_id,
                members,
                unit.goal,
                unit.status.as_str(),
                unit.result,
                unit.blocker,
                unit.next_action,
                unit.next_due,
                unit.evidence_url,
                unit.updated_at,
                unit.revision,
                self.slug(),
                unit.key
            ],
        )? == 0
        {
            return Err(CONFLICT);
        }
        Ok(unit)
    }
}

pub(crate) fn bootstrap(db: &mut Connection, slug: &str, units: Vec<Unit>) -> Result<()> {
    require((1..=100).contains(&units.len()))?;
    db::write(db, |tx| {
        let project = Project::find(tx, slug.into())?;
        for unit in units {
            require(unit.revision == 0)?;
            project.save_unit(tx, unit)?;
        }
        Ok(())
    })
}
