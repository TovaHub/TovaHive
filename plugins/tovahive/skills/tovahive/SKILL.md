---
name: tovahive
description: "Use when the user asks to register a TovaHive employee session, check their work groups or report progress to their TovaHive project."
---

Use the employee's existing MCP connection named `tovahive`. If it is missing or lacks `start_work`, ask the user to check the employee connection in project settings. Never ask for or print a token.

- Only register the current main session when the employee asks to join or hand over. Tell them a new session takes over from the previous one. Never register a subagent. Read only `CODEX_THREAD_ID` from the local environment, then call `start_work` with that UUID as `thread_id`. Never invent an ID or reuse another thread's ID.
- Confirm the returned employee name, role and relative work directory with the user. If the identity is unexpected, stop. Never switch credentials or open another employee's directory.
- Codex invokes `sync_status` automatically through trusted hooks. Do not invoke it yourself, poll, inspect transcripts or copy prompts, tool inputs, outputs or session titles into reports.
- For an authorized progress report, call `list_work_types` to check group membership and types. Ask which group when ambiguous. Use `report_progress` with a short factual `summary` (at most 200 characters), a new stable `event_key`, and the chosen `unit` and optional `work_type`. Redact sensitive information. Retry the same delivery with identical fields and key. Confirm success only after receiving a receipt. A stopped turn is not proof of delivery.
