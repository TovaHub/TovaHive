# Working on TovaHive

Read [ARCHITECTURE.md](ARCHITECTURE.md) for module boundaries and [CONTRIBUTING.md](CONTRIBUTING.md) for local checks.

- The production server is in `server/`. Keep the Rust-only build independent of Node and generated frontend files. The dashboard lives in `web/`. Integration tests live in `tests/`.
- Follow Rust naming and visibility conventions. Prefer explicit Axum handlers and rmcp tool groups. Keep shared business rules in the corresponding domain module. Introduce abstractions when they remove demonstrated duplication or enforce an invariant.
- Scope queries and writes to the authenticated project. Preserve the distinction between administrator, lead and employee access. Check tool visibility and direct invocation together.
- Use disposable databases and random local ports for integration tests. Keep credentials, session cookies, private work logs and database files out of repository changes and output.
- Write shared documentation and comments in English. Explain compatibility requirements and decisions that are difficult to infer from the code.
- Run the relevant checks from the contribution guide. Report any unverified behavior explicitly.
