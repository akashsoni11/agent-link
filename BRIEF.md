# Brief: Codex auto-qualification watcher
**Started**: 2026-10-24 · **Owner's words**: "is there a way we can have some script, which monitors whenever there a newer update in codex, and then it work auntonomously to fix it, so that codex is always supproted ? kind of like a loop which say checks every few hours" — then: "Live model-turn checks also we can do, codex quota is more than enough, and superset is majority of the time opened, if any of these fail, they obviously we can let it check after some time"

## Goal
When Codex updates itself, agent-link qualifies the new version on its own, using the same evidence as the
manual 0.163/0.164 approvals (relied-upon protocol and launcher comparison, a real TUI joining through a proxy,
the live lifecycle and resume/fork checks). If everything passes, the version is admitted without a code change,
a rebuild or a daemon restart, and already-open refused sessions join. If the protocol differs, nothing is admitted
and the owner is notified once. If a live check fails (Superset closed, flake), it is retried on a later run.
A launchd job runs it when Codex's install changes and every 3 hours.

## Success examples
<!-- append-only: never edit or delete an example's text. Add new ones at the end with "(added <date>: why)".
     Superseding needs the owner's decision: append "(superseded by #N, <date>: <owner's reason>)" to the
     old one and add #N with "(replaces #M, <date>)". -->
1. Given an isolated state directory and the real installed Codex 0.164.0 (forced as the candidate, baseline 0.163.0), when the watcher runs once, then it runs the real comparison, the steady-TUI join check against the owner's daemon, and both live checks; all pass; `codex-admitted.json` lists 0.164.0 with its evidence; the status says admitted; the surface snapshot is saved; and an "admitted" notification is recorded. Check: `node scripts/watch-e2e.mjs`.
2. Given a running proxy whose state allowlist does not list 0.165.0, when a 0.165.0 thread binds, it is refused UNTESTED_VERSION; when 0.165.0 is then added to the allowlist, that same open tunnel joins without reconnecting, `hello.tested.codex` reports 0.165.0, and 0.165.1 is still refused. Check: `node --test --test-name-pattern='allowlist' test/codex-proxy.test.mjs`.
3. Given the real 0.154.0 binary forced as the candidate against baseline 0.164.0, when the watcher runs, then the comparison fails, nothing is admitted, the status says needs-owner with the differences, exactly one notification is sent, and a second run neither re-runs nor re-notifies. Check: `node scripts/watch-e2e.mjs --differs`.
4. Given a new version in Codex's install whose live check fails, when the watcher runs, then nothing is admitted and the status says retrying; the next run retries; a notification is sent only on the 3rd consecutive failure; a later passing run admits it. Unchanged installs make a run a no-op, and two runs never overlap. Check: `node --test test/codex-watch.test.mjs`.
5. Given the templates, when they are generated, then a `local.agent-link.codex-watch.plist` runs the watcher with WatchPaths on both Codex install directories, StartInterval 10800, the state directory, and a PATH that finds `superset` and the owner's `codex`; `plutil -lint` accepts it. Check: `node --test --test-name-pattern='watch' test/install.test.mjs`.
6. Given the change, when the full suite runs, then everything passes. Check: `npm test`.

## Constraints
- Admission is automatic only on the full evidence: a comparison difference never admits, and the comparison rules (owner decision 2026-10-24) are not loosened by the watcher.
- Do not restart the owner's launchd daemon or touch live TUIs attached to it. Installing the new launchd job is the owner's action (one command given at the finish).
- Checks during the build use isolated state under `.build/`. Codex's own session rollouts from live checks under `~/.codex/sessions/` are accepted (owner, 2026-10-24).
- Live model-turn checks are allowed (owner: quota is fine; Superset is usually open).

## Exclusions
- Grok auto-qualification (Codex only for now; Grok 1.0.67 remains refused).
- Starting a background Claude build when the comparison differs (notify only).
- Updating or pinning Codex itself; Loadout changes.

## Open assumptions
- What gates joining is the app-server's version (`thread.cliVersion`), so candidates are the versions behind `~/.codex/packages/app-server-daemon/current` and `~/.codex/packages/standalone/current`; the steady-TUI check runs only when the candidate is the running daemon's version.
- Auto-admission is per exact version (0.165.0, not 0.165.x); built-in 0.162.x–0.164.x stay as prefixes.
- macOS notifications via `osascript display notification` are visible enough; failures also land in `<state>/codex-watch.json` and its logs.
- A session re-admitted after an allowlist change joins with activity "unknown" until Codex's next status event.

## Working notes
- Gate: `src/admitted.ts` (built-in 0.162.x–0.164.x + exact releases in `<state>/codex-admitted.json`); `Codex` watches the file (watchFile, 2 s) and re-binds tunnels whose last real thread was refused UNTESTED_VERSION. `hello.tested.codex` = newest admitted.
- Watcher: `src/codex-watch.ts`; steps spawn the existing evidence scripts; `AGENT_LINK_QUALIFY` makes their isolated proxy/daemon admit the candidate. `compare-codex.mjs` reads saved surfaces (`AGENT_LINK_SURFACES`) when a baseline binary is gone (the daemon install keeps only two releases); exit 2 = could not read → retried, not "differs".
- Pre-existing flake fixed: owner-api subscription test assumed the resume event is the stream's last event; a released delivery attempt can follow it. It failed on the pre-change commit too (`suite-before-change`), alone and in the suite; now asserts a resume event arrives after the timeout.

## Finish
**Outcome**: ready
**Run**: `launchctl kickstart -k gui/$(id -u)/local.agent-link.daemon && d=.build/install/watch-$(date +%s) && node dist/cli.js templates $d && cp $d/local.agent-link.codex-watch.plist ~/Library/LaunchAgents/ && launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/local.agent-link.codex-watch.plist`

### Examples
| # | Example (short) | Result | Evidence |
|---|---|---|---|
| 1 | Real watcher run on installed Codex (0.164.0 forced vs 0.163.0): compare, steady join on the owner's daemon, both live checks pass → admitted, evidence + surface saved, "admitted" notification | pass | `ex1` |
| 2 | Allowlist admission joins an open refused 0.165.0 session on the same tunnel; hello reports 0.165.0; 0.165.1 still refused | pass | `ex2` |
| 3 | Real 0.154.0 vs 0.164.0: differs → needs-owner, one notification, no live checks, second run neither re-runs nor re-notifies | pass | `ex3` |
| 4 | Transient failures retry, notify on the 3rd, later pass admits; no-op when unchanged; runs never overlap; crashes are retried | pass | `ex4` (7 tests incl. 8-process lock races); `lock-race-repeat` |
| 5 | launchd template: WatchPaths on both installs, every 3 h, state dir, PATH with owner codex before Superset | pass | `ex5` |
| 6 | Full suite | pass | `ex6` (35/35) |

### Checks
| Check | Result | Exit | Last run (UTC) | Secs | Runs | Candidate | Command |
|---|---|---|---|---|---|---|---|
| build | pass | 0 | 2026-10-23T20:43:36Z | 1 | 7 | current | `npm run build` |
| ex2 | pass | 0 | 2026-10-23T20:44:18Z | 5 | 4 | current | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test --test-name-pattern=allowlist test/codex-proxy.test.mjs` |
| ex4 | pass | 0 | 2026-10-23T20:43:37Z | 5 | 4 | current | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test test/codex-watch.test.mjs` |
| ex5 | pass | 0 | 2026-10-23T20:44:23Z | 0 | 4 | current | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test --test-name-pattern=watch test/install.test.mjs` |
| ex3 | pass | 0 | 2026-10-23T20:44:23Z | 1 | 5 | current | `node scripts/watch-e2e.mjs --differs` |
| ex1 | pass | 0 | 2026-10-23T20:44:24Z | 56 | 4 | current | `node scripts/watch-e2e.mjs` |
| ex6 | pass | 0 | 2026-10-23T20:44:07Z | 11 | 6 | current | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t npm test` |
| owner-api-alone | pass | 0 | 2026-10-23T20:27:31Z | 12 | 1 | STALE 3840cd3c5905 | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test test/owner-api.test.mjs` |
| suite-before-change | FAIL | 1 | 2026-10-23T20:29:17Z | 14 | 1 | STALE 3840cd3c5905 | `bash -c cd\ .build/t/base\ \&\&\ TMPDIR=\$PWD/..\ node\ --test\ test/\*.test.mjs` |
| suite-serial | FAIL | 1 | 2026-10-23T20:29:50Z | 30 | 1 | STALE 3840cd3c5905 | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test --test-concurrency=1 test/cli.test.mjs test/codex-proxy.test.mjs test/codex-watch.test.mjs test/crash.test.mjs test/daemon-queue.test.mjs test/grok.test.mjs test/install.test.mjs test/mcp.test.mjs test/owner-api.test.mjs test/queue.test.mjs test/router.test.mjs test/stubs.test.mjs` |
| whitespace | pass | 0 | 2026-10-23T20:45:20Z | 0 | 2 | current | `git diff --check --cached 7365558` |
| typecheck | pass | 0 | 2026-10-23T20:44:05Z | 2 | 3 | current | `npx tsc --noEmit -p .` |
| lock-race-repeat | pass | 0 | 2026-10-23T20:43:51Z | 14 | 2 | current | `bash -c for\ i\ in\ 1\ 2\ 3\;\ do\ TMPDIR=\$PWD/.build/t\ node\ --test\ --test-name-pattern=\"watcher\ lock\"\ test/codex-watch.test.mjs\ 2\>\&1\ \\|\ grep\ -E\ \"\^#\ fail\ 0\"\ \>/dev/null\ \\|\\|\ exit\ 1\;\ done\;\ echo\ 3x3\ rounds` |

Source: .build/checks.log since 7365558 — 13 check name(s) ran, 0 listed but not run, 3 stale. Current candidate: fc6d43afe952.

`suite-before-change` and `suite-serial` are the pre-existing owner-API subscription flake, reproduced on the pre-change commit; the test's race was fixed (see Working notes) and `ex6` passes on the final code.

### Example changes since the brief
None.

### Limitations
- Two steps are yours (the Run line): restart the daemon so it reads the allowlist (open Codex windows are cut and need relaunching; this time none should be refused), and install the watcher job. Neither was done by the build.
- Live checks open Superset panes and run model turns on each new release; with Superset closed they fail and are retried every 3 hours (notification on the 3rd failure).
- A protocol difference stops at a "needs your review" notification; after deciding, run `node dist/codex-watch.js --reset <version>` (or ask for a build like 0.164's).
- Admission is per exact release; a Codex patch release is qualified on its own (a few minutes after it lands).
- Two runs starting at the exact same instant may both back off; the next trigger runs.
- Grok is not covered (1.0.67 still refused).
- Not pushed; commits are on local `main`.

### Review
Review: BLOCK — 1 blocking finding(s) (codex, base 7365558; .build/review.md): watcher runs could overlap (lock written in two steps). Non-blocking note fixed too: a crashing comparison was treated as a protocol difference.
Review verify: BLOCK — 1 unresolved (1 not fixed, 0 new from the fixes; codex, fixes 3a27fcd..b3635d5; .build/review-verify.md): a three-process interleaving around stale-lock takeover still allowed two holders.
Review verify: PASS (1 of 1 finding(s) fixed; codex, fixes 3a27fcd..b835252; .build/review-verify.md): lock redesigned as per-run claims (a run proceeds only if no other live claim exists; only dead claims are removed).
The owner's untracked `docs/suggestions/claude-subagent-codex.md` was held aside only during each review and restored byte-identical; not committed.
