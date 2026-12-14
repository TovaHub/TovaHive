use crate::{
    Error, Result,
    auth::{Actor, LEAD},
    db::projects::Project,
    now, timestamp,
    validation::require,
};
use rusqlite::{Connection, OptionalExtension, params};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

const FRESH_MS: i64 = 15 * 60_000;
#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct Start {
    thread_id: String,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct Activity {
    thread_id: String,
    event: Hook,
}

#[derive(Deserialize, JsonSchema)]
enum Hook {
    UserPromptSubmit,
    PreModelRequest,
    PermissionRequest,
    Stop,
    Interrupt,
}

fn thread(value: String) -> Result<String> {
    let id = uuid::Uuid::parse_str(&value).map_err(|_| crate::error::INVALID)?;
    require(
        value.len() == 36
            && (id.is_nil()
                || id.is_max()
                || (matches!(id.get_version_num(), 1..=8)
                    && id.get_variant() == uuid::Variant::RFC4122)),
    )?;
    Ok(id.to_string())
}

fn directory(folder: Option<String>, id: &str) -> String {
    format!("team/{}/", folder.as_deref().unwrap_or(id))
}

#[derive(Serialize)]
pub(crate) struct Registration {
    employee_id: String,
    name: String,
    role: String,
    work_dir: String,
    thread_id: String,
}

impl Actor {
    pub fn bind(&self, tx: &rusqlite::Transaction<'_>, input: Start) -> Result<Registration> {
        let thread_id = thread(input.thread_id)?;
        let slug = self.project.slug();
        let (name, role, folder, current): (String, String, Option<String>, Option<String>) = tx
            .query_row(
                "SELECT name, role, workFolder, currentThread
                 FROM employees
                 WHERE project=? AND id=? AND tokenHash=?",
                params![slug, self.id, self.token_hash()],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .optional()?
            .ok_or(Error::Missing("Employee not found"))?;
        if current.as_ref() != Some(&thread_id) {
            // Thread claims outlive token rotation and handover.
            tx.execute(
                "INSERT INTO threads(project, thread, employeeId)
                 VALUES(?, ?, ?)",
                params![slug, thread_id, self.id],
            )?;
            tx.execute(
                "UPDATE employees
                 SET currentThread=?, state=NULL, since=NULL, observedAt=NULL
                 WHERE project=? AND id=?",
                params![thread_id, slug, self.id],
            )?;
        }
        Ok(Registration {
            employee_id: self.id.clone(),
            name,
            role,
            work_dir: directory(folder, &self.id),
            thread_id,
        })
    }

    pub fn activity(&self, db: &Connection, input: Activity) -> Result<bool> {
        let state = match input.event {
            Hook::UserPromptSubmit | Hook::PreModelRequest => "working",
            Hook::PermissionRequest => "approval",
            Hook::Stop => "idle",
            Hook::Interrupt => "interrupted",
        };
        let time = now();
        Ok(db.execute(
            "UPDATE employees
             SET since=CASE WHEN state IS ?1 AND observedAt>?2 THEN since ELSE ?3 END, state=?1,
             observedAt=?3
             WHERE project=?4 AND id=?5 AND currentThread=?6 AND tokenHash=?7 AND (state IS NOT
             ?1 OR observedAt IS NULL OR observedAt<=?8)",
            params![
                state,
                time - FRESH_MS,
                time,
                self.project.slug(),
                self.id,
                thread(input.thread_id)?,
                self.token_hash(),
                time - 30000
            ],
        )? > 0)
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Employee {
    id: String,
    name: String,
    role: String,
    work_dir: String,
    state: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    observed_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    since: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Team {
    key: String,
    name: String,
    owner_id: String,
    member_ids: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Board {
    as_of: String,
    employees: Vec<Employee>,
    units: Vec<Team>,
    #[serde(skip)]
    pub refresh_at: Option<i64>,
}

impl Project {
    pub fn live(&self, db: &Connection) -> Result<Board> {
        let time = now();
        let mut refresh_at = None;
        let employees = db
            .prepare(
                "SELECT id, name, role, workFolder, currentThread IS NOT NULL, state, since,
                 observedAt
                 FROM employees
                 WHERE project=? AND id<>?
                 ORDER BY id",
            )?
            .query_map([self.slug(), LEAD], |r| {
                let id: String = r.get(0)?;
                let observed: Option<i64> = r.get(7)?;
                let fresh = observed.is_some_and(|at| at > time - FRESH_MS);
                let state = if !r.get::<_, bool>(4)? {
                    "unbound".into()
                } else if fresh {
                    if let Some(at) = observed {
                        refresh_at = Some(
                            refresh_at
                                .unwrap_or(i64::MAX)
                                .min(at.saturating_add(FRESH_MS)),
                        )
                    }
                    r.get::<_, Option<String>>(5)?
                        .unwrap_or_else(|| "unknown".into())
                } else {
                    "unknown".into()
                };
                let since = r
                    .get::<_, Option<i64>>(6)?
                    .filter(|_| fresh && state != "unknown")
                    .map(timestamp);
                Ok(Employee {
                    work_dir: directory(r.get(3)?, &id),
                    id,
                    name: r.get(1)?,
                    role: r.get(2)?,
                    state,
                    observed_at: observed.map(timestamp),
                    since,
                })
            })?
            .collect::<rusqlite::Result<_>>()?;
        let units = self
            .units(db, None)?
            .into_iter()
            .map(|u| Team {
                key: u.key,
                name: u.name,
                owner_id: u.owner_id,
                member_ids: u.member_ids,
            })
            .collect();
        Ok(Board {
            as_of: timestamp(time),
            employees,
            units,
            refresh_at,
        })
    }
}
