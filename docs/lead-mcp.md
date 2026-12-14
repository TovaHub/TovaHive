# Connect an AI project lead with one token

An administrator creates the project and issues the first lead token from the project page. Share the project's MCP endpoint and token with the AI project lead through an approved secret store. The lead can then register employees, issue individual credentials, manage work types, and review work logs. Coordinate assignments in Codex sessions.

All roles use the same Streamable HTTP endpoint at `/projects/<slug>/mcp`, for example `https://hive.example.org/projects/demo/mcp`. Send the token in the `Authorization: Bearer <token>` header.

| Task | MCP tools |
| --- | --- |
| Build the team | Call `upsert_employee` with a stable `id`, name, role, and `kind`. Set `canManageWorkTypes` to grant or revoke permission to manage work types. Omit it on updates to keep the current permission. Use `list_employees` to check roles, permissions, and token status. |
| Manage employee access | Call `issue_employee_token` with `employeeId` to issue or rotate a personal token. Use `revoke_employee_token` to revoke access. After rotation or revocation, the old token fails on the next request. Work history remains available. |
| Configure work types | Use `set_work_type` to set a name, icon, and enabled status for a group. Use `list_work_types` to see accessible groups and a page of work types. |
| Review work logs | `list_progress` returns the employee, summary, work type, and event ID, newest first. Filter by `unit`, `employee_id`, and `work_type`. Pass `event_id` to `get_progress_event` to read one entry. |

## Create a group and hand off work

Use `list_units` to check the current groups. Call `set_unit` with one complete group at a time. Set `expectedRevision` to `0` when creating a group.

```json
{
  "key": "guides",
  "name": "Technical guides",
  "ownerId": "editor",
  "memberIds": ["editor", "reviewer"],
  "goal": "Help readers deploy the app on their own",
  "status": "waiting",
  "result": "Published two guides",
  "nextAction": "Review reader feedback and fill in any gaps",
  "nextDue": "2026-12-20T09:30:00+08:00",
  "expectedRevision": 0
}
```

Every member must belong to the project, and the group lead must be a member of the group. Choose `active`, `waiting`, `blocked`, or `paused` for `status`. Include `blocker` when the group is blocked. You can supply a safe HTTPS link to supporting evidence in `evidenceUrl`. The member count reflects assignments only. When pausing work, keep the lead and a review date in place.

Before editing a group, fetch it again. Copy `revision` to `expectedRevision` and remove the server fields `updatedAt` and `revision` before submitting. If the versions conflict, review your teammates' changes first. Omitting the blocker or evidence link clears that field.

## Configure work types

Once the group exists, call `set_work_type({"unit":"guides","key":"review","name":"Review","icon":"clipboard"})`. Keep the key `review` when renaming the type. Other groups can define their own `review` independently. Keys must contain 1 to 80 lowercase letters, digits, underscores, or hyphens and start with a letter or digit.

Employees can check the `units` field of `list_work_types` for their groups, including groups with no work types yet. Pass `{"unit":"guides"}` to list types for just that group. Employees normally see only enabled types. Employees with management permission can view and edit all types in their groups.

Pass `next_cursor` back to `list_work_types` with the same project, group filter and permissions. Start from the first page after an upgrade from the older plain-text cursor format or a change in visible groups.

Choose an icon in the group card's settings or pass `icon` through MCP. Omitting `icon` on an update preserves the current icon. New types without an explicit icon get one based on their key. Work logs display the current icon alongside the name recorded at submission.

On upgrade, existing groups inherit legacy project-wide work types. Group-specific settings take precedence, and historical entries retain their original names.

## Submit and read work logs

Employees use their own tokens to call `report_progress`. Retries preserve the event ID and recorded work. Employee names follow the current roster, even for older events. A typical request looks like this.

```json
{
  "unit": "guides",
  "work_type": "review",
  "event_key": "guides-review-v1",
  "summary": "Verified the examples in the technical guides."
}
```

Employees in one group can omit `unit`. Employees in multiple groups must specify it. The optional `work_type` must be enabled in that group. Keep the summary within 200 characters and include any filenames in the summary. The server rejects longer summaries and undeclared fields. Use a new event key for each entry. For retries, reuse the original key and content.

Start with `list_progress({"limit":5})` to see the latest entries. Employee and work log pages default to 15 entries and allow up to 30. Work type pages default to 20 and allow up to 50. Keep the same filters and pass `next_cursor` unchanged as the next request's `cursor`. A value of `null` means you have reached the last page.

Pass `unit` to `list_progress` to read a group's logs. New entries stay with the group they were filed under, even when an employee moves. For legacy entries without a group field, filtering uses current membership. Project leads should specify `unit` when reporting a group review. Legacy event keys in the form `unit/<group-key>/<unique-event>` still work.

## Register sessions and view live activity

When an employee asks to register their main session, read `CODEX_THREAD_ID` from the current environment and call `start_work({"thread_id":"<current session UUID>"})` with the employee's personal connection. Send only the thread ID. The server verifies the project and employee. Manager tokens cannot call this tool.

The response includes `employee_id`, `name`, `role`, `work_dir`, and `thread_id`. Retrying in the same session preserves its state. Register a new ID when switching sessions. The server rejects attempts to register the old session again. Revoking the employee token stops tracking and preserves work history.

The work directory is relative to the project workspace. New employees start in `team/<employee-id>/`. Imported directories keep their original paths. Read the employee profile, memory, and current handoff before resuming work.

The [TovaHive Codex plugin](../ops/codex.md) calls `sync_status` automatically through lifecycle hooks. The hooks send only a session ID and event name. The server updates activity only for the employee's registered main session. Do not call `sync_status` manually.

The dashboard lists employees in each of their current groups and counts each employee once in the project total. Employees without a group appear separately. Select a count to filter by state, or search by name, role, or group. Select an employee to see their status, two most recent entries, and a link to their full history. Expand a group to open its live activity or history.

Working, idle, awaiting approval, and interrupted describe session activity. Stale sessions appear as unknown. Check delivery evidence to confirm that a task is complete.
