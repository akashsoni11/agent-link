# Brief: Fix the Codex live checks
**Build**: b-20261203-fix-codex-live-checks-7aa0
**Format**: 1
**Started**: 2026-12-03 · **Owner's words**: "okay, can you do the "Fix the live checks"" — referring to: "Fix the live checks so they work with Codex's new behavior: sessions that open their conversation only on the first message, and agents that read their own inbox while waiting on you. Until that's done, the watcher can't approve the next Codex release by itself." Earlier option B wording the owner saw: "give each session a first message, and don't count an agent reading its own inbox as agent-link pushing into a busy session".
**Intent revision**: 3

## Goal
The Codex live checks (`scripts/tui-steady.mjs --joins`, `scripts/live-codex.mjs --lifecycle` and `--resume-fork`) pass again on today's Codex, so the watcher can approve the next Codex release by itself. Sessions get a first message so their thread opens, and an agent reading its own inbox while busy is not counted as agent-link pushing into a busy session; agent-link pushing into a busy session still fails the check.

## Success examples
<!-- append-only: never edit or delete an example's text. Add new ones at the end with "(added <date>: why)".
     Superseding needs the owner's decision: append "(superseded by #N, <date>: <owner's reason>)" to the
     old one and add #N with "(replaces #M, <date>)". -->
1. Given Codex 0.173.0, when `node scripts/live-codex.mjs --resume-fork` runs with 0.173.0 first on PATH, then it passes: the first TUI joins, the correlated answer is delivered, the closed TUI leaves, `codex resume <thread>` (given a first message) re-binds the same endpoint at a higher generation, and `codex fork <thread>` (given a first message) joins as a new thread. Check: `ex1` (fails before the change: `ex1-before-fix`).
2. Given Codex 0.173.0, when `node scripts/live-codex.mjs --lifecycle` runs, then it passes: native approval waits on the human; while the recipient is busy agent-link makes no delivery attempt into its thread (no attempt with a native turn); the queued request is either still queued and fails when the TUI closes, or was read by the recipient itself through `inbox`; and closing the TUI revokes its binding without an automatic answer. Check: `ex2` (fails before the change: `ex2-before-fix`).
3. Given the owner's running 0.173.0 Codex daemon, when `node scripts/tui-steady.mjs --joins` runs, then the TUI (given a short first message, read-only sandbox, no approvals) joins through a fresh proxy, stays on one tunnel with no reconnect screens, and the test thread it created is archived on the daemon afterward, so it does not stay in the owner's Codex history. Check: `ex3` (fails before the change: `ex3-before-fix`).
4. Given the busy-session judgment, when it sees a delivery attempt with a native turn into the busy recipient, then the check fails; when it sees no attempt, or only the recipient's own `inbox` read, it passes. Check: `node --test test/live-judge.test.mjs`.
5. Given an isolated watcher state, when the real watcher runs with 0.173.0 forced as the candidate (baseline 0.173.0, so the comparison is unchanged), then compare, steady, lifecycle and resume-fork all pass and 0.173.0 is admitted with evidence and an "admitted" notification. Check: `node scripts/watch-e2e.mjs --candidate 0.173.0 --baseline 0.173.0`.
6. Given the change, when the full suite runs, then it passes, and the same live scripts also pass on the admitted 0.167.2. Check: `npm run build && npm test`, and `ex6` running lifecycle and resume/fork on 0.167.2.
7. Given an untrusted new or changed hook in the owner's `~/.codex/hooks.json` (today: `PermissionRequest`, added 2026-12-01), when the live checks run, then they get past Codex's "Hooks need review" dialog (isolated app-servers run with hooks off; the steady check answers the dialog with Esc), and the owner's hook trust (`[hooks.state]` in `~/.codex/config.toml`) is unchanged afterwards. Check: `ex7` (the steady check records `hooksDialog: true`, and a hash of `[hooks.state]` is equal before and after). (added 2026-12-03: found while building — the dialog, not lazy thread start, is what stops idle and resumed TUIs; implied by the goal that the checks pass on today's machine)

## Constraints
- `scripts/compare-codex.mjs` and its rules stay unchanged.
- The watcher's steps and admission rules (`src/codex-watch.ts`) stay as they are; only the live scripts change.
- Do not touch the owner's running agent-link daemon. The steady check may run one short read-only turn on the owner's Codex daemon (as the watcher's live checks already run real turns) and must archive the thread it created.

- Authorized: push the finished build to origin ("yes push it", 2026-12-03).
## Exclusions
- Grok version approval.
- Changing how agent-link delivers to busy sessions (only the checks change).

## Open assumptions
- Archiving (not deleting) the steady check's test thread is enough to keep it out of the owner's Codex history; it can still be found under archived threads.
- A first message is sent by passing a prompt on the TUI command line (`codex [resume|fork] … "<prompt>"`).

## Decisions
<!-- append-only: one line per change to Goal, Success examples, Constraints or Exclusions:
     "D<n> (<date>, rev <N>): <owner | builder> — <what changed and why>" -->
- D1 (2026-12-03, rev 2): builder — added example 7 (get past the untrusted-hook dialog without changing the owner's hook trust), implied by the goal; found that the dialog, not lazy thread start, blocks idle/resumed TUIs.
- D2 (2026-12-03, rev 3): owner — "yes push it", answering the paused question whose recommended option was "accept example 7": example 7 accepted (resolves review F1); pushing to origin authorized.

## Working notes
### PAUSED 2026-12-03: owner decision on example 7 (review F1)
`Review verify: BLOCK — 1 unresolved … ids: F1`; F2 verified fixed. All examples 1–7 pass and are current.
Decision needed: does the owner accept example 7 (the live checks get past Codex's "Hooks need review" dialog without changing the owner's hook trust)?
Options: (A, recommended) accept #7 → record D2 (owner), commit, rerun `build-review --verify`, Finish; (B) withdraw #7 → supersede it on the owner's word (the hooks handling stays in the scripts, since #1–#3 need it), then verify and Finish.
Next step: apply the owner's answer as D2. → Applied 2026-12-03: D2 (owner accepted #7, authorized push). Full review next (intent changed).
- Review 1 dispositions:
  - F1 (example 7 added by the builder): kept, not superseded or weakened. The lane allows appending an example the goal implies, with date and reason, recorded under Decisions (D1). #7 only adds a requirement (the checks must get past the hooks dialog without changing the owner's hook trust), which the goal ("the live checks pass again on today's Codex") already demands on this machine. If the reviewer still requires the owner's word, ask the owner to accept #7.
  - F2 (refused test thread never archived): fixed. `tui-steady.mjs` now collects every thread id it sees (joined or refused) during the run, and archives those, instead of reading refusals after the disconnect cleared them.
- Pre-existing, never stage: `docs/suggestions/claude-subagent-codex.md` (untracked). For checks and review, hide it via `.git/info/exclude` (on its own line; backup at `.build/t/exclude.orig`), restore after Finish.
- Evidence of the failures: `.build/builds/b-20261203-codex-0169-0173-approval-6758/` (ex8 log), `docs/findings-2026-12-03-codex-0169-0173.md`.
- FINDING 2026-12-03: idle TUIs do open their thread at once (tap: Esc on the dialog → `thread/start` within 40 ms). What stopped them, and the resumed TUI, is "Hooks need review": `PermissionRequest:0:0` in `~/.codex/hooks.json` (modified Dec 1) has no `trusted_hash` in `[hooks.state]`. `-c features.hooks=false` works for an isolated app-server, but not over `--remote` to the owner's daemon (hooks come from the server). The findings doc of the previous build says "lazy thread start": correct it in this build.
- Plan: before-fix runs → resume/fork prompts → lifecycle busy judgment (pure function in `scripts/live-judge.mjs` + test) → steady --joins prompt + archive → watch-e2e args → 0.167.2 control → docs (findings) → review.
