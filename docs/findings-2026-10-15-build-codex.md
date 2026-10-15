# Production Codex bridge slice (2026-10-15)

Check: `live-codex`, run through build-check using `node scripts/live-codex.mjs`.
This is live native transport evidence, **not** the complete four-harness ex1 check.

An isolated Codex app-server was started with the production official-SDK MCP server,
configured through per-process command-line overrides (no user config edits). Two
visible Superset TUIs connected through the production `Codex` native proxy and
`agent-linkd`. The second TUI's model called MCP `send` with a request addressed to
the first endpoint. The first TUI received the framed request and answered; the
exact correlated answer was delivered as a new turn to the original sender.

| Item | Observed value |
|---|---|
| Harness | Codex 0.162.1 |
| Tag | `CODEX_SLICE_1792062654378` |
| Request | `msg_2f964c53-7325-484b-b03b-302e54edc52e` |
| Sender endpoint | `ep_c236e8a6-6b23-4c37-9dcb-bd6f94230ca7` |
| Receiver endpoint | `ep_fc59b5bc-5542-49c5-99a6-f341217eb4d2` |
| Receiver native turn | `01a13f42-58fe-7bb3-8b1b-22a55b27f0e7` |
| Answer | `msg_0ba9457c-9c7f-4bbf-a694-35bb4a4d1219` |
| Answer native turn | `01a13f42-7c3e-7401-af6d-ad9e78f83783` |
| Answer body | `CODEX_SLICE_1792062654378` |
| Request state after answer | `answered` |

The test asserted different sender/receiver identities despite both TUIs sharing
one working directory. It checked the answer's `in_reply_to`, reversed endpoint
ids, and `delivered` submission state. After closing the first TUI's pane, its
endpoint disappeared from the joined directory within the test's 10-second bound,
without waiting for daemon thread unload or MCP process exit. Both test-owned panes,
the test app-server and agent-linkd were terminated in `finally` cleanup.

Local evidence: `.build/live/cx-1792062654378/evidence.json`, mailbox and TUI screens
(`screen-0.json`, `screen-1.json`). These are ignored runtime artifacts; this dated
summary and the reproducible check script are version controlled. Normal Codex
rollout files remain under its own session directory.

## Separate local protocol checks

`native-proxy` exercises the production proxy against a minimal native-wire server:
idle/busy handling, exact thread selection, no permission/sandbox turn fields,
unaltered human approval requests/responses, human-steer contamination suppressing
automatic forwarding, and disconnect removal. It is not live approval evidence.

`native-stubs` exercises real local sockets/files and short-lived anchor processes:
two independent PID-backed entries, marker parsing, native-frame deduplication,
unknown-sender refusal, and cleanup that leaves another owner's replaced entry
alone. It is not a claim of real Claude receipt-status validation.
