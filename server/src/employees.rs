use crate::{
    Error, Result,
    auth::LEAD,
    db::projects::Project,
    pagination::{Cursor, Page},
    timestamp,
    validation::{employee, key, require, text},
};
use rusqlite::{Connection, params};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::json;

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct EmployeeInput {
    id: String,
    name: String,
    role: String,
    kind: Kind,
    can_manage_work_types: Option<bool>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
enum Kind {
    Channel,
    Support,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct EmployeeRef {
    pub employee_id: String,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct RosterQuery {
    limit: Option<usize>,
    cursor: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RosterEntry {
    id: String,
    name: String,
    role: String,
    kind: String,
    can_manage_work_types: bool,
    token_active: bool,
}

#[derive(Serialize)]
pub(crate) struct Roster {
    employees: Vec<RosterEntry>,
    next_cursor: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Profile {
    id: String,
    name: String,
    role: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    avatar: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    last_report_at: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Avatar {
    key: String,
    pub employee_id: String,
    #[serde(deserialize_with = "Option::deserialize")]
    pub avatar: Option<String>,
}

impl Project {
    pub fn upsert(&self, db: &Connection, e: EmployeeInput) -> Result<String> {
        employee(&e.id)?;
        let kind = match e.kind {
            Kind::Channel => "channel",
            Kind::Support => "support",
        };
        db.execute(
            "INSERT INTO employees(project, id, workFolder, name, role, kind,
             canManageWorkTypes)
             VALUES(?1, ?2, ?2, ?3, ?4, ?5, coalesce(?6, 0))
             ON CONFLICT(project, id) DO UPDATE
             SET name=excluded.name, role=excluded.role, kind=excluded.kind,
             canManageWorkTypes=coalesce(?6, employees.canManageWorkTypes)",
            params![
                self.slug(),
                e.id,
                text(&e.name, 40)?,
                text(&e.role, 80)?,
                kind,
                e.can_manage_work_types
            ],
        )?;
        Ok(e.id)
    }

    pub fn employee_token(&self, db: &Connection, id: &str, hash: Option<String>) -> Result<()> {
        employee(id)?;
        let sql = if hash.is_some() {
            "UPDATE employees SET tokenHash=? WHERE project=? AND id=?"
        } else {
            "UPDATE employees
             SET tokenHash=?, currentThread=NULL, state=NULL, since=NULL, observedAt=NULL
             WHERE project=? AND id=?"
        };
        if db.execute(sql, params![hash, self.slug(), id])? == 0 {
            return Err(Error::Missing("Employee not found"));
        }
        Ok(())
    }

    pub fn roster(&self, db: &Connection, q: RosterQuery) -> Result<Roster> {
        let page = Page::new(
            json!([self.slug(), "employees"]),
            q.cursor.as_deref(),
            q.limit.unwrap_or(15),
            Cursor::Employee,
        )?;
        let mut employees = db
            .prepare(
                "SELECT id, name, role, kind, canManageWorkTypes, tokenHash IS NOT NULL
                 FROM employees
                 WHERE project=? AND id<>? AND id>?
                 ORDER BY id LIMIT ?",
            )?
            .query_map(
                params![self.slug(), LEAD, page.after, page.limit as i64 + 1],
                |r| {
                    Ok(RosterEntry {
                        id: r.get(0)?,
                        name: r.get(1)?,
                        role: r.get(2)?,
                        kind: r.get(3)?,
                        can_manage_work_types: r.get(4)?,
                        token_active: r.get(5)?,
                    })
                },
            )?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let next_cursor = page.finish(&mut employees, |e| (e.id.clone(), String::new()));
        Ok(Roster {
            employees,
            next_cursor,
        })
    }

    pub fn profiles(&self, db: &Connection) -> Result<Vec<Profile>> {
        Ok(db
            .prepare(
                "SELECT e.id, e.name, e.role, e.avatar, (SELECT r.at
                 FROM work_records r
                 WHERE r.project=e.project AND r.employeeId=e.id
                 ORDER BY r.at DESC, r.id DESC LIMIT 1)
                 FROM employees e
                 WHERE e.project=? AND e.id<>?
                 ORDER BY e.id",
            )?
            .query_map([self.slug(), LEAD], |r| {
                Ok(Profile {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    role: r.get(2)?,
                    avatar: r.get(3)?,
                    last_report_at: r.get::<_, Option<i64>>(4)?.map(timestamp),
                })
            })?
            .collect::<rusqlite::Result<_>>()?)
    }

    pub fn avatar(&self, db: &Connection, a: &Avatar) -> Result<()> {
        require(key(&a.key))?;
        employee(&a.employee_id)?;
        if let Some(value) = &a.avatar {
            require(
                [
                    "bot", "cat", "bird", "rabbit", "fish", "rocket", "orbit", "sun", "moon",
                    "star", "flower", "leaf", "mountain", "flame", "gem",
                ]
                .contains(&value.as_str()),
            )?;
        }
        if db.execute(
            "UPDATE employees
             SET avatar=?
             WHERE project=? AND id=?
             AND EXISTS (SELECT 1
             FROM units u, json_each(u.memberIds) m
             WHERE u.project=employees.project AND u.key=? AND m.value=employees.id)",
            params![a.avatar, self.slug(), a.employee_id, a.key],
        )? == 0
        {
            return Err(Error::Missing("Employee is not a member of this group"));
        }
        Ok(())
    }
}
