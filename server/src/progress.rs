//! Work reports, including the read-only history imported from older installations.
use crate::{
    Error, Result,
    auth::{self, Actor, LEAD},
    db::projects::Project,
    now,
    pagination::{Cursor, Page},
    timestamp,
    validation::{id, key, require, text},
};
use rusqlite::{Connection, OptionalExtension, params, params_from_iter, types::Value};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::json;

#[derive(Deserialize, Serialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct Report {
    // Field order and omitted optionals are part of the original idempotency digest.
    event_key: String,
    #[schemars(length(max = 200))]
    summary: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    unit: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    work_type: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct EventRef {
    pub event_id: String,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct Filter {
    unit: Option<String>,
    employee_id: Option<String>,
    work_type: Option<String>,
    cursor: Option<String>,
    limit: Option<Limit>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(untagged)]
enum Limit {
    Number(usize),
    Text(String),
}

#[derive(Serialize)]
struct Snapshot {
    key: String,
    name: String,
}

#[derive(Serialize, Deserialize)]
struct Evidence {
    kind: String,
    value: String,
}

#[derive(Serialize)]
pub(crate) struct Event {
    event_id: String,
    employee_id: String,
    employee_name: String,
    summary: String,
    at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    unit: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    work_type: Option<Snapshot>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    evidence: Vec<Evidence>,
}

#[derive(Serialize)]
pub(crate) struct Timeline {
    events: Vec<Event>,
    next_cursor: Option<String>,
}

fn projection(full: bool) -> String {
    let evidence = if full { "r.evidence" } else { "NULL" };
    format!("SELECT r.id,r.employeeId,coalesce(e.name,r.employeeId),
       CASE WHEN r.eventKey IS NULL THEN substr(r.summary,1,200) ELSE r.summary END,
       r.at,r.unit,r.typeKey,coalesce(r.typeName,r.typeKey),{evidence}
       FROM work_records r LEFT JOIN employees e ON e.project=r.project AND e.id=r.employeeId WHERE r.project=?")
}

fn event(r: &rusqlite::Row) -> rusqlite::Result<Event> {
    let raw: Option<String> = r.get(8)?;
    let evidence = raw
        .and_then(|s| serde_json::from_str::<Vec<serde_json::Value>>(&s).ok())
        .unwrap_or_default()
        .into_iter()
        .filter_map(|v| serde_json::from_value::<Evidence>(v).ok())
        .filter(|e| matches!(e.kind.as_str(), "url" | "receipt"))
        .collect();
    let work_type = match r.get(6)? {
        Some(key) => Some(Snapshot {
            key,
            name: r.get(7)?,
        }),
        None => None,
    };
    Ok(Event {
        event_id: r.get(0)?,
        employee_id: r.get(1)?,
        employee_name: r.get(2)?,
        summary: r.get(3)?,
        at: timestamp(r.get(4)?),
        unit: r.get(5)?,
        work_type,
        evidence,
    })
}

impl Project {
    pub fn event(&self, db: &Connection, event_id: &str, full: bool) -> Result<Event> {
        require(id(event_id))?;
        db.query_row(
            &(projection(full) + " AND r.id=?"),
            [self.slug(), event_id],
            event,
        )
        .optional()?
        .ok_or(Error::Missing("Employee work log entry not found"))
    }

    pub fn timeline(&self, db: &Connection, q: Filter, full: bool) -> Result<Timeline> {
        require(
            q.unit.as_deref().is_none_or(key)
                && q.employee_id.as_deref().is_none_or(id)
                && q.work_type.as_deref().is_none_or(key),
        )?;
        let limit = match q.limit {
            None => 15,
            Some(Limit::Number(n)) => n,
            Some(Limit::Text(s)) => {
                require(
                    s.len() <= 2 && s.bytes().all(|c| c.is_ascii_digit()) && !s.starts_with('0'),
                )?;
                s.parse().map_err(|_| crate::error::INVALID)?
            }
        };
        let mut members = vec![];
        let scope = if let Some(unit) = &q.unit {
            members = self
                .units(db, Some(unit))?
                .pop()
                .ok_or(Error::Invalid("Group not found in this project"))?
                .member_ids;
            members.sort();
            json!([
                self.slug(),
                "progress",
                unit,
                members,
                q.employee_id,
                q.work_type
            ])
        } else {
            json!([self.slug(), "progress", q.employee_id, q.work_type])
        };
        let page = Page::new(scope, q.cursor.as_deref(), limit, Cursor::Progress)?;
        let mut sql = projection(full);
        let mut args = vec![Value::Text(self.slug().into())];
        if let Some(employee) = &q.employee_id {
            sql += " AND r.employeeId=?";
            args.push(employee.clone().into())
        }
        if let Some(kind) = q.work_type {
            sql += " AND r.typeKey=?";
            args.push(kind.into())
        }
        if let Some(at) = page.time {
            sql += " AND (r.at,r.id)<(?,?)";
            args.extend([at.into(), page.after.clone().into()]);
        }
        if let Some(unit) = q.unit {
            // Only imported records follow membership changes. Keep the two indexed ranges disjoint.
            let base = sql.clone();
            let range = args.clone();
            sql += " AND r.unit=? UNION ALL ";
            sql += &base;
            args.push(unit.clone().into());
            args.extend(range);
            sql += " AND r.implicitUnit=1 AND (r.employeeId IN (SELECT value FROM json_each(?))";
            args.push(json!(members).to_string().into());
            if q.employee_id.is_none() {
                sql += " OR (r.employeeId=? AND instr(r.eventKey,?)=1)";
                args.extend([LEAD.to_string().into(), format!("unit/{unit}/").into()]);
            }
            sql += ")";
        }
        sql += " ORDER BY r.at DESC,r.id DESC LIMIT ?";
        args.push(((limit + 1) as i64).into());
        let mut events = db
            .prepare(&sql)?
            .query_map(params_from_iter(args), event)?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let next_cursor = page.finish(&mut events, |e| (e.event_id.clone(), e.at.clone()));
        Ok(Timeline {
            events,
            next_cursor,
        })
    }
}

impl Actor {
    fn report_unit(&self, db: &Connection, input: &Report) -> Result<Option<String>> {
        let mut unit = input.unit.clone();
        if self.is_lead() && unit.is_none() {
            unit = input
                .event_key
                .strip_prefix("unit/")
                .and_then(|s| s.split_once('/'))
                .map(|(k, _)| k)
                .filter(|k| key(k))
                .map(String::from);
            if unit.is_none() && input.work_type.is_none() {
                return Ok(None);
            }
        }
        let groups = self
            .project
            .groups(db, unit.as_deref(), self.member_filter())?;
        if unit.is_none() && !self.is_lead() && groups.len() == 1 {
            unit = Some(groups[0].key.clone());
        }
        if unit.is_none() && (!groups.is_empty() || input.work_type.is_some()) {
            return Err(Error::Invalid(
                "Call list_work_types and specify the group in unit",
            ));
        }
        Ok(unit)
    }

    pub fn report(&self, tx: &rusqlite::Transaction<'_>, mut input: Report) -> Result<Event> {
        if input.summary.chars().count() > 200 {
            return Err(Error::Invalid("Summary must be 200 characters or fewer"));
        }
        input.summary = text(&input.summary, 400)?.to_owned();
        input.event_key = text(&input.event_key, 100)?.to_owned();
        require(
            input.unit.as_deref().is_none_or(key) && input.work_type.as_deref().is_none_or(key),
        )?;
        let digest = auth::digest(serde_json::to_vec(&input).map_err(|_| Error::Unavailable)?);
        let slug = self.project.slug();
        // A retry remains valid after a catalog change or employee transfer.
        let previous: Option<(String, String)> = tx
            .query_row(
                "SELECT id, digest
                 FROM work_records
                 WHERE project=? AND employeeId=? AND eventKey=?",
                params![slug, self.id, input.event_key],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        if let Some((event_id, original)) = previous {
            if original != digest {
                return Err(Error::Conflict(
                    "This event key is already in use for another work log entry",
                ));
            }
            return self.project.event(tx, &event_id, false);
        }
        let unit = self.report_unit(tx, &input)?;
        let type_name: Option<String> = match (&unit, &input.work_type) {
            (Some(group), Some(kind)) => Some(
                tx.query_row(
                    "SELECT name
                     FROM work_types
                     WHERE project=? AND id=? AND enabled=1",
                    params![slug, format!("{group}:{kind}")],
                    |r| r.get(0),
                )
                .optional()?
                .ok_or(Error::Invalid(
                    "This work type is not enabled for the group. Call list_work_types first.",
                ))?,
            ),
            _ => None,
        };
        let id = uuid::Uuid::new_v4().to_string();
        tx.execute(
            "INSERT INTO work_records(project, id, employeeId, summary, unit, typeKey, typeName,
             eventKey, digest, at)
             VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            params![
                slug,
                id,
                self.id,
                input.summary,
                unit,
                input.work_type,
                type_name,
                input.event_key,
                digest,
                now()
            ],
        )?;
        self.project.event(tx, &id, false)
    }
}
