# Findings: admitting Codex 0.164.0 (2026-10-24)

Codex's managed app-server daemon (`~/.codex/packages/app-server-daemon/`) auto-updated to 0.164.0
while the standalone CLI stayed on 0.163.0. Threads report the app-server's version as
`cliVersion`, so every session — including 0.163.0 TUIs attached through the proxy — was refused as
`UNTESTED_VERSION` ("outside the tested 0.162.x–0.163.x range"). `node scripts/tui-steady.mjs --joins`
reproduced it against the owner's running daemon.

## 1. Protocol and launcher surface

`node scripts/compare-codex.mjs 0.163.0 0.164.0` (the script now also finds releases under the
app-server-daemon install). Relied-upon definitions are unchanged except:

- `TurnStartParams`, `TurnSteerParams`: one new optional `responsesapiClientMetadataPatch` and an
  edited description. agent-link sends `turn/start` with only `threadId` and `input`, and reads only
  `threadId` from TUI-originated `turn/steer`.
- `ThreadItem`: only the `imageGeneration` variant changed (`fileId` alternative, `inputImages`).
  agent-link reads only `agentMessage` items, which are unchanged.

The script now accepts exactly these kinds of change (descriptions; optional properties beside
unchanged ones with the same required set; union variants agent-link does not read) and still fails
on anything else. Additive elsewhere: client requests `thread/sample`, `thread/sample/cancel`,
`feedback/save`. Notifications and server requests are identical. 0.162.1 vs 0.163.0 still passes;
0.154.0 vs 0.164.0 still fails (`UserInput`, `MessagePhase` changed, rollback definitions removed).

`codex --help` adds one subcommand, `migrate-nfs-db` (an experimental SQLite migration), now in
`codexPassthrough`.

## 2. Live checks on 0.164.0

Both `scripts/live-codex.mjs` modes passed with the isolated app-server on 0.164.0 (rollouts record
`cli_version` 0.164.0) and the TUIs on the standalone 0.163.0, the owner's actual mix. Two harness
adjustments, both per-run `-c` overrides that write nothing:

- `check_for_update_on_startup=false`: with an update pending, the 0.163.0 TUI stops on its update
  prompt before it connects.
- `approvals_reviewer="user"` in `--lifecycle`: the owner's config routes approvals to Codex's
  `auto_review` subagent, which approved the escalated command without a human, so the "approval
  waits on the human" contract could not be observed.
