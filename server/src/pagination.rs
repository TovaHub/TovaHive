//! Existing cursors bind the position to the project, filters and group membership.
use crate::{
    Error, Result, timestamp,
    validation::{id, key},
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD as B64};
use sha2::{Digest, Sha256};
const INVALID: Error =
    Error::Invalid("Invalid cursor. Start again from the first page with the same filters.");
pub(crate) enum Cursor {
    Employee,
    Progress,
    WorkType,
}

pub(crate) struct Page {
    scope: String,
    pub after: String,
    pub time: Option<i64>,
    pub limit: usize,
}

impl Page {
    pub fn new(
        filters: serde_json::Value,
        cursor: Option<&str>,
        limit: usize,
        kind: Cursor,
    ) -> Result<Self> {
        let scope = B64.encode(Sha256::digest(filters.to_string()));
        let max = if matches!(kind, Cursor::WorkType) {
            50
        } else {
            30
        };
        if !(1..=max).contains(&limit) {
            return Err(INVALID);
        }
        let mut page = Self {
            scope,
            after: String::new(),
            time: None,
            limit,
        };
        if let Some(s) = cursor {
            if s.len() > 512 {
                return Err(INVALID);
            }
            let raw =
                String::from_utf8(B64.decode(s).map_err(|_| INVALID)?).map_err(|_| INVALID)?;
            let mut fields = raw.split('|');
            let (Some(scope), Some(after), Some(time), None) =
                (fields.next(), fields.next(), fields.next(), fields.next())
            else {
                return Err(INVALID);
            };
            let valid_position = match kind {
                Cursor::WorkType => after.split_once(':').is_some_and(|(u, k)| key(u) && key(k)),
                _ => id(after),
            };
            let dated = matches!(kind, Cursor::Progress);
            if scope != page.scope || !valid_position || dated == time.is_empty() {
                return Err(INVALID);
            }
            page.after = after.into();
            if dated {
                let ms = chrono::DateTime::parse_from_rfc3339(time)
                    .map_err(|_| INVALID)?
                    .timestamp_millis();
                if timestamp(ms) != time {
                    return Err(INVALID);
                }
                page.time = Some(ms);
            }
        }
        Ok(page)
    }

    pub fn finish<T>(
        &self,
        rows: &mut Vec<T>,
        position: impl FnOnce(&T) -> (String, String),
    ) -> Option<String> {
        if rows.len() <= self.limit {
            return None;
        }
        rows.truncate(self.limit);
        let (id, time) = position(rows.last()?);
        Some(B64.encode(format!("{}|{id}|{time}", self.scope)))
    }
}
