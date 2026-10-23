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

## Finish
**Outcome**: ready
**Run**: `launchctl kickstart -k gui/$(id -u)/local.agent-link.daemon` (already run by the owner on 2026-10-24; relaunch any Codex TUI that has not rejoined)

### Examples
| # | Example (short) | Result | Evidence |
|---|---|---|---|
| 1 | Real TUI on the owner's 0.164.0 daemon joins through a fresh proxy, one tunnel for 12 s | pass | `ex1`; fails on old gate (`ex1-before-fix`: "Codex 0.164.0 is outside the tested 0.162.x–0.163.x range") |
| 2 | 0.163.0 vs 0.164.0 relied-upon surface strictly unchanged | superseded → #5 | owner, 2026-10-24 |
| 3 | Live lifecycle and resume/fork on an isolated 0.164.0 app-server | pass | `ex3-lifecycle`, `ex3-resume-fork`; rollouts record cli_version 0.164.0 |
| 4 | Full suite: 0.162–0.164 join, 0.165/0.161 refused, hello `0.164.x`, `migrate-nfs-db` passthrough | pass | `ex4` (26/26) |
| 5 | Compare passes with only compatible changes; 0.154 vs 0.164 still fails | pass | `ex5`, `compare-negative`; strict rule failed (`ex2-before-fix`); 0.162.1 vs 0.163.0 still passes (`compare-0163`) |

### Checks
| Check | Result | Exit | Last run (UTC) | Secs | Runs | Candidate | Command |
|---|---|---|---|---|---|---|---|
| build | pass | 0 | 2026-10-23T20:02:00Z | 1 | 3 | current | `npm run build` |
| ex1-before-fix | FAIL | 1 | 2026-10-23T19:55:33Z | 13 | 2 | STALE 3cf0fc12b35b | `node scripts/tui-steady.mjs --joins` |
| ex2-before-fix | FAIL | 1 | 2026-10-23T19:55:53Z | 0 | 1 | STALE 2752c1d52d86 | `node scripts/compare-codex.mjs 0.163.0 0.164.0` |
| ex2 | pass | 0 | 2026-10-23T20:02:14Z | 0 | 2 | current | `node scripts/compare-codex.mjs 0.163.0 0.164.0` |
| compare-negative | pass | 0 | 2026-10-23T20:12:15Z | 0 | 3 | current | `bash -c \!\ node\ scripts/compare-codex.mjs\ 0.154.0\ 0.164.0` |
| ex1 | pass | 0 | 2026-10-23T20:02:01Z | 13 | 2 | current | `node scripts/tui-steady.mjs --joins` |
| ex3-lifecycle | pass | 0 | 2026-10-23T20:02:14Z | 24 | 3 | current | `env PATH=/Users/tanujsharma/Projects/agent-link/.build/t/bin164:/Users/tanujsharma/.superset/bin:/Users/tanujsharma/.qlty/bin:/Users/tanujsharma/.local/bin:/Users/tanujsharma/.grok/bin:/Users/tanujsharma/.local/bin:/Users/tanujsharma/.nvm/versions/node/v22.22.1/bin:/Users/tanujsharma/.pyenv/shims:/Users/tanujsharma/.local/bin:/Users/tanujsharma/.pyenv/shims:/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:/System/Cryptexes/App/usr/bin:/usr/bin:/bin:/usr/sbin:/sbin:/var/run/com.apple.security.cryptexd/codex.system/bootstrap/usr/local/bin:/var/run/com.apple.security.cryptexd/codex.system/bootstrap/usr/bin:/var/run/com.apple.security.cryptexd/codex.system/bootstrap/usr/appleinternal/bin:/pkg/env/global/bin:/Library/Apple/usr/bin:/Library/TeX/texbin:/Applications/Little\ Snitch.app/Contents/Components:/opt/homebrew/bin:/Users/tanujsharma/.qlty/bin:/Users/tanujsharma/.local/bin:/Users/tanujsharma/.grok/bin:/Users/tanujsharma/.nvm/versions/node/v22.22.1/bin:/Users/tanujsharma/.pyenv/shims:/opt/homebrew/sbin:/usr/local/sbin:/Users/tanujsharma/.cargo/bin:/Users/tanujsharma/.docker/bin:/Applications/Obsidian.app/Contents/MacOS:/Users/tanujsharma/.lmstudio/bin:/Users/tanujsharma/.docker/bin:/Users/tanujsharma/.local/bin:/Applications/Obsidian.app/Contents/MacOS:/Users/tanujsharma/.lmstudio/bin node scripts/live-codex.mjs --lifecycle` |
| ex3-resume-fork | pass | 0 | 2026-10-23T20:02:38Z | 23 | 2 | current | `env PATH=/Users/tanujsharma/Projects/agent-link/.build/t/bin164:/Users/tanujsharma/.superset/bin:/Users/tanujsharma/.qlty/bin:/Users/tanujsharma/.local/bin:/Users/tanujsharma/.grok/bin:/Users/tanujsharma/.local/bin:/Users/tanujsharma/.nvm/versions/node/v22.22.1/bin:/Users/tanujsharma/.pyenv/shims:/Users/tanujsharma/.local/bin:/Users/tanujsharma/.pyenv/shims:/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:/System/Cryptexes/App/usr/bin:/usr/bin:/bin:/usr/sbin:/sbin:/var/run/com.apple.security.cryptexd/codex.system/bootstrap/usr/local/bin:/var/run/com.apple.security.cryptexd/codex.system/bootstrap/usr/bin:/var/run/com.apple.security.cryptexd/codex.system/bootstrap/usr/appleinternal/bin:/pkg/env/global/bin:/Library/Apple/usr/bin:/Library/TeX/texbin:/Applications/Little\ Snitch.app/Contents/Components:/opt/homebrew/bin:/Users/tanujsharma/.qlty/bin:/Users/tanujsharma/.local/bin:/Users/tanujsharma/.grok/bin:/Users/tanujsharma/.nvm/versions/node/v22.22.1/bin:/Users/tanujsharma/.pyenv/shims:/opt/homebrew/sbin:/usr/local/sbin:/Users/tanujsharma/.cargo/bin:/Users/tanujsharma/.docker/bin:/Applications/Obsidian.app/Contents/MacOS:/Users/tanujsharma/.lmstudio/bin:/Users/tanujsharma/.docker/bin:/Users/tanujsharma/.local/bin:/Applications/Obsidian.app/Contents/MacOS:/Users/tanujsharma/.lmstudio/bin node scripts/live-codex.mjs --resume-fork` |
| ex4 | pass | 0 | 2026-10-23T20:03:01Z | 12 | 2 | current | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t npm test` |
| compare-0163 | pass | 0 | 2026-10-23T20:12:54Z | 1 | 2 | current | `node scripts/compare-codex.mjs 0.162.1 0.163.0` |
| whitespace | pass | 0 | 2026-10-23T20:03:13Z | 0 | 1 | current | `git diff --check HEAD~1` |
| ex5 | pass | 0 | 2026-10-23T20:12:15Z | 0 | 1 | current | `node scripts/compare-codex.mjs 0.163.0 0.164.0` |

Source: .build/checks.log since fd1fa86 — 12 check name(s) ran, 0 listed but not run, 2 stale. Current candidate: 955c81b69351.

`ex1-before-fix` and `ex2-before-fix` are intended failures on the pre-fix code (stale by design). `ex2` is the same command as `ex5`, run under the superseded example.

### Example changes since the brief
- #2 superseded by #5 (owner, 2026-10-24, "A"): 0.164 changed three relied-upon definitions additively (optional `responsesapiClientMetadataPatch` on turn start/steer; the unread `imageGeneration` item variant). The owner accepted descriptions, optional additions beside unchanged properties, and unread union variants as compatible.
- Constraint: the owner accepted Codex's own session rollouts under `~/.codex/sessions/` written by the live checks ("A"); they are left in place.

### Limitations
- The owner's config sets `approvals_reviewer = "auto_review"`, so in real sessions a peer-requested escalation is judged by Codex's auto-review subagent rather than held for the human. The lifecycle check pins `approvals_reviewer="user"` per run to test the human-approval contract; the owner's own setting is unchanged and intentional.
- Live scripts disable Codex's startup update check per run; without it a 0.163.0 TUI stops on the 0.164.0 update prompt before connecting.
- After the restart one Codex TUI rejoined by itself; four others were still running but not joined, so relaunch them if they are missing in Loadout.
- Grok 1.0.67 is also outside its tested 1.0.52 and is refused UNTESTED_VERSION; out of scope here.
- Not pushed; the commits are on local `main`.

### Review
Review: BLOCK — 2 blocking finding(s) (codex, base fd1fa86; .build/review.md): strict example #2 was loosened without owner approval, and live checks wrote Codex rollouts outside the project. Both resolved by owner decisions (A/A) recorded in this brief.
Review verify: PASS (2 of 2 finding(s) fixed; codex, fixes efc1460..2d7af13; .build/review-verify.md)
The owner's untracked `docs/suggestions/claude-subagent-codex.md` was stashed only for each review run and restored byte-identical; it is not committed.
