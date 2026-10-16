# Brief: Codex 0.163 approval and helper-thread refusals
**Started**: 2026-10-16 · **Owner's words**: "Approve Codex 0.163.x only on evidence (schema diff, launcher passthrough, live lifecycle/resume-fork checks); stop helper/title threads from overwriting a meaningful refusal candidate; ensure helper threads never unbind a joined Codex endpoint." (Relayed from Tanuj via the Loadout session: "If anything in a–c differs, stop and report to Tanuj rather than approving.")

## Goal
Tanuj's Codex 0.163.0 sessions join the network once the app-server protocol, launcher subcommands and live lifecycle/resume-fork behaviour are shown unchanged from 0.162. Ephemeral title-helper threads never replace a real refusal reason (e.g. UNTESTED_VERSION) and never drop a joined endpoint.

## Success examples
<!-- append-only: never edit or delete an example. Add new ones at the end with "(added <date>: why)".
     An owner-approved change adds a new example and appends "(superseded by #N)" to the old one. -->
1. Given a real Codex thread refused as UNTESTED_VERSION on a tunnel, when the ephemeral thread_title helper thread is then loaded on the same tunnel, then the candidate still shows UNTESTED_VERSION. Check: `node --test --test-name-pattern='helper' test/codex-proxy.test.mjs`.
2. Given a joined Codex endpoint, when a helper thread (ephemeral or threadSource thread_title) loads on the same tunnel, then the endpoint stays joined, keeps its generation and still receives deliveries. Check: same file, pattern `helper`.
3. Given the 0.162.1 and 0.163.0 binaries on disk, when their `app-server generate-json-schema` outputs are diffed, then every field and method src/codex.ts relies on is unchanged, and `codex --help` subcommands match `codexPassthrough`. Check: `scripts/compare-codex-schema.sh` (or equivalent logged command).
4. Given Codex 0.163.0, when the live lifecycle and resume/fork scripts run against real TUIs, then both pass. Check: `node scripts/live-codex.mjs --lifecycle`, `node scripts/live-codex.mjs --resume-fork`.
5. Given examples 3–4 pass, when a 0.163.0 thread binds, then it joins, `hello.tested.codex` is `0.163.x`-inclusive, and 0.164 is still refused UNTESTED_VERSION. Check: `npm test`.

## Constraints
- Approval of 0.163 only if examples 3–4 show no difference; otherwise stop and report rather than widen the gate.
- Live Codex checks are owner-requested (real TUIs in Superset). No other paid calls, no push, no persistent user-config writes. Restarting the owner's launchd daemon was requested as the final step.
- Keep INELIGIBLE_THREAD for genuinely uninitialized or id-less threads.

## Exclusions
- Loadout UI mapping (MessagePresentation.swift) — unchanged.
- Codex versions other than 0.162.x / 0.163.x.

## Open assumptions
- Helper threads are recognisable by `ephemeral: true` or `threadSource: 'thread_title'` on 0.163 as on 0.162.
- Whether 0.163 still accepts 0.162 behaviour is decided by the schema plus live checks, not by release notes.

## Working notes
- Bug: `Codex.bind` treated helper threads as refusals — `unbind(t)` then `candidatesFrom(key, [INELIGIBLE])`, replacing the single per-tunnel candidate row and removing a joined endpoint. Fixed by returning early, silently, for `ephemeral` or `threadSource: thread_title`. The fixture reproduced both failures on the old code (`helper-before-fix`, `unbind-before-fix`).
- Tap spike (`spikes/tap-codex-threads.mjs`) on a real 0.163.0 TUI: the TUI itself starts the helper on its own connection ~1.4 s after the real thread's result, so on the old code every admitted 0.163 session would drop ~1.5 s after joining. Helper fields unchanged (`ephemeral: true`, `threadSource: thread_title`). Evidence: `docs/findings-2026-10-16-codex-0163.md`.
- `scripts/compare-codex.mjs` compares relied-upon schema definitions, method lists and launcher subcommands; only additive read-state changes in 0.163.0. Negative control (0.154.0) fails as expected.
- Live scripts need `PATH=~/.local/bin:$PATH`: a non-interactive shell otherwise resolves an nvm Codex 0.159.2 for the app-server. TUI binaries were confirmed per process with lsof (all 0.163.0). ex4 is logged as `ex4-lifecycle` and `ex4-resume-fork`.
- `hello.tested.codex` is `0.163.x`, not a list: Loadout's SetupChecks matches one `X.x` prefix, so a list would make it warn on 0.163.0. 0.162.x is still admitted by the gate.
- Pre-existing flake: the owner-API subscription test timed out once under the parallel suite (its daemon runs with Codex disabled), passed on rerun; not touched.

## Finish
**Status**: works
**Run**: `launchctl kickstart -k gui/$(id -u)/local.agent-link.daemon` (then relaunch Codex TUIs; see Limitations)

### Examples
| # | Example (short) | Result | Evidence |
|---|---|---|---|
| 1 | Helper thread after an UNTESTED_VERSION refusal keeps that reason | pass | `ex1`; fails on old code (`helper-before-fix`) |
| 2 | Helper thread after a join leaves the endpoint joined, same generation, deliverable | pass | `ex2`; fails on old code (`unbind-before-fix`); real 0.163 TUI order in `tap-helper-0163` |
| 3 | 0.162.1 vs 0.163.0 relied-upon protocol and launcher surface unchanged | pass | `ex3`; negative control `compare-negative` |
| 4 | Live lifecycle and resume/fork pass on 0.163.0 | pass | `ex4-lifecycle`, `ex4-resume-fork`; every TUI process lsof-confirmed as 0.163.0 |
| 5 | 0.163.0 joins, 0.164/0.161 refused, hello reports 0.163.x | pass | `ex5` (full suite, 25/25) |

### Checks
| Check | Result | Exit | Last run (UTC) | Secs | Runs | Command |
|---|---|---|---|---|---|---|
| helper-before-fix | FAIL | 1 | 2026-10-16T12:18:59Z | 0 | 1 | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test --test-name-pattern=helper test/codex-proxy.test.mjs` |
| build | pass | 0 | 2026-10-16T12:32:25Z | 1 | 3 | `npm run build` |
| ex1 | pass | 0 | 2026-10-16T12:32:26Z | 0 | 2 | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test --test-name-pattern=helper test/codex-proxy.test.mjs` |
| unbind-before-fix | FAIL | 1 | 2026-10-16T12:19:26Z | 0 | 2 | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test --test-name-pattern=helper test/unbind-probe.test.mjs` |
| ex2 | pass | 0 | 2026-10-16T12:32:26Z | 0 | 2 | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test --test-name-pattern=helper test/codex-proxy.test.mjs` |
| tests | FAIL | 1 | 2026-10-16T12:19:33Z | 15 | 1 | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t npm test` |
| ex3 | pass | 0 | 2026-10-16T12:32:26Z | 1 | 3 | `node scripts/compare-codex.mjs 0.162.1 0.163.0` |
| compare-negative | pass | 0 | 2026-10-16T12:27:20Z | 0 | 1 | `bash -c \!\ node\ scripts/compare-codex.mjs\ 0.154.0\ 0.163.0` |
| native-proxy | pass | 0 | 2026-10-16T12:29:08Z | 1 | 1 | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test test/codex-proxy.test.mjs` |
| ex4-lifecycle | pass | 0 | 2026-10-16T12:31:35Z | 27 | 2 | `env PATH=/Users/tanujsharma/.local/bin:/Users/tanujsharma/.superset/bin:/Users/tanujsharma/.qlty/bin:/Users/tanujsharma/.local/bin:/Users/tanujsharma/.grok/bin:/Users/tanujsharma/.local/bin:/Users/tanujsharma/.nvm/versions/node/v22.22.1/bin:/Users/tanujsharma/.pyenv/shims:/Users/tanujsharma/.local/bin:/Users/tanujsharma/.pyenv/shims:/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:/System/Cryptexes/App/usr/bin:/usr/bin:/bin:/usr/sbin:/sbin:/var/run/com.apple.security.cryptexd/codex.system/bootstrap/usr/local/bin:/var/run/com.apple.security.cryptexd/codex.system/bootstrap/usr/bin:/var/run/com.apple.security.cryptexd/codex.system/bootstrap/usr/appleinternal/bin:/pkg/env/global/bin:/Library/Apple/usr/bin:/Library/TeX/texbin:/Applications/Little\ Snitch.app/Contents/Components:/opt/homebrew/bin:/Users/tanujsharma/.qlty/bin:/Users/tanujsharma/.local/bin:/Users/tanujsharma/.grok/bin:/Users/tanujsharma/.nvm/versions/node/v22.22.1/bin:/Users/tanujsharma/.pyenv/shims:/opt/homebrew/sbin:/usr/local/sbin:/Users/tanujsharma/.cargo/bin:/Users/tanujsharma/.docker/bin:/Applications/Obsidian.app/Contents/MacOS:/Users/tanujsharma/.lmstudio/bin:/Users/tanujsharma/.docker/bin:/Users/tanujsharma/.local/bin:/Applications/Obsidian.app/Contents/MacOS:/Users/tanujsharma/.lmstudio/bin node scripts/live-codex.mjs --lifecycle` |
| tap-helper-0163 | pass | 0 | 2026-10-16T12:30:41Z | 23 | 1 | `env PATH=/Users/tanujsharma/.local/bin:/Users/tanujsharma/.superset/bin:/Users/tanujsharma/.qlty/bin:/Users/tanujsharma/.local/bin:/Users/tanujsharma/.grok/bin:/Users/tanujsharma/.local/bin:/Users/tanujsharma/.nvm/versions/node/v22.22.1/bin:/Users/tanujsharma/.pyenv/shims:/Users/tanujsharma/.local/bin:/Users/tanujsharma/.pyenv/shims:/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:/System/Cryptexes/App/usr/bin:/usr/bin:/bin:/usr/sbin:/sbin:/var/run/com.apple.security.cryptexd/codex.system/bootstrap/usr/local/bin:/var/run/com.apple.security.cryptexd/codex.system/bootstrap/usr/bin:/var/run/com.apple.security.cryptexd/codex.system/bootstrap/usr/appleinternal/bin:/pkg/env/global/bin:/Library/Apple/usr/bin:/Library/TeX/texbin:/Applications/Little\ Snitch.app/Contents/Components:/opt/homebrew/bin:/Users/tanujsharma/.qlty/bin:/Users/tanujsharma/.local/bin:/Users/tanujsharma/.grok/bin:/Users/tanujsharma/.nvm/versions/node/v22.22.1/bin:/Users/tanujsharma/.pyenv/shims:/opt/homebrew/sbin:/usr/local/sbin:/Users/tanujsharma/.cargo/bin:/Users/tanujsharma/.docker/bin:/Applications/Obsidian.app/Contents/MacOS:/Users/tanujsharma/.lmstudio/bin:/Users/tanujsharma/.docker/bin:/Users/tanujsharma/.local/bin:/Applications/Obsidian.app/Contents/MacOS:/Users/tanujsharma/.lmstudio/bin node spikes/tap-codex-threads.mjs` |
| ex4-resume-fork | pass | 0 | 2026-10-16T12:31:04Z | 24 | 1 | `env PATH=/Users/tanujsharma/.local/bin:/Users/tanujsharma/.superset/bin:/Users/tanujsharma/.qlty/bin:/Users/tanujsharma/.local/bin:/Users/tanujsharma/.grok/bin:/Users/tanujsharma/.local/bin:/Users/tanujsharma/.nvm/versions/node/v22.22.1/bin:/Users/tanujsharma/.pyenv/shims:/Users/tanujsharma/.local/bin:/Users/tanujsharma/.pyenv/shims:/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:/System/Cryptexes/App/usr/bin:/usr/bin:/bin:/usr/sbin:/sbin:/var/run/com.apple.security.cryptexd/codex.system/bootstrap/usr/local/bin:/var/run/com.apple.security.cryptexd/codex.system/bootstrap/usr/bin:/var/run/com.apple.security.cryptexd/codex.system/bootstrap/usr/appleinternal/bin:/pkg/env/global/bin:/Library/Apple/usr/bin:/Library/TeX/texbin:/Applications/Little\ Snitch.app/Contents/Components:/opt/homebrew/bin:/Users/tanujsharma/.qlty/bin:/Users/tanujsharma/.local/bin:/Users/tanujsharma/.grok/bin:/Users/tanujsharma/.nvm/versions/node/v22.22.1/bin:/Users/tanujsharma/.pyenv/shims:/opt/homebrew/sbin:/usr/local/sbin:/Users/tanujsharma/.cargo/bin:/Users/tanujsharma/.docker/bin:/Applications/Obsidian.app/Contents/MacOS:/Users/tanujsharma/.lmstudio/bin:/Users/tanujsharma/.docker/bin:/Users/tanujsharma/.local/bin:/Applications/Obsidian.app/Contents/MacOS:/Users/tanujsharma/.lmstudio/bin node scripts/live-codex.mjs --resume-fork` |
| ex5 | pass | 0 | 2026-10-16T12:32:27Z | 11 | 1 | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t npm test` |
| syntax | pass | 0 | 2026-10-16T12:32:38Z | 0 | 1 | `bash -c node\ --check\ scripts/compare-codex.mjs\ \&\&\ node\ --check\ spikes/tap-codex-threads.mjs` |
| whitespace | pass | 0 | 2026-10-16T12:32:38Z | 0 | 1 | `git diff --check` |

Source: .build/checks.log since b08d1ba — 15 check name(s) ran, 0 listed but not run.

`helper-before-fix` and `unbind-before-fix` are intended failures on the pre-fix code. The `tests` FAIL is the earlier run where the owner-API subscription test timed out once (Codex disabled in that daemon); `ex5` is the same `npm test` command on the final code and passed.

### Example changes since the brief
None.

### Limitations
- The running launchd daemon (started 2026-10-15 22:25) still has the old build. It was not restarted because a live Codex TUI (pid 58965, openclaw-macos-app-v4) is attached through its proxy, and restarting cuts that connection. That TUI won't rejoin by itself; relaunch it after the restart.
- `hello.tested.codex` is now `0.163.x` (one prefix pattern, which is how Loadout's SetupChecks matches it); 0.162.x is still admitted by the gate but no longer advertised.
- Live scripts must run with `PATH=~/.local/bin:$PATH`; without it a non-interactive shell's `codex` is an nvm 0.159.2.
- Pre-existing flaky owner-API subscription timing test (one timeout under the parallel suite, passed on rerun); not changed.
- Review notes: the full suite and live checks were judged from logged runs; the daemon restart wasn't verified (it wasn't done).

### Review
Review: PASS (codex, base b08d1ba; .build/review.md). The first attempt was "not run (uncommitted changes)" because of the owner's untracked `docs/suggestions/claude-subagent-codex.md`. That file was stashed only for the review and then restored unchanged; it is not committed.
