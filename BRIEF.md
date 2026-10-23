# Brief: Codex 0.164 approval
**Started**: 2026-10-24 · **Owner's words**: "see and fix this issue with new version of codex" (screenshot: Not Joined — "A version agent-link hasn't been tested with · Codex 0.164.0 is outside the tested 0.162.x–0.163.x range")

## Goal
The owner's Codex sessions join the agent-link network again now that Codex's managed app-server daemon
auto-updated to 0.164.0. The version gate admits 0.164.x only on the same evidence used for 0.163
(relied-upon protocol and launcher surface unchanged, real TUIs join and behave), and still refuses
untested versions.

## Success examples
<!-- append-only: never edit or delete an example's text. Add new ones at the end with "(added <date>: why)".
     Superseding needs the owner's decision: append "(superseded by #N, <date>: <owner's reason>)" to the
     old one and add #N with "(replaces #M, <date>)". -->
1. Given the owner's running Codex 0.164.0 app-server daemon, when a real Codex TUI connects through a freshly built agent-link proxy, then its thread joins (a joined codex endpoint, no UNTESTED_VERSION candidate) and the TUI stays on one tunnel for 12 s. Check: `node scripts/tui-steady.mjs --joins` (fails on the old gate).
2. Given the 0.163.0 and 0.164.0 binaries on disk, when `scripts/compare-codex.mjs 0.163.0 0.164.0` runs, then every relied-upon schema definition and method is unchanged and every 0.164 subcommand is classified as TUI or passthrough. Check: `node scripts/compare-codex.mjs 0.163.0 0.164.0`. (superseded by #5, 2026-10-24: owner accepts optional additions and changes in parts agent-link does not read)
3. Given an isolated 0.164.0 app-server, when the live lifecycle and resume/fork scripts run against real TUIs, then both pass. Check: `node scripts/live-codex.mjs --lifecycle`, `--resume-fork` with 0.164.0 first on PATH.
4. Given the change, when the full suite runs, then 0.162.x–0.164.x threads join, 0.165 and 0.161 are refused UNTESTED_VERSION with a reason naming the 0.162.x–0.164.x range, `hello.tested.codex` is `0.164.x`, and `codex migrate-nfs-db` is passed through by the launcher. Check: `npm test`.
5. Given the 0.163.0 and 0.164.0 binaries on disk, when `scripts/compare-codex.mjs 0.163.0 0.164.0` runs, then no relied-upon definition changes except by descriptions, optional properties added beside unchanged ones (same required set), or union variants agent-link does not read (agentMessage unchanged); relied-upon methods and server requests are all present; and every 0.164 subcommand is classified as TUI or passthrough. The same script still fails on 0.154.0 vs 0.164.0. Check: `node scripts/compare-codex.mjs 0.163.0 0.164.0`, plus `compare-negative`. (replaces #2, 2026-10-24)

## Constraints
- Widen the gate only if examples 3 and 5 (5 replaces 2, owner 2026-10-24) show no relied-upon difference; otherwise stop and report.
- Do not restart the owner's launchd daemon or touch live TUIs attached to it; the owner runs the restart.
- No writes outside this directory; live sockets/state under `.build/`. Exception (owner, 2026-10-24): Codex's own session rollouts under `~/.codex/sessions/` from the live Codex checks are accepted and left in place.

## Exclusions
- Loadout UI wording; Codex itself; Superset's codex wrapper.
- Versions beyond 0.164.x.

## Open assumptions
- `thread.cliVersion` reports the app-server's version (0.164.0) even when the TUI is the standalone 0.163.0, which is the owner's actual mix today; example 1 covers that mix.
- The 0.164 binary lives under `~/.codex/packages/app-server-daemon/releases/` (standalone has not auto-updated yet); the compare script looks there too.

## Working notes
- 0.163.0 → 0.164.0 `--help`: only `migrate-nfs-db` added (non-interactive, "migrate configured SQLite databases") → add to `codexPassthrough`.
