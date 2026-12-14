# Maintain a single-host SQLite deployment

Run one application process. The HTTP API, dashboard, MCP tools, and activity updates share a single SQLite file. A dedicated Rust thread runs database operations through a bounded queue. SQLite uses write-ahead logging (WAL), full synchronization, a five-second lock timeout, and a versioned schema.

Use local storage and mount the entire database directory. Avoid multiple application replicas writing to the same database, network filesystems, and cloud-synced directories. A local first run creates the default database in an empty data directory. The standalone default is `~/.tovahive/tovahive.sqlite`. Docker uses `/var/lib/tovahive/db/tovahive.sqlite`. A custom standalone `TOVAHIVE_DB` requires explicit initialization. Startup rejects unrecognized databases, newer schema versions and a missing managed database in a nonempty directory. Verify the volume before upgrading. A completely empty replacement volume looks like a fresh installation.

## Upgrading from schema v1

Back up the database before upgrading. Opening a v1 database automatically migrates it to v2 in a transaction. The server preserves credentials, work records, work folders and session ownership. Keep the original backup for rollback.

## Backup and recovery

Only restore trusted backups under your control. Backups contain password and token hashes, sessions, employee data, and business records. Restrict access and encrypt off-site copies. Store the environment and MCP configurations separately.

Do not copy the main file while the service is running or remove the WAL or SHM files. The backup command uses SQLite's online backup API to create a standalone file. It stages the file in the destination directory, verifies the database ID, schema version, integrity, and foreign keys, then publishes the file with mode `0600`. The destination and its sidecar files must not already exist. Use a local filesystem that supports hard links.

### Docker Compose

Run these commands in the project root. The example creates a private temporary directory to avoid overwriting earlier backups. Record the path and checksum, then move the backup to secure long-term storage. The temporary copy in the container disappears when the container is recreated.

```sh
set -eu
umask 077
out=$(mktemp -d "$HOME/tovahive-backup.XXXXXXXX")
name=$(basename "$out").sqlite
docker compose exec -T app tovahive db backup "/tmp/$name"
docker compose cp "app:/tmp/$name" "$out/backup.sqlite"
chmod 600 "$out/backup.sqlite"
(cd "$out" && sha256sum backup.sqlite > SHA256SUMS)
printf '%s\n' "$out"
```

Before restoring, run `sha256sum -c SHA256SUMS` in the backup directory to verify the transfer. Use a separate host or stop the original service first. Restore with the same application version, a new Compose project name, and an empty volume. **Skip the initialization script.** Start in a clean directory with HTTPS disabled and keep access local until verification is complete.

```sh
export COMPOSE_PROJECT_NAME=tovahive-restore
# For source checkouts only, build the image first with docker compose build app.
docker compose run --rm -T --no-deps app tovahive db restore - < /private/backup.sqlite
docker compose up -d --wait app
docker compose exec -T app tovahive db check
```

Before switching over, verify projects, accounts, credentials, work history, and employee session bindings. Restoring a backup can reactivate tokens and sessions revoked after the backup was taken. Repeat any necessary revocations or rotations.

Once verified, keep the new Compose project name, for example by saving it in the server's `.env`, then configure HTTPS. To roll back, stop the new service, restore the original project name and application version, and start the original volume. Never let both instances accept writes during recovery. Reconcile changes made after the backup separately.

### Source and PM2 installations

For a source installation, run `./target/release/tovahive db backup /private/backup.sqlite`. Restore to a new path with `TOVAHIVE_DB=/private/restored.sqlite ./target/release/tovahive db restore /private/backup.sqlite`. Run `./target/release/tovahive db check` with the same environment variable. Stop the service before switching `.env` to the restored database. The parent directory must already exist and allow access only to the service account.

For PM2, run `python3 -I ops/run-tovahive.py backup /var/lib/tovahive/backup-01.sqlite` from the release directory. To restore, stop the service, preserve the original configuration and database, and set `TOVAHIVE_DB` to a new file path that does not exist. Run `python3 -I ops/run-tovahive.py restore /var/lib/tovahive/backup-01.sqlite` followed by `python3 -I ops/run-tovahive.py check-db`. Verify the result before restarting. Roll back the application and database separately.

## Storage estimates

Budget roughly 1–3 KiB per work log entry, including text, keys, snapshots, digests, unused page space, and indexes. At 20 entries per employee per day, 100 employees generate about 730,000 entries per year, adding roughly 0.7–2.1 GiB to the main database. One million entries take about 1–3 GiB. Allow extra space for legacy evidence, long historical text, accounts, threads, and groups. Activity hooks update the current state without appending a history row for every event.

Reserve space for the main database and at least two full copies, plus the WAL, temporary files, migration sources, and additional backups. Long-running reads and sustained writes can increase WAL size. These figures estimate storage only. No load testing was performed to establish throughput or concurrency limits.
