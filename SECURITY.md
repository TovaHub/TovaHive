# Security

Report sensitive issues privately to the maintainers. Use GitHub's private vulnerability reporting option if enabled. If you cannot find a private channel, request a private contact without disclosing the vulnerability in a public issue.

Include the affected revision, deployment mode, expected behavior and a minimal reproduction using disposable data. Redact credentials, session cookies, headers, work records and personal information. Do not attach a real database or backup.

For self-hosted installations, keep the application port private and use [HTTPS](ops/deploy.md) for remote access. Protect the database directory and [backups](docs/sqlite.md). Rotate exposed tokens and reset compromised account passwords.
