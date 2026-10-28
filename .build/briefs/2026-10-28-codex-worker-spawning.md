# Brief: Claude-driven Codex worker spawning
**Started**: 2026-10-28 · **Owner's words**: "We want to add a new feature to agent-link, an agent with message you about it" — the message (from `exploration-related-14`, on Tanuj's behalf): "Feature requests for agent-link: a Claude-driven `agent-link spawn codex` plus fixes … P0: spawn (tmux + launcher recipe with `check_for_update_on_startup=false`, pid-descendant bind, standing instructions + owner scope kickoff, wait for READY, JSON, named failures with cleanup); owner-dir-only hashed scope files; pinned display name; a real `kill`; confirm no silent expiry. P1: `workers --json`, pushed worker events, one-place owner escalation, truthful send receipts, a pre-trusted worktree slot pool." Full spec: `/Users/tanujsharma/Projects/exploration-related/explore/014-tui-subagent-spawning/agent-link-requests.md`.

## Goal
From its own shell, a Claude session runs `agent-link spawn codex --name w1 --cwd <dir> [--scope <owner scope>] --json`. That opens a visible Codex TUI in tmux and joins it to agent-link under the pinned name `w1`, or it fails with a named state and leaves nothing running. The session then directs `w1` with SendMessage only, sees its state with `agent-link workers --json`, gets short pushed events (waiting on human, exited, finished without answering, suspected hang), and stops it with `agent-link kill w1`, which also stops the commands it was running in the shared app-server.

## Success examples
<!-- append-only: never edit or delete an example's text. Add new ones at the end with "(added <date>: why)".
     Superseding needs the owner's decision: append "(superseded by #N, <date>: <owner's reason>)" to the
     old one and add #N with "(replaces #M, <date>)". -->
1. Given an isolated daemon, a fake app-server, a fake `codex` on PATH and an isolated tmux server, when `spawn codex --name w1 --cwd <dir> --scope demo --request-id r1 --json` runs, then it prints one JSON object `state:"ready"` with name, endpoint_id, thread_id, a pid that is the pane process or its descendant, tmux_session `al-w1`, pane_id, cwd, scope `{path, sha256}` matching the owner file, and kickoff_turn_id. Codex was launched with `--remote unix://<proxy>`, `-C <dir>`, `-c check_for_update_on_startup=false`, no `notify` override, and a kickoff holding the standing worker instructions and the scope file's text. The endpoint is named `w1`. Running the same command again returns the same worker and starts no second tmux session. Check: `node --test --test-name-pattern='spawn ready' test/spawn.test.mjs`.
2. Given the same setup, when the scope is inline text, a path, `../x`, a symlink or a group-writable file, then spawn refuses before launching anything. When the TUI shows the trust prompt, shows the update menu, is refused as `UNTESTED_VERSION`, never joins, or never answers READY, then spawn exits non-zero with `state` = `trust_prompt` (with the exact path) / `update_menu` / `version_refused` / `join_timeout` / `ready_timeout` plus a pane tail, and afterwards no tmux session or TUI process from that spawn is left. A name already in use is refused as `name_taken`. Check: `node --test --test-name-pattern='spawn fail|scope' test/spawn.test.mjs`.
3. Given a spawned `w1` whose thread Codex has since titled "Reply with READY", when the TUI reconnects with a new generation (a daemon restart or rejoin), then the endpoint keeps the name `w1`, the same ep id resolves, and the Claude stub registry entry shows `w1`. A non-spawned Codex endpoint keeps its first name across a rejoin. Check: `node --test --test-name-pattern='pinned name' test/codex-proxy.test.mjs test/stubs.test.mjs`.
4. Given a spawned `w1` busy in a turn with a running command process carrying `CODEX_THREAD_ID=<thread>`, and a queued message for `w1` from another endpoint, when `kill w1 --json` runs, then the app-server receives `turn/interrupt {threadId, turnId}` and `thread/backgroundTerminals/terminate` for each listed terminal. Afterwards the command process, the TUI pid and the tmux session are gone, the endpoint has left, and the queued message is failed with a "worker killed" notice to its sender. The JSON reports each of these as confirmed. Check: `node --test --test-name-pattern='kill' test/spawn.test.mjs`.
5. Given a spawned `w1` whose spawner is a joined Claude endpoint (an ancestor pid of the spawn CLI), when `w1` gets an approval request, completes a turn without messaging the spawner, stays busy past its hang threshold, or exits outside agent-link, then the spawner receives one one-line `worker_waiting_on_human` / `worker_turn_completed_without_answer` / `worker_suspect_hang` / `worker_exited` notification each (rate-limited), and `workers --json` and `escalations --json` print clean JSON showing activity, busy_since, pending_messages and waiting_on_human. A message queued to a busy `w1` past its TTL stays queued; any expiry produces a sender notice. Check: `node --test --test-name-pattern='worker events|busy wait' test/spawn.test.mjs test/router.test.mjs`.
6. Given the real installed Codex, an isolated app-server, daemon and tmux server, when `spawn codex --name live1` runs, then it returns `ready` with a READY kickoff turn. A request sent over agent-link is answered. `kill live1` during a long shell loop that writes a tick file stops the loop (the file stops growing) and leaves no TUI or pane. Check: `node scripts/live-spawn.mjs`.

## Constraints
- Do not restart the owner's launchd daemon, use the owner's default tmux server, or touch live TUIs. Checks use isolated state under `.build/`, `tmux -L <test socket>`, and (live) an isolated `codex app-server --listen`. The live check may write Codex rollouts under `~/.codex/sessions/`.
- No keystroke injection (no `tmux send-keys`), no answering trust or approval prompts, and the version gate stays. Never edit `~/.codex/config.toml`, rc files or LaunchAgents, and never pass `-c notify=…`.
- Scope text comes only from the daemon's owner scope directory (`~/.config/agent-link/scopes/<name>.md`, or `scopes` in `<state>/config.json`), resolved and hashed by the daemon. The CLI accepts a bare name only.
- Owner API changes are additive (api 1).

## Exclusions
- P1-4 send receipts on the Claude → stub leg: SendMessage's result is produced by Claude Code, not agent-link. `trace <id>` stays the receipt.
- P1-5 worktree slot pool and `scope approve`. `--worktree <path>` uses or creates a plain `git worktree`; a fresh path fails as `trust_prompt`.
- P2 `respawn`. Non-Codex workers.

## Open assumptions
- Spawn resolves `codex` on PATH like the launcher's `command codex` (inside Superset that is Superset's wrapper, which adds its hook flags), and reports the binary in `codex_bin`. `--codex-bin` overrides it.
- The spawner is the joined Claude/Pi endpoint whose pid is an ancestor of the spawn CLI; `--orchestrator <name>` overrides. With neither, workers get no pushed events.
- READY means a completed turn on the bound thread whose final answer contains `READY <name>`. The first `idle` is not ready.
- Hang threshold defaults to 20 minutes (`--hang-minutes`); max 8 live workers (`workers.max` in config). Events: at most one per worker per kind per state change, plus a global cap of 6 a minute, after which they collapse into one "run `agent-link workers`" line.
- Owner escalation is a macOS notification (`osascript`) carrying `tmux attach -t al-<name>`, on by default (`workers.notify_owner: false` turns it off), plus `agent-link escalations`.
- If the TUI tunnel is already gone at kill time, kill opens its own app-server connection for interrupt and terminals, and kills processes that carry `CODEX_THREAD_ID=<thread>`.

## Working notes
- Daemon: a `workers` table (name, request_id unique, state, endpoint/thread/pid/pid_start, tmux, pane, cwd, worktree, branch, scope path+sha, orchestrator, hang_minutes, kickoff_turn). Owner methods: `scope`, `worker.reserve|bind|update|stop|killed`, `workers`, `escalations`. Codex keeps per-thread turn tracking (active, busy_since, last event, last completed turn and answer, pending server requests).
- CLI (`src/spawn.ts`): tmux and process work happen client-side (the launchd env lacks the user's tmux and PATH); the daemon handles the app-server side and the records. Launch goes through a generated `launch.sh` plus a `kickoff.md` file under `<state>/workers/<name>/`, which keeps the tmux command short.
- Stubs re-register when an endpoint's name changes.

## Finish
**Outcome**: ready
**Run**: `npm run build && launchctl kickstart -k gui/$(id -u)/local.agent-link.daemon && node dist/cli.js spawn codex --name try1 --cwd "$PWD" --json` (then `node dist/cli.js kill try1 --json`). The daemon restart loads the new owner methods. It disconnects attached TUIs once (they reconnect by themselves), so it is not run for you.

### Examples
| # | Example (short) | Result | Evidence |
|---|---|---|---|
| 1 | `spawn codex` → tmux `al-w1`, bound by pane-pid ancestry, pinned name, launcher recipe + update check off + no notify, kickoff with standing instructions and owner scope (sha256), orchestrator by ancestry, idempotent `--request-id` | pass | `ex1` |
| 2 | Scope refused unless a bare name of a safe owner file; trust_prompt (exact path, spaces kept), update_menu, version_refused, join/ready timeouts, launch_failed, name_taken, max_workers; nothing left running | pass | `ex2` |
| 3 | Pinned name survives a rejoin and a retitled thread; first name kept for other Codex endpoints; Claude stub follows the rename | pass | `ex3` (old code fails: `ex3-before-fix`) |
| 4 | `kill`: turn/interrupt + background terminals terminated, thread-marked command, TUI and pane stopped, endpoint left, queued mail failed with "worker killed" notice; a reused name targets the live worker | pass | `ex4` |
| 5 | Pushed one-line events (waiting_on_human, turn without answer for each quiet turn, suspect_hang, exited); clean `workers`/`escalations` JSON; busy-wait keeps queued mail | pass | `ex5` |
| 6 | Real Codex 0.164.0: READY, request answered PONG, kill stopped a running shell loop (ticks 3 → 3), fresh repo → trust_prompt with its path | pass | `ex6` |

### Checks
| Check | Result | Exit | Last run (UTC) | Secs | Runs | Candidate | Command |
|---|---|---|---|---|---|---|---|
| spawn-dev | pass | 0 | 2026-10-28T09:36:54Z | 23 | 3 | STALE 23233aad9914 | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test test/spawn.test.mjs` |
| tests | pass | 0 | 2026-10-28T09:50:25Z | 33 | 3 | current | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t npm test` |
| ex3 | pass | 0 | 2026-10-28T09:50:13Z | 1 | 2 | current | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test --test-name-pattern=pinned\ name test/codex-proxy.test.mjs test/stubs.test.mjs` |
| ex3-before-fix | FAIL | 1 | 2026-10-28T09:38:43Z | 1 | 2 | STALE 3001878be148 | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test --test-name-pattern=pinned\ name test/stubs.test.mjs` |
| ex1 | pass | 0 | 2026-10-28T09:49:53Z | 2 | 2 | current | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test --test-name-pattern=spawn\ ready test/spawn.test.mjs` |
| ex2 | pass | 0 | 2026-10-28T09:49:55Z | 17 | 2 | current | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test --test-name-pattern=spawn\ fail\\|scope test/spawn.test.mjs` |
| ex4 | pass | 0 | 2026-10-28T09:50:13Z | 5 | 2 | current | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test --test-name-pattern=kill test/spawn.test.mjs` |
| ex5 | pass | 0 | 2026-10-28T09:50:18Z | 7 | 2 | current | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test --test-name-pattern=worker\ events\\|busy\ wait test/spawn.test.mjs test/router.test.mjs` |
| ex6 | pass | 0 | 2026-10-28T09:51:07Z | 37 | 2 | current | `node scripts/live-spawn.mjs` |
| compare | pass | 0 | 2026-10-28T09:50:58Z | 1 | 2 | current | `bash -c node\ scripts/compare-codex.mjs\ 0.164.0\ 0.165.0\ \&\&\ node\ scripts/compare-codex.mjs\ 0.162.1\ 0.165.0` |
| build | pass | 0 | 2026-10-28T09:49:49Z | 2 | 2 | current | `npm run build` |
| typecheck | pass | 0 | 2026-10-28T09:49:51Z | 2 | 2 | current | `npx tsc --noEmit -p .` |
| review-fixes | pass | 0 | 2026-10-28T09:48:33Z | 32 | 1 | current | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test test/spawn.test.mjs` |
| review-fixes-before | FAIL | 1 | 2026-10-28T09:49:20Z | 15 | 1 | STALE 05cfab4aeec8 | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test --test-name-pattern=reused\ name\\|worker\ events test/zz-before.test.mjs` |

Source: .build/checks.log since ae4425b — 14 check name(s) ran, 0 listed but not run, 3 stale. Current candidate: 506241134037.

The `*-before*` FAIL rows are deliberate runs on pre-fix code (they must fail). `spawn-dev` was an early development run. The report was generated with the owner's untracked `docs/suggestions/claude-subagent-codex.md` excluded, as it was during the runs; the code candidate is identical.

### Example changes since the brief
none

### Limitations
- **Abandoned spawns hold their name.** If the spawn CLI itself is killed mid-spawn (e.g. a shell timeout), its record stays `starting` and counts toward the 8-worker cap until `kill <name>` cleans it up.
- **Kill's process catch is layered, not total.** Real Codex 0.164 lists the loop as a background terminal but with `osPid: null`; `turn/interrupt` + `terminate` stopped it in the live run. The `CODEX_THREAD_ID` scan only sees non-platform binaries (macOS hides `/bin/sh`'s environment).
- **Kill after the TUI already died** uses a direct app-server connection for interrupt and terminals. That path is tested offline only, not against real Codex.
- Event dedupe and turn tracking are in memory: after a daemon restart, a still-open approval can fire `worker_waiting_on_human` again, and a worker that was mid-spawn won't be marked ready.
- `waiting_on_human` posts a macOS notification by default (`"workers": {"notify_owner": false}` in `config.json` turns it off). `worker_ready` is not pushed, because spawn returns it.
- Scope protection against Claude writing scope files itself still needs your Claude Code `permissions.deny` rule for `~/.config/agent-link/scopes/`.
- Not built (excluded): the worktree slot pool and `scope approve`, receipts on the Claude → stub leg, `respawn`. A fresh `--worktree` path fails as `trust_prompt` until you trust it.
- Two `codex app-server --listen …/.build/live/steer-*` processes (pids 8970, 21997) left by the previous build's live check are still running; I was not permitted to stop them. To stop them: `kill 8970 21997`. This build's live check runs its app-server in its own process group and left nothing behind.

### Review
- `Review: BLOCK — 3 blocking finding(s) (codex, base ae4425b; .build/review.md)`:
  - `kill` picked the oldest record after a name was reused;
  - a turn finishing within another's grace period lost its event;
  - trust paths containing spaces were truncated.

  All three were fixed in 8e05926. Named lookups now pick the live or latest record, every completion is kept, and the trust path parser reads whole lines. Each fix has a regression test that fails on the old code (`review-fixes-before`).
- `Review verify: PASS (3 of 3 finding(s) fixed; codex, fixes e1e9aac..8e05926; .build/review-verify.md)`
