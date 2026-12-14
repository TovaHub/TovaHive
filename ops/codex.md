# Connect employees with the TovaHive Codex plugin

Use local Codex with support for plugin hooks and the `mcp_tool` handler. There is no separate desktop client, log reader or background service. The plugin runs on Codex events. Older clients can still use MCP for work reports without automatic status.

We verified all five hooks loaded in Codex CLI 0.177.4. On 0.167.0 the plugin installed but no hooks loaded in our test. Check `codex --version` and the hook list in the client you actually use. A desktop app and a terminal can use different Codex versions. If the hooks are missing, update the client before troubleshooting the employee connection.

## Install a trusted local marketplace

1. Ask the project lead to [register the employee](../docs/lead-mcp.md) and issue a personal token. Keep it in an approved secret store. Never give an employee the lead credential.
2. In the dashboard, open **Project → Settings → Codex plugin for employees**. Share the downloaded archive and the employee configuration with the employee through a trusted channel. The archive is the same for all projects and contains no URL or credential.
3. Extract the archive into an empty, permanent folder. Keep the hidden `.agents` directory. If you already have the full source tree, use its root instead. From the directory containing `.agents` and `plugins`, run:

```sh
codex plugin marketplace add .
codex plugin add tovahive@tovahub
```

The first command registers the [catalog](../.agents/plugins/marketplace.json). The second installs the [plugin](../plugins/tovahive/plugin.json). Alternatively, after adding the source, open the TovaHub marketplace in the desktop plugin browser and install TovaHive. A direct install link only works after registering the source. When a reviewed release is available on GitHub, `codex plugin marketplace add TovaHub/TovaHive --ref <release-tag>` can replace the first command. Do not register both sources with the same name.

## Connect one employee

Keep each employee in a dedicated trusted workspace and Codex environment. Merge the snippet from Settings into that workspace's private `.codex/config.toml`. Replace the example URL with your own project endpoint. Use HTTPS for remote connections. A loopback URL works only on the server machine. Review any existing server with the same name first.

```toml
[mcp_servers.tovahive]
url = "https://hive.example.org/projects/demo/mcp"
bearer_token_env_var = "TOVAHIVE_EMPLOYEE_TOKEN"
```

Supply `TOVAHIVE_EMPLOYEE_TOKEN` to the Codex process from the employee's secret store. GUI applications may have a different environment from a terminal. Keep the token out of chat, shell history, project files and plugin archives. Exclude it from child shells through the Codex shell environment policy. Use a separate process or profile for a different employee. Do not configure a global employee connection for unrelated workspaces.

The server name must be `tovahive`. The plugin uses this existing connection so a shared package never has to guess a self-hosted URL or embed a token. If you restrict MCP tools, allow `start_work`, `sync_status`, `list_work_types` and `report_progress`.

Restart Codex, check the MCP connection, and review and trust the [five hooks](../plugins/tovahive/hooks/hooks.json) for the intended workspace. In a new **main** session ask:

> $tovahive:tovahive Register this employee session and confirm my role and work directory.

If Codex asks for permission, verify the project and approve the `start_work` call for this registration. Declining leaves the session unregistered. Check the employee ID and work directory in the receipt. A new registration takes over from the previous session. A retired session cannot take over again. A repeated registration of the current session preserves its state. Do not register subagents.

## Verify events and work logs

Open the project dashboard. A newly registered session shows **Unknown** until its first accepted hook event. After registration, send a second request and check the employee's latest activity. A fast turn may finish before you see the intermediate status.

| Host event | Dashboard |
| --- | --- |
| UserPromptSubmit or PreModelRequest | Working |
| PermissionRequest | Awaiting approval |
| Stop | Idle |
| Interrupt | Interrupted |

The hook arguments contain the session UUID and event name only. They exclude titles, prompts, paths, tool inputs and outputs. Hooks can fire before registration and in other sessions with the same connection. The server discards events unless the authenticated employee and current registered thread both match. Events are employee-authenticated activity signals, not evidence of completed work. Subagent activity may share the parent session ID.

The server timestamps events on arrival and coalesces repeats of the same state within 30 seconds. After 15 minutes without a fresh event the board shows **Unknown**. A quiet long-running command, disconnection or crash can all cause this. The plugin does not poll or keep a retry queue. Missing events can leave an old state visible until the next event or expiry. A hook waits at most two seconds for the tool. The plugin never sends permission decisions.

If the status stays unknown, verify the workspace is trusted, the hooks are enabled and trusted, the employee token reaches Codex, and `sync_status` is available on the named MCP connection. Start a new turn after reconnecting. A hook cannot establish a disconnected MCP connection. See [Codex hook behavior](https://learn.chatgpt.com/docs/hooks) and [plugin packaging](https://developers.openai.com/plugins/build/plugins).

To test work logs, register two disposable employees separately and submit a different `report_progress` event key from each session. Verify authors, groups and receipts. Revoke both test credentials and confirm the previous connections lose access. Disabling the plugin alone does not revoke credentials.

## Upgrade or disconnect

To update a local archive, extract a trusted replacement to a fresh directory, remove the old plugin and marketplace, and repeat the install steps. Review changed hooks again. To disconnect permanently, revoke the employee token, remove its private MCP configuration and secret, and run:

```sh
codex plugin remove tovahive@tovahub
codex plugin marketplace remove tovahub
```

Only remove the marketplace if you no longer need other plugins from it.
