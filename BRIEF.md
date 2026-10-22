# Brief: Codex proxy forwards large native messages
**Started**: 2026-10-22 · **Owner's words**: "currently agent-link has broken codex I think, cause, whenever I run codex normally it flickers and crashes, or nothing happens, take a look and see how to fix it" — then: "Codex TUIs launched through agent-link stop flickering/reconnecting: the native proxy forwards Codex 0.163's 16.2 MiB plugin/list response (currently dropped by the proxy's 16 MiB maxPayload, causing a reconnect loop)."

## Goal
`codex` launched through the agent-link launcher opens and stays connected like plain Codex. The native
proxy forwards every message the TUI and app-server exchange, whatever its size, instead of dropping the
tunnel when one exceeds a limit agent-link imposed.

## Success examples
<!-- append-only: never edit or delete an example. Add new ones at the end with "(added <date>: why)".
     An owner-approved change adds a new example and appends "(superseded by #N)" to the old one. -->
1. Given the owner's running Codex 0.163.0 app-server, when a real Codex TUI connects through a freshly built agent-link proxy and sits for 12 s, then it opens one connection, never shows "Reconnecting to server" or "conversation is unavailable", and is still running. Check: `node scripts/tui-steady.mjs`.
2. Given a native server whose reply is 17 MiB (and one of 40 MiB), when a TUI client requests it through the proxy, then the client receives it byte-for-byte and the tunnel stays open for the next request. Check: `node --test --test-name-pattern='large' test/codex-proxy.test.mjs` (fails on the old code).
3. Given the owner's app-server, when `plugin/list` is requested directly and through a freshly built proxy, then both replies have the same size (over 16 MiB today). Check: `node scripts/tui-steady.mjs --plugin-list`.
4. Given the change, when the full suite runs, then everything passes (binding, refusal, helper-thread behaviour unchanged). Check: `npm test`.

## Constraints
- Do not restart the owner's launchd daemon or touch live TUIs attached to it; prove the fix on an isolated proxy instance against the real app-server (read-only RPCs, no turns, no paid calls).
- No writes outside this directory; sockets for live checks live under `.build/t/` (macOS socket paths must be short).
- Proxy stays transparent: no message rewriting, no change to binding/refusal logic.

## Exclusions
- `src/rpc.ts` WebSocket/stdio limits (not used by the Codex proxy path).
- Superset's codex wrapper and Codex itself.

## Open assumptions
- Size limits belong to the two native endpoints; the owner-only (0600) proxy socket needs no cap of its own. Choice: `maxPayload: 0` (ws: unlimited) on both proxy sides.
- The owner's daemon picks the fix up only after a restart (`launchctl kickstart -k …`), which the owner runs.

## Working notes
- Repro (2026-10-22): wrapped `codex` loops "Reconnecting to server… / This conversation is unavailable"; plain `codex` and `codex --remote <app-server sock>` are fine. A WebSocket tap showed each tunnel dying with 1006 right after the TUI's `plugin/list`; the direct reply is 17,028,851 bytes vs the proxy's 16,777,216 `maxPayload`. ws closes the upstream with 1009, `Tunnel.close` drops both sides, the TUI reconnects, `thread/resume` of the not-yet-materialized startup thread fails ("no rollout found"), and the loop repeats.
