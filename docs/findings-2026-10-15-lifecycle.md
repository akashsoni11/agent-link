# Codex lifecycle: an MCP process is not a visible TUI (2026-10-15)

Live experiment: `scripts/probe-codex-lifetime.mjs`, recorded through build-check as
`codex-lifetime`. This is not an ex1–ex6 acceptance check.

An isolated Codex 0.162.1 app-server, configured with the probe MCP server through
command-line overrides, accepted a visible Superset TUI over `--remote`. The client
successfully resumed/subscribed to the TUI's exact native thread. After disposing that
one test-owned pane, both the thread and its per-thread MCP process remained live:

| Seconds after pane close | Thread loaded | MCP pid 73962 alive |
|---|---|---|
| 0 | yes | yes |
| 3 | yes | yes |
| 68 | yes | yes |

Thread: `01a13ebb-77af-7c13-b3bc-e0f3ce675b1e`. Pane:
`583d9dd6-83db-4553-8957-8b4ffe897762`. Probe output:
`.build/live/lifetime-1792053832667/result.json` (local runtime artifact).
The script closed the pane and terminated its test-owned server; persistent user
configuration was not edited. Normal Codex test rollout files remain.

This falsifies the proposed claim that a per-thread MCP pid lives exactly as long
as its visible session. It does not establish how long it would have remained live
without the bridge subscription; earlier measurements without that subscription
showed approximately 40–62 seconds before unload. Loaded/idle and an MCP pid cannot
prove that a window is still attached. The native schema's `canAcceptDirectInput`
means input capability, not window attachment; `originator` is historical, not the
current attached client. No native window-count method was found in the generated
0.162.1 request schema.

## Build decision

Preserve visible-only delivery by observing the native TUI control connection, not
by guessing from loaded-thread or MCP liveness. The launcher selects a transparent
local WebSocket-over-Unix-socket proxy. Each TUI keeps its ordinary app-server
protocol, rendered output and human approval handling. The proxy observes successful
`thread/start`, `thread/resume`, `thread/fork`, `thread/unsubscribe` and disconnects;
only an attached, non-helper conversation joins. Peer turns use that same native
client transport, with no sandbox or approval overrides. All native server requests
pass through to the TUI unchanged. This also exposes human steer/interrupt input
for conservative answer attribution.

This is an internal transport change from the proposed one-observer connection.
It is not a claim that the proxy already passes live acceptance; those checks follow
its integration. Sessions started directly against the upstream daemon rather than
through the supplied launcher cannot safely auto-join and must be refused visibly.
A daemon-owned short-lived anchor process can project each joined endpoint into the
Claude registry without depending on an MCP pid's lifetime.

Grok discovery lead (not yet validated): the installed binary includes a native
`~/.grok/active_sessions.json` registry with `session_id`, `pid`, `pid_start`, `cwd`
and `opened_at`. It may supply live native-session evidence when cross-checked with
process start time and the correct leader connection; saved ACP `session/list` alone
still must not admit a session.
