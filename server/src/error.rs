use thiserror::Error;
pub(crate) type Result<T> = std::result::Result<T, Error>;

#[derive(Debug, Error)]
pub(crate) enum Error {
    #[error("{0}")]
    Invalid(&'static str),
    #[error("{0}")]
    Unauthorized(&'static str),
    #[error("{0}")]
    Forbidden(&'static str),
    #[error("{0}")]
    Missing(&'static str),
    #[error("{0}")]
    Conflict(&'static str),
    #[error("Too many sign-in attempts. Try again later.")]
    Limited,
    #[error("Service temporarily unavailable")]
    Unavailable,
}

impl From<rusqlite::Error> for Error {
    fn from(err: rusqlite::Error) -> Self {
        if let rusqlite::Error::SqliteFailure(code, _) = &err {
            if matches!(code.extended_code, 1555 | 2067) {
                return Self::Conflict("Account, project, employee, or session already exists");
            }
            tracing::error!(code = code.extended_code, "SQLite operation failed");
        }
        Self::Unavailable
    }
}

pub(crate) const INVALID: Error =
    Error::Invalid("Invalid input. Check the fields and the length of each value.");
