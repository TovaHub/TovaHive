# Contributing to TovaHive

Start with the [architecture guide](ARCHITECTURE.md) and the [license](LICENSE). Use English for shared documentation, code comments and pull requests. Keep changes small enough for another contributor to review. Explain the behavior you changed, how you tested it and any upgrade impact.

English is the source language for the dashboard. Add new messages to [the English catalog](web/i18n/locales/en/) first, then update the other locales. The dashboard uses a saved language choice when available, then the browser’s preferred supported language, with English as the fallback.

## Rust only

Install stable Rust with Cargo, rustfmt, Clippy and a C compiler for bundled SQLite. Run these checks from the repository root. The default build needs no frontend assets, Node.js or external database.

```sh
cargo fmt --all --check
cargo clippy --locked --workspace --all-targets -- -D warnings
cargo test --locked --workspace
```

For a local API instance, create a private disposable directory and initialize it once. Use a new path for each independent instance.

```sh
export TOVAHIVE_DB="$(mktemp -d)/dev.sqlite"
cargo run --locked -- db init
TOVAHIVE_BIN=./target/debug/tovahive bash ops/admin.sh
cargo run --locked
```

Visit [health](http://127.0.0.1:3302/api/health) or connect a client. To use the Vite proxy, start the server with `NODE_ENV=development cargo run --locked` and run `npm run dev` in another terminal after installing dependencies. Keep development servers on loopback.

## Dashboard and client tests

Use Node.js 24 or later and GNU tar or bsdtar. Install dependencies with `npm ci`. The tests create temporary databases and use random loopback ports.

| Command | Coverage |
| --- | --- |
| `npm test` | Builds the Rust server and runs TypeScript client, storage, compatibility and plugin tests |
| `npm run build` | Checks TypeScript and embeds the dashboard and Codex plugin archive into the release binary |
| `cargo test --locked --all-features` | Includes embedded asset and deep-link tests after building the web assets |
| `npm run test:browser` | Builds the UI and server, opens Chromium, signs in, creates a project, reloads and watches for an MCP activity transition |

For the browser test, install the headless browser with `npx --no-install playwright-core install chromium --only-shell` or set `CHROMIUM_EXECUTABLE` to a local Chromium executable. Set `TOVAHIVE_TEST_SERVER=./target/release/tovahive` to test an existing release binary. The browser test needs a build with the dashboard feature.

## Release builds

Run `docker compose up -d --build --wait` in the checkout to test a local image. A release ships just `compose.yaml` for installations using GHCR. Test both paths on disposable volumes. For a new standalone install, run the release executable with a temporary home directory and open the URL it prints.

The release workflow runs checks and packages standalone builds for Linux and macOS on AMD64 and ARM64, and Windows on AMD64. Publishing requires a stable `vX.Y.Z` tag matching the Rust package version in the upstream repository. The workflow pushes the version tag and `latest` to GHCR and attaches the binaries, Compose file and checksums to GitHub Releases. Verify anonymous image pulls and package visibility before announcing the first release.

## Making a change

- For a dashboard request, add a handler under `server/src/http` and register it in `router.rs`. Keep admin actions behind the session check. Reject unknown input fields.
- For an MCP tool, choose the smallest appropriate role group under `server/src/mcp`. Document its input and effects. Check both tool discovery and a direct call from an unauthorized role.
- Share business logic between transports. Keep simple operations in one module. Split modules when responsibilities diverge. Prefer explicit functions and ordinary Rust types over new framework abstractions.
- For a wire change, update the TypeScript client and its contract tests. Preserve existing names, omitted fields, timestamps and error behavior unless the change includes a migration plan.
- For storage changes, add a numbered SQL migration, register it in `db/migrations.rs` and test it against an earlier schema. Never use a production database in tests.
- Review generated code and understand it before proposing a change. Exclude real credentials, private work logs, local database files and generated builds.

See [Security](SECURITY.md) before reporting a sensitive issue.
