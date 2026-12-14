use crate::{Result, error::INVALID};

pub(crate) fn id(s: &str) -> bool {
    s.len() >= 2 && key(s) && !s.contains('_')
}

pub(crate) fn key(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 80
        && s.as_bytes()[0].is_ascii_alphanumeric()
        && s.bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'-' | b'_'))
}

pub(crate) fn require(ok: bool) -> Result<()> {
    if ok { Ok(()) } else { Err(INVALID) }
}

pub(crate) fn text(s: &str, max: usize) -> Result<&str> {
    let s = s.trim();
    require(!s.is_empty() && s.encode_utf16().count() <= max)?;
    Ok(s)
}

pub(crate) fn employee(s: &str) -> Result<()> {
    require(id(s) && s != crate::auth::LEAD)
}

/// Accept an absent field while rejecting explicit null for a non-nullable value.
pub(crate) fn present<'de, T: serde::Deserialize<'de>, D: serde::Deserializer<'de>>(
    d: D,
) -> std::result::Result<Option<T>, D::Error> {
    T::deserialize(d).map(Some)
}
