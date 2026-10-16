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
