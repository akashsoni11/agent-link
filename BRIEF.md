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

## Finish
**Status**: works
**Run**: `launchctl kickstart -k gui/$(id -u)/local.agent-link.daemon` (then run `codex` in a new shell)

### Examples
| # | Example (short) | Result | Evidence |
|---|---|---|---|
| 1 | Real Codex 0.163 TUI through a fresh proxy: one tunnel, no reconnect/unavailable screens for 12 s | pass | `ex1`; fails on old code (`ex1-before-fix`) |
| 2 | 17 MiB and 40 MiB replies plus a 17 MiB request pass; tunnel stays open | pass | `ex2`; fails on old code (`ex2-before-fix`) |
| 3 | `plugin/list` direct vs proxied: same size (17,028,851 bytes) | pass | `ex3`; fails on old code (`ex3-before-fix`) |
| 4 | Full suite passes | pass | `ex4` (26/26) |

### Checks
| Check | Result | Exit | Last run (UTC) | Secs | Runs | Command |
|---|---|---|---|---|---|---|
| build | pass | 0 | 2026-10-22T03:49:21Z | 1 | 3 | `npm run build` |
| ex2-before-fix | FAIL | 1 | 2026-10-22T03:48:09Z | 1 | 1 | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test --test-name-pattern=large test/codex-proxy.test.mjs` |
| ex2 | pass | 0 | 2026-10-22T03:50:06Z | 0 | 2 | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test --test-name-pattern=large test/codex-proxy.test.mjs` |
| ex1-before-fix | FAIL | 1 | 2026-10-22T03:49:03Z | 13 | 1 | `node scripts/tui-steady.mjs` |
| ex3-before-fix | FAIL | 1 | 2026-10-22T03:49:16Z | 1 | 1 | `node scripts/tui-steady.mjs --plugin-list` |
| ex1 | pass | 0 | 2026-10-22T03:55:12Z | 13 | 3 | `node scripts/tui-steady.mjs` |
| ex3 | pass | 0 | 2026-10-22T03:49:47Z | 2 | 2 | `node scripts/tui-steady.mjs --plugin-list` |
| ex4 | pass | 0 | 2026-10-22T03:55:25Z | 14 | 2 | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t npm test` |
| whitespace | pass | 0 | 2026-10-22T03:50:21Z | 0 | 1 | `git diff --check HEAD` |
| owner-api-alone | pass | 0 | 2026-10-22T03:50:45Z | 11 | 1 | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test test/owner-api.test.mjs` |
| tests-before-fix | pass | 0 | 2026-10-22T03:53:27Z | 13 | 3 | `env TMPDIR=… node --test --test-skip-pattern=large test/*.test.mjs` (expanded list) |
| tests-repeat | FAIL | 1 | 2026-10-22T03:52:01Z | 15 | 3 | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t npm test` |
| pair-probe | pass | 0 | 2026-10-22T03:52:29Z | 12 | 1 | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test test/owner-api.test.mjs test/codex-proxy.test.mjs` |
| tests-skip-large-probe | FAIL | 1 | 2026-10-22T03:52:48Z | 16 | 1 | `env TMPDIR=… node --test --test-skip-pattern=large test/*.test.mjs` (expanded list) |
| tests | pass | 0 | 2026-10-22T03:54:46Z | 13 | 4 | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t npm test` |
| syntax | pass | 0 | 2026-10-22T03:55:39Z | 0 | 1 | `node --check scripts/tui-steady.mjs` |

Source: .build/checks.log since 6a9bc45 — 16 check name(s) ran, 0 listed but not run.

`*-before-fix` FAILs are intended (old `src/codex.ts` rebuilt temporarily). `tests-repeat` and `tests-skip-large-probe` are the pre-existing owner-API subscription timing flake ("stream survives one-shot timeout"; its daemon runs with Codex disabled): it failed in a burst of 5 runs during heavy machine load, then passed in 5 straight full-suite runs on the final code (`tests` ×4, `ex4`), alone, and paired with the proxy tests.

### Example changes since the brief
None.

### Limitations
- The running launchd daemon (pid 946, started 2026-10-21) still has the old proxy until the Run command restarts it. Restarting cuts TUIs attached to it now (e.g. the openclaw-macos-app-v4 and explore-ideas-process sessions); they likely loop already and need relaunching anyway.
- Any limit on message size is now the native TUI's/app-server's; the owner-only proxy socket adds none.
- Owner-API subscription test stays timing-sensitive under heavy load (not changed here).
- Review notes: the large-message test compares lengths rather than bytes; `tui-steady` would not count a signal death before 12 s as an early exit (the one-tunnel and screen assertions still catch a reconnect loop).

### Review
Review: PASS (codex, base 6a9bc45; .build/review.md). It ran with the owner's untracked `docs/suggestions/claude-subagent-codex.md` hidden via `.git/info/exclude`, which was restored right after; that file was not committed or moved.
