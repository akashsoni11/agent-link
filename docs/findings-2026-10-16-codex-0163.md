# Findings: admitting Codex 0.163.0, and the title-helper thread (2026-10-16)

Codex 0.163.0 was installed (`~/.local/bin/codex`) and every real session was refused as
`UNTESTED_VERSION`. Loadout showed `INELIGIBLE_THREAD` instead, which hid the real reason. This
note records the evidence used to admit 0.163.x and the helper-thread defect found on the way.

## 1. Protocol and launcher surface: unchanged where agent-link relies on it

`node scripts/compare-codex.mjs 0.162.1 0.163.0` generates both releases' app-server JSON schemas
(`--experimental`) from `~/.codex/packages/standalone/releases/` and compares them.

- Byte-identical: `Thread` (id, cwd, cliVersion, ephemeral, threadSource, status, name),
  `ThreadStatus`, `ThreadSource`, `ThreadStart|Resume|ForkResponse`, `ThreadReadParams`,
  `TurnStartParams/Response`, `UserInput`, `Turn`, `TurnStatus`, `TurnStarted|CompletedNotification`,
  `ThreadStatusChangedNotification`, `ItemCompletedNotification`, `ThreadItem`, `MessagePhase`,
  `ThreadUnsubscribeParams`, `TurnSteer|InterruptParams`, `InitializeParams/Response`.
- Server requests (approval/user-input/elicitation names) are identical.
- Additive only: client requests `thread/readState/update`, `thread/items/read`; notification
  `thread/readState/changed`; an optional `readState` beside `thread` in `ThreadReadResponse`.
  Other changed definitions (`ResponseItem`, `ContentItem`, realtime voices, list params) are not read.
- `codex --help` subcommands are identical; every one is TUI (`resume`, `fork`) or in
  `codexPassthrough`; the hidden `responses-api-proxy`, `stdio-to-uds`, `execpolicy` still exist.

The script fails on 0.154.0 vs 0.163.0 (Thread, start/resume/fork results, turn params changed), so
it is not vacuous.

## 2. Live checks on 0.163.0

Both `scripts/live-codex.mjs` modes passed with the app-server and every visible TUI on 0.163.0.
TUI binaries were confirmed per process with `lsof` while the panes ran.

- `--lifecycle`: real native approval reached the visible TUI, nothing supplied consent, a second
  peer request stayed queued with no attempt, closing the TUI revoked the binding.
- `--resume-fork`: request → correlated answer delivered; close → left; `resume` rebinds the same
  endpoint at a higher generation; `fork` joins as a new endpoint.

## 3. The title-helper thread arrives on the TUI's own connection, after the real thread

`spikes/tap-codex-threads.mjs` put a transparent tap between one visible 0.163.0 TUI and an isolated
app-server ([condensed log](../spikes/evidence/2026-10-16-codex-0163-threads.json)):

| ms | Direction | Message |
|---|---|---|
| 1712 | TUI → server | `initialize` (`codex-tui` 0.163.0) |
| 2004 | server → TUI | `thread/start` result: real thread, `ephemeral: false`, `threadSource: user` |
| 3446 | TUI → server | `thread/start` `{ephemeral: true, threadSource: thread_title}` |
| 3495 | server → TUI | its result: `ephemeral: true`, `threadSource: thread_title` |
| 7607 | TUI → server | `thread/unsubscribe` of the helper, then `thread/name/set` on the real thread |

**Consequence.** The proxy used to treat that helper result as a refused thread: `unbind()` then a
replacement `INELIGIBLE_THREAD` candidate. On an admitted version that removes the just-joined
endpoint about 1.5 s after it joins; on a refused version it overwrites `UNTESTED_VERSION`, which
is what Loadout showed. Helper threads (`ephemeral` or `threadSource: thread_title`) are now ignored
entirely. `INELIGIBLE_THREAD` remains for uninitialized or id-less threads. Both orders are covered
in `test/codex-proxy.test.mjs`; on the old code the fixture reproduced both failures.
