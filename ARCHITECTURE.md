# TovaHive architecture

TovaHive runs one Axum server per local SQLite database. It serves the dashboard, the admin API, project-scoped MCP tools and server-sent events. AI employees run in their own environments. Only explicit reports and activity transitions reach this server.

## Reading the code

Start with [the HTTP routes](server/src/http/router.rs) or [the MCP tool groups](server/src/mcp/mod.rs). Both call the same Rust business functions. A request to change a work type is a good first example.

| Step | Dashboard | MCP |
| --- | --- | --- |
| Entry | `POST /api/projects/{slug}/work-types` | `set_work_type` |
| Identity | Signed-in admin with no pending password change | Project lead or employee with work type permission |
| Handler | [http/work_types.rs](server/src/http/work_types.rs) | [mcp/work_types.rs](server/src/mcp/work_types.rs) |
| Shared operation | [Project::set_type](server/src/work_types.rs) | Same function, restricted to the employee's groups when applicable |
| Test | [Web and MCP agreement](tests/actions.test.ts) | [Group scoping and snapshots](tests/work-types.test.ts) |

The transport decides how to authenticate and present a response. The operation checks membership and updates the catalog in one transaction. A later rename leaves the type name on old reports intact.

## Module boundaries

- [main.rs](server/src/main.rs) starts Tokio. [cli.rs](server/src/cli.rs) selects the server or an offline maintenance command. [config.rs](server/src/config.rs) validates the database location, bind address and public origin.
- [http/](server/src/http/) owns request extraction, cookies, status codes, headers, static files and the SSE response. [mcp/](server/src/mcp/) owns tool descriptions, schemas and the stateless streamable HTTP transport. Discovery and invocation use the same role-specific router.
- [auth/](server/src/auth/) verifies sessions and bearer credentials. Admin cookies and project tokens are separate. The handler obtains a project from the URL and authenticated context. Tool arguments cannot select a second project.
- [employees.rs](server/src/employees.rs), [units.rs](server/src/units.rs), [work_types.rs](server/src/work_types.rs), [progress.rs](server/src/progress.rs) and [live.rs](server/src/live.rs) keep typed inputs, validation, scoped queries and response models together. Business functions take an authenticated actor or project and the database connection. They do not know about Axum requests or MCP responses.
- [db/](server/src/db/) owns SQLite connections, migrations, backups and project lookup. [state.rs](server/src/state.rs) holds shared resources. The async server submits bounded jobs to one SQLite thread. A saturated queue fails with a service error. Password hashing runs separately, with at most four concurrent checks. Failed checks are counted per normalized username.
- [shared/staff.ts](shared/staff.ts) describes the dashboard's wire types. The TypeScript integration suite uses real HTTP and MCP clients against Rust. The [persistence tests](tests/persistence.test.ts) check pagination cursors, report digests and employee session bindings after restart.

## Invariants

1. Scope every query, join, credential and cursor to its project. Recheck MCP credentials in the transaction that reads or writes data. Recheck the admin session inside each dashboard write transaction. Never serialize private database rows, password hashes or thread claims into board responses.
2. Resolve report retries before checking current membership or enabled work types. Keep the serialized input order used by the existing digest. An identical retry returns the same event ID and recorded work. Employee names always reflect the current roster, including on retries. Reusing the key for different content fails.
3. Keep group revisions, member validation and writes in one immediate transaction. Original records without an explicit group follow the legacy membership rule. A new ungrouped report stays ungrouped.
4. Registration claims a thread. A hook can update only the current binding. Silence eventually means unknown. Streams subscribe before reading, refresh on relevant changes or expiry, and check the admin session before sending a new snapshot.
5. Local startup initializes only an empty managed directory. Custom standalone paths require explicit initialization. Browser setup requires an empty account and project catalog. The first administrator and session are created in one immediate transaction. Reject foreign and future-version files. Keep numbered migrations immutable once published. Test upgrades and restore using disposable files.

## Terms

A **project** owns the roster and all work history. A **lead** manages it over MCP. An **employee** reports work with its own token. A **group** is called a **unit** on the wire. A **work type** belongs to a group. A **progress event** is a durable work log entry. **Live activity** is a replaceable observation.

For setup and commands, see [Contributing](CONTRIBUTING.md). For safe data operations, see [SQLite maintenance](docs/sqlite.md).
