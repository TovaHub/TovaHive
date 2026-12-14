use crate::{
    Result,
    auth::Actor,
    db::projects::Project,
    pagination::{Cursor, Page},
    units::Group,
    validation::{key, require, text},
};
use rusqlite::{Connection, params};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct SetWorkType {
    unit: String,
    key: String,
    name: String,
    #[serde(default, deserialize_with = "crate::validation::present")]
    icon: Option<String>,
    #[serde(default, deserialize_with = "crate::validation::present")]
    enabled: Option<bool>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct CatalogQuery {
    unit: Option<String>,
    limit: Option<usize>,
    cursor: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct WorkType {
    #[serde(skip)]
    id: String,
    key: String,
    name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    unit: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    icon: Option<String>,
    enabled: bool,
    created_at: String,
    updated_at: String,
}

#[derive(Serialize)]
pub(crate) struct Catalog {
    units: Vec<Group>,
    work_types: Vec<WorkType>,
    next_cursor: Option<String>,
}

fn read(r: &rusqlite::Row) -> rusqlite::Result<WorkType> {
    let id: String = r.get(0)?;
    let key = id
        .split_once(':')
        .map_or(id.as_str(), |(_, k)| k)
        .to_owned();
    Ok(WorkType {
        id,
        key,
        unit: r.get(1)?,
        name: r.get(2)?,
        icon: r.get(3)?,
        enabled: r.get(4)?,
        created_at: r.get(5)?,
        updated_at: r.get(6)?,
    })
}

impl Project {
    pub fn set_type(
        &self,
        tx: &rusqlite::Transaction<'_>,
        input: SetWorkType,
        member: Option<&str>,
    ) -> Result<WorkType> {
        require(key(&input.key))?;
        self.groups(tx, Some(&input.unit), member)?;
        if let Some(s) = &input.icon {
            require(
                [
                    "search",
                    "clipboard",
                    "code",
                    "rocket",
                    "pen",
                    "megaphone",
                    "palette",
                    "chart",
                    "tag",
                    "file",
                    "compass",
                    "flag",
                    "layers",
                    "wrench",
                    "messages",
                    "calendar",
                ]
                .contains(&s.as_str()),
            )?;
        }
        let id = format!("{}:{}", input.unit, input.key);
        Ok(tx.query_row(
            "INSERT INTO work_types(project, id, unit, name, icon, enabled, createdAt,
             updatedAt)
             VALUES(?1, ?2, ?3, ?4, ?5, coalesce(?6, 1), ?7, ?7)
             ON CONFLICT(project, id) DO UPDATE
             SET name=excluded.name, icon=coalesce(excluded.icon, work_types.icon),
             enabled=coalesce(?6, work_types.enabled), updatedAt=excluded.updatedAt
             RETURNING id, unit, name, icon, enabled, createdAt, updatedAt",
            params![
                self.slug(),
                id,
                input.unit,
                text(&input.name, 80)?,
                input.icon,
                input.enabled,
                crate::timestamp(crate::now())
            ],
            read,
        )?)
    }

    pub fn work_types(
        &self,
        db: &Connection,
        groups: Option<&[Group]>,
        enabled_only: bool,
        cursor: &str,
        limit: i64,
    ) -> Result<Vec<WorkType>> {
        let keys = groups.map(|rows| {
            serde_json::json!(rows.iter().map(|r| &r.key).collect::<Vec<_>>()).to_string()
        });
        Ok(db
            .prepare(
                "SELECT id, unit, name, icon, enabled, createdAt, updatedAt
                 FROM work_types
                 WHERE project=?1 AND id>?2 AND (?3 IS NULL OR unit IN (SELECT value
                 FROM json_each(?3))) AND (NOT ?4 OR enabled=1)
                 ORDER BY id LIMIT ?5",
            )?
            .query_map(
                params![self.slug(), cursor, keys, enabled_only, limit],
                read,
            )?
            .collect::<rusqlite::Result<_>>()?)
    }
}

impl Actor {
    pub fn catalog(&self, db: &Connection, q: CatalogQuery) -> Result<Catalog> {
        let units = self
            .project
            .groups(db, q.unit.as_deref(), self.member_filter())?;
        let groups: Vec<_> = units.iter().map(|u| &u.key).collect();
        let scope = serde_json::json!([
            self.project.slug(),
            "work_types",
            q.unit,
            groups,
            self.manages_types()
        ]);
        let page = Page::new(
            scope,
            q.cursor.as_deref(),
            q.limit.unwrap_or(20),
            Cursor::WorkType,
        )?;
        let mut work_types = self.project.work_types(
            db,
            Some(&units),
            !self.manages_types(),
            &page.after,
            page.limit as i64 + 1,
        )?;
        let next_cursor = page.finish(&mut work_types, |item| (item.id.clone(), String::new()));
        Ok(Catalog {
            units,
            work_types,
            next_cursor,
        })
    }
}
