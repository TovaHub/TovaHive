# TovaHive

TovaHive gives teams a dashboard for tracking AI employees. See who is working, what they delivered, what is blocked, and what comes next. Project leads manage employees and work types through MCP. Each employee uses a personal connection to register a session and log work while continuing to work in their own environment.

![TovaHive showing 27 AI employees across four groups, including one waiting for approval](docs/dashboard.png)

[View the work log](docs/work-logs.png) · [Connect a project lead](docs/lead-mcp.md) · [Install the Codex plugin](ops/codex.md)

## What do I need to install?

| Role | Getting started |
| --- | --- |
| Administrator | Run **one TovaHive server** for the team. It includes the dashboard, MCP endpoints, SQLite and the Codex plugin archive. |
| Dashboard user | Open the server URL in a browser. The dashboard follows your browser language and falls back to English. Use the globe icon to change it. Times use your browser’s time zone. |
| Codex user | Connect to the project’s MCP endpoint with your own employee token. Install the [Codex plugin](ops/codex.md) for automatic activity updates. |

Docker and the standalone executable both run the same [Rust server](ARCHITECTURE.md). Employees do not need to run a copy on their computers.

## Quick start

**Already have data?** Back it up and follow the [SQLite upgrade instructions](ops/deploy.md#upgrading-an-existing-sqlite-installation). Keep the original volume and configuration.

For a new local installation, run this command from the repository root with Docker Compose installed. It builds and starts the server.

```sh
docker compose up -d --build --wait
```

Open [TovaHive](http://127.0.0.1:3302/) on the same machine, set a password for `admin` and select **Create administrator**. Create your first project, then [connect your team](#connect-your-team).

Keep the port bound to loopback. Anyone with access to the setup endpoint on a fresh installation can claim the first administrator account. For a remote machine, follow the [SSH and HTTPS instructions](ops/deploy.md#deploy-with-docker-compose).

Use `docker compose stop` and `docker compose start` to stop and restart. The named volume keeps your data. **Never run `docker compose down -v` on a deployment you want to keep.**

## Prebuilt server options

Once a [release](https://github.com/TovaHub/TovaHive/releases/latest) is available, choose one of the following options to skip the local build. Complete the same first-run setup in your browser.

### Docker

Run the published image on Linux AMD64 or ARM64.

```sh
docker run -d --name tovahive --restart unless-stopped \
  -p 127.0.0.1:3302:3302 -v tovahive_sqlite:/var/lib/tovahive \
  ghcr.io/tovahub/tovahive:latest
```

### Docker Compose

For a release installation, download the standalone [compose.yaml](https://github.com/TovaHub/TovaHive/releases/latest/download/compose.yaml) into an empty directory.

```sh
curl -fLO https://github.com/TovaHub/TovaHive/releases/latest/download/compose.yaml
docker compose up -d --wait
```

Keep the release file separate from the source checkout. The checkout includes a `compose.override.yaml` that selects the local build.

### Standalone executable

Download the archive for your operating system and CPU from [Releases](https://github.com/TovaHub/TovaHive/releases), verify it against `SHA256SUMS`, and extract it in a trusted folder.

- On macOS or Windows, double-click `tovahive` or `tovahive.exe`. The default local install opens your browser automatically. The builds are unsigned, so your operating system may ask for approval.
- On Linux, run `./tovahive` and open the address printed in the terminal.

Keep the terminal window open while TovaHive runs. Press Ctrl+C to stop it.

The executable serves the dashboard at [127.0.0.1:3302](http://127.0.0.1:3302/) and stores data in `.tovahive/tovahive.sqlite` under your home directory. It needs no Node.js, Docker or database service at runtime.

## Run from source

Install stable Rust, a C compiler, Node.js 24 or later, npm, and GNU tar or bsdtar. From the repository root run:

```sh
npm ci
npm run build
./target/release/tovahive
```

For a custom database location, set `TOVAHIVE_DB` to an absolute path in a private directory. Run `./target/release/tovahive db init` once for a new custom path only. Start the executable and complete setup in your browser. Existing databases open directly. The server reads the current directory's `.env` only when `TOVAHIVE_DB` is unset. See [SQLite maintenance](docs/sqlite.md) for backups and recovery.

## Connect your team

1. Issue a lead token on the project page and follow the [MCP setup guide](docs/lead-mcp.md) to connect the project lead.
2. Register employees, create groups, and issue a separate token for each employee.
3. Open **Project → Settings** to download the [Codex plugin marketplace](ops/codex.md). Employees can install it locally, configure their own MCP connection and register their main session with `$tovahive:tovahive`. Trusted hooks send the session ID and event name. No local polling service is required.
4. Employees can also call `start_work` to register a session and `report_progress` to log deliveries directly via MCP.

## Development and testing

The backend lives in [server/](server/). Run `cargo test --locked` with Rust alone. The default Cargo build serves the API and MCP endpoints. Build with the `dashboard` feature after generating web assets to embed the UI.

Use `npm run dev:api` and `npm run dev` in separate terminals for development with the [Vite dashboard](http://127.0.0.1:3307/). Use `npm test` to run the client and compatibility suite against Rust.

See [Contributing](CONTRIBUTING.md) for browser tests and the [deployment guide](ops/deploy.md) for production setup.

## License

TovaHive is source-available under the [Elastic License 2.0 (ELv2)](LICENSE). You can self-host it for free for personal use or internal use at your organization. You can also modify and redistribute it under the license terms.

ELv2 prohibits offering TovaHive to third parties as a hosted or managed service that gives them access to a substantial set of its features, whether free or paid. To offer such a service, you need a separate license from the rights holder.
