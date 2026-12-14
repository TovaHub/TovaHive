# Deployment and Codex activity

For a local trial, follow the [README quick start](../README.md#quick-start). For a shared team dashboard, use Docker Compose with HTTPS on a dedicated Linux server. If you already use PM2 and Nginx, you can choose the [manual deployment](#manual-deployment) instead.

## Deploy with Docker Compose

Use a trusted host with [Docker and Compose](https://docs.docker.com/compose/install/). Check that `docker compose up --help` lists `--wait`. Point your domain to the host and allow TCP ports 80 and 443. Make sure both ports are free. Keep port 3302 private. Run the commands below from the project root on the server.

### 1. Start the dashboard and set a password

For an existing installation, follow the [upgrade instructions](#upgrading-an-existing-sqlite-installation). For a fresh installation, put the standalone release `compose.yaml` in an empty directory on the host. Leave `STAFF_ORIGIN` and `COMPOSE_PROFILES` unset until setup is complete.

```sh
docker compose up -d --wait
```

When using the full source checkout, keep `compose.override.yaml` and add `--build` to that command. The override uses the local image `tovahive:local`. A standalone Compose file pulls the published image. Set `TOVAHIVE_IMAGE` to a specific published tag to pin a release.

On your computer, forward the server's loopback port over SSH. Replace the example login and host.

```sh
ssh -N -L 127.0.0.1:3302:127.0.0.1:3302 user@hive.example.org
```

Open [the local dashboard](http://127.0.0.1:3302/) and set the administrator password. Confirm that you can open the workspace, then close the tunnel. Keep the app on a trusted Docker network and publish only to loopback. Do not expose the unconfigured service through a proxy or on a shared network. On a shared host, provision the account offline before starting the service using the [manual deployment](#manual-deployment) procedure.

### 2. Enable HTTPS

Create `.env` next to `compose.yaml`. If the file exists, update the relevant fields and keep the other settings. Replace the example origin with your HTTPS origin, without a path after the domain.

```dotenv
STAFF_ORIGIN=https://hive.example.org
COMPOSE_PROFILES=https
```

```sh
docker compose up -d --wait
docker compose ps
curl -fsS https://hive.example.org/api/health
```

The first certificate request may take a moment. Open your HTTPS URL, sign in, create a project, and [connect your team through MCP](../docs/lead-mcp.md). Once HTTPS is enabled, sign in through the domain because the browser requires HTTPS for secure cookies.

If the host already runs a reverse proxy, set only `STAFF_ORIGIN` and omit `COMPOSE_PROFILES`. Forward all paths on the domain to `http://127.0.0.1:3302`, preserve the original `Host` and `Authorization` headers, and disable event stream buffering. The Nginx template below checks the PM2 release directory and requires changes for a container deployment.

### Data and maintenance

The default Compose project is `tovahive` and the named SQLite volume is `tovahive_sqlite`. The image prepares a private `db` subdirectory owned by `tovahive` in the volume. The application runs as a non-root user.

Use a local disk and persist the entire directory so the service account can create WAL and shared memory files. For a custom bind mount, create the `db` subdirectory first with mode `0700` and the UID and GID of `tovahive` in the image (both 1000). Restrict access to the host and Docker.

| Task | Command |
| --- | --- |
| Check status and recent logs | `docker compose ps` and `docker compose logs --tail=80` |
| Stop and start services | `docker compose stop` and `docker compose start` |
| Reset the admin password and revoke existing sessions | `docker compose exec app bash ops/admin.sh reset` |
| Apply a domain change | `docker compose up -d --wait` |

### Upgrading an existing SQLite installation

1. Stop new writes and create a [restorable backup](../docs/sqlite.md#backup-and-recovery). Keep the previous application version and configuration.
2. Preserve the original `.env`, Compose project name and SQLite volume. Confirm that the original database is present. An empty volume can start a new installation. Skip initialization and account creation.
3. For a release installation, update any pinned image tag, then run `docker compose pull app` and `docker compose up -d --wait`. For a source checkout, update the source and run `docker compose up -d --build --wait`.
4. Run `docker compose exec -T app tovahive db check`. Sign in and verify projects, work history and an existing MCP connection before resuming writes.

To roll back, stop the new service and use the previous application with the pre-upgrade backup in a separate volume. Reconcile any writes made after that backup and repeat any credential revocations. **Never run `docker compose down -v` or prune the old data volumes.**

### Troubleshooting

- If the app fails to start, run `docker compose ps -a` and `docker compose logs --tail=80 app`. Check container status, port conflicts, volume permissions, database initialization, and leftover settings from older releases.
- If the domain is unreachable, check certificate issuance with `docker compose logs --tail=80 https`. Verify DNS, ports 80 and 443, and the firewall.
- For HTTP 403 responses, make sure the browser origin matches `STAFF_ORIGIN` exactly. Run `docker compose up -d --wait` again after changing the configuration.

## Manual deployment

This example serves TovaHive at the domain root using Linux, SQLite, PM2, and Nginx. Replace `hive.example.org` with your domain.

1. Install Node.js 24 LTS or later, Python 3, PM2, and Nginx. Create a dedicated system user and group named `tovahive`. On a fresh installation, run `install -d -m 0700 -o tovahive -g tovahive /var/lib/tovahive`. PM2 uses Node.js for process management. It launches the compiled Rust server through the privilege-dropping Python wrapper.
2. Run `npm ci` and `npm run build` on a trusted build host with stable Rust and a C compiler targeting the deployment platform. Place `target/release/tovahive` (as `tovahive`), `LICENSE` and the `ops/` directory in `/opt/tovahive/releases/<40-character-commit-id>/`. The directory should be owned by root and readable but not writable by the service account.
3. As an administrator, run `python3 -I ops/configure-env.py` in the release directory. Enter the HTTPS origin and SQLite path when prompted. The default is `/var/lib/tovahive/tovahive.sqlite`. The script writes `/etc/tovahive/tovahive.env` with read and write access limited to root. For updates, use `--stage` to write a separate candidate file and review it before replacing the active configuration. Keep this file out of the repository.
4. **Fresh installations only.** Run the following commands as an administrator in the release directory to initialize the database and set a temporary password. The script reads the configuration, then switches to the service account. Change the password immediately after the first sign-in and before allowing external access.

```sh
python3 -I ops/run-tovahive.py init-db
python3 -c 'from getpass import getpass; print(getpass("Temporary password: "))' | python3 -I ops/run-tovahive.py bootstrap-manager
```

5. On the isolated deployment host, confirm that PM2 is running and execute `bash ops/activate-release.sh <40-character-commit-id>`. This example uses root's PM2 instance. The script verifies the database as the service account, checks local port 3302 and the health endpoint, then switches `/opt/tovahive/current` on success. Before upgrading, back up the database and keep the previous release. Rolling back the application does not restore the database.
6. Update the domain, certificates, and ACME directory in the [Nginx template](nginx-tovahive.conf). For initial setup, you can use the [restricted socket template](nginx-tovahive-setup.conf) with restricted permissions on the parent directory. Test the configuration before enabling it. Keep the API bound to loopback and disable proxy buffering for event streams.

## Sync Codex activity

Follow the [employee connection guide](codex.md) to connect the [TovaHive plugin](../plugins/tovahive/plugin.json) to each employee's MCP server. The plugin uses the same project endpoint and personal token as work reports.

Review the [hook definitions](../plugins/tovahive/hooks/hooks.json) against your organization's data handling requirements. The hooks send a session ID and event name. Only events for the employee's registered session update the board. They omit prompts, tool arguments, outputs, and session titles.

For team setup and work logs, see the [project lead MCP guide](../docs/lead-mcp.md).
