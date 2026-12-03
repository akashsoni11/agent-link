# Brief: Codex 0.169 and 0.173 hand approval
**Build**: b-20261203-codex-0169-0173-approval-6758
**Format**: 1
**Started**: 2026-12-03 · **Owner's words**: "yes option 1" — option 1 as offered: "Approve these versions by hand once … run the real checks myself on 0.169.0 and 0.173.0: a real Codex window connected through agent-link to your 0.169 daemon, which has to join and stay connected; the lifecycle check; the resume/fork check. If all of them pass, I'd add 0.169 and 0.173 to the hand-approved list in `src/admitted.ts` and write the evidence up in a findings doc. After that, the watcher compares new versions against 0.173.0." Asked first: "is there no other way, other than loosening the comparison script ?"
**Intent revision**: 3

## Goal
The owner's Codex sessions join agent-link again: Codex 0.169.x (the managed app-server daemon) and 0.173.x (the standalone CLI) are admitted by hand on live evidence, with `scripts/compare-codex.mjs` unchanged, and the watcher's next comparison uses 0.173.0 as its baseline.

## Success examples
<!-- append-only: never edit or delete an example's text. Add new ones at the end with "(added <date>: why)".
     Superseding needs the owner's decision: append "(superseded by #N, <date>: <owner's reason>)" to the
     old one and add #N with "(replaces #M, <date>)". -->
1. Given the owner's running 0.169.0 app-server daemon and the 0.173.0 standalone TUI, when a real Codex TUI connects through a freshly built agent-link proxy with no qualifying override, then its thread joins (no UNTESTED_VERSION candidate) and the TUI stays on one tunnel for 12 s without reconnect screens. Check: `node scripts/tui-steady.mjs --joins` (fails on the old gate: `ex1-before-fix`). (superseded by #8, 2026-12-03: owner chose option A — idle TUIs no longer open a thread on any version; admit 0.173 on same-behavior-as-0.167.2 evidence)
2. Given an isolated app-server running the 0.169.0 binary, when the live lifecycle and resume/fork scripts run against real TUIs with no qualifying override, then both pass. Check: `node scripts/live-codex.mjs --lifecycle` and `--resume-fork` with 0.169.0 first on PATH. (superseded by #9, 2026-12-03: owner chose option A — approve 0.173 only; 0.169 no longer runs, the daemon is 0.173.0)
3. Given an isolated app-server running the 0.173.0 binary, when the live lifecycle and resume/fork scripts run against real TUIs with no qualifying override, then both pass. Check: same scripts with 0.173.0 first on PATH. (superseded by #8, 2026-12-03: owner chose option A — the live checks fail identically on admitted 0.167.2; they get fixed in a separate build)
4. Given the 0.167.2, 0.169.0 and 0.173.0 surfaces, when `scripts/compare-codex.mjs` compares 0.167.2→0.169.0 and 0.169.0→0.173.0, then the only FAIL lines are the known ones (agentMessage variant changed: optional `moderation` added; server request `currentTime/read` removed; definition `WebSearchProvider` removed), and agent-link's sources reference none of `moderation`, `currentTime/read` or `WebSearchProvider`. Check: a script asserting the exact FAIL set plus `git grep`.
5. Given the change, when the full suite runs, then 0.162.x–0.164.x, 0.169.x and 0.173.x threads join; 0.165.0 (without the admitted file), 0.168.0, 0.170.0–0.172.0 and 0.174.0 are refused UNTESTED_VERSION; the refusal text does not present 0.165–0.172 as admitted by the built-in list; and `hello.tested.codex` is `0.173.x`. Check: `npm run build && npm test`. (superseded by #9, 2026-12-03: owner chose option A — 0.169.x is not admitted)
6. Given the change, when the watcher runs against the owner's installs, then it reports nothing to qualify, and the 0.169.0 and 0.173.0 surfaces are saved where it looks for baselines, so a later release compares against 0.173.0. Check: `node dist/codex-watch.js` against a copy of the state dir, plus `baselineFor` on the saved set. (verify: inspect)
7. Given the approval, when the owner reads `docs/findings-2026-12-03-codex-0169-0173.md`, then it lists what changed, why each difference is unused by agent-link, the live evidence, and that the comparison rule is unchanged. (verify: inspect)

8. Given the owner's 0.173.0 daemon and the 0.173.0 and admitted 0.167.2 binaries, when the steady TUI check (no --joins) and the live lifecycle and resume/fork scripts run on 0.173.0 with no qualifying override and on 0.167.2 (admitted as the watcher admits it), then the steady check passes, every live step 0.167.2 passes also passes on 0.173.0 (first TUI joins after its first message, request delivered, native approval waits, correlated answer delivered, closed TUI leaves), and both versions stop at the same step for the same cause (lifecycle: the busy agent reads the queued request through `inbox`; resume/fork: an idle `codex resume` never re-binds). Check: `ex8`. (replaces #1, #3, 2026-12-03)
9. Given the change, when the full suite runs, then 0.162.x–0.164.x and 0.173.x threads join; 0.165.0 (without the admitted file), 0.168.0, 0.169.0, 0.170.0–0.172.0 and 0.174.0 are refused UNTESTED_VERSION with a reason that lists `0.162.x–0.164.x, 0.173.x` (not a 0.162–0.173 range); and `hello.tested.codex` is `0.173.x`. Check: `npm run build && npm test`. (replaces #2, #5, 2026-12-03)

## Constraints
- `scripts/compare-codex.mjs` and its rules stay unchanged ("other than loosening the comparison script").
- If any live check fails, stop and report rather than admit. (Amended by D1/D2, 2026-12-03: the owner, told that the live checks fail identically on the admitted 0.167.2, chose "option A": admit 0.173.x when it matches 0.167.2 in every live step, per #8.)
- Do not touch the owner's running agentlinkd daemon or Codex daemon; live checks use isolated proxies/app-servers (tui-steady attaches read-only to the owner's Codex app-server, as before).
- Authorized: save the 0.169.0 and 0.173.0 surfaces into `~/.local/state/agent-link/codex-surface` ("yes option 1"; option 1 stated the watcher then compares against 0.173.0, which needs that baseline saved).

## Exclusions
- 0.169.x (owner chose option A, 2026-12-03: approve 0.173 only).
- Fixing the live checks for lazy thread start and agent-pulled inbox reads (separate build, per option A).
- 0.168.x, 0.170.x–0.172.x and later releases.
- Grok versions.
- Restarting the owner's agentlinkd so the running daemon picks up the new list.

## Open assumptions
- Admission is by minor prefix (`0.173.x`), as every earlier hand approval was.
- The running agentlinkd reads `BUILTIN_CODEX` from `dist/` at start, so the owner's live sessions join only after a daemon restart.

## Decisions
<!-- append-only: one line per change to Goal, Success examples, Constraints or Exclusions:
     "D<n> (<date>, rev <N>): <owner | builder> — <what changed and why>" -->
- D1 (2026-12-03, rev 2): owner — "option A" (offered: "approve 0.173 now, on the evidence that it behaves exactly like 0.167.2 … Then fix the live checks in a separate build"): admit 0.173.x on same-live-behavior evidence against the admitted 0.167.2, because every failing live step fails identically on 0.167.2; 0.169.x not admitted (no longer runs); fixing the live checks is a separate build. Supersedes #1 and #3 with #8, #2 and #5 with #9; adds the 0.169.x and live-check-fix Exclusions.
- D2 (2026-12-03, rev 3): builder — records in Constraints the amendment D1 made to "stop and report rather than admit" (missed when D1 was written; review F1).

## Working notes
- Pre-existing, never stage: `docs/suggestions/claude-subagent-codex.md` (untracked). build-review refuses with it present: temporarily list it in `.git/info/exclude` on its own line, restore afterward.
- Evidence of the watcher's refusal: `~/.local/state/agent-link/codex-watch/runs/0.169.0-2026-11-13T09-34-01-205Z`, `…/0.173.0-2026-12-03T04-32-11-673Z`.
- 0.168.0's steady check failed 7 times on 13 Nov with "TUI exited before 12 s" (prompt shown, exit 0); watch for it on 0.169.
- `admittedRange` prints `BUILTIN[0]–BUILTIN.at(-1)`; with 0.169/0.173 added it would read "0.162.x–0.173.x". Group consecutive minors instead.
- Plan: build dist → ex1-before-fix → ex2/ex3 live (with QUALIFY-free runs after the code change) → code + tests → ex1 → ex4–7 → save surfaces → review.

### PAUSED 2026-12-03: owner decision needed (live checks fail, also on admitted 0.167.2)
Facts (no code changed yet):
- The owner's Codex daemon auto-updated to 0.173.0 at 10:04 (`app-server-daemon/current` → 0.173.0). 0.169.0 no longer runs anywhere; example 1's "running 0.169.0 daemon" no longer holds.
- Idle TUIs no longer open a thread: a tap (scratch, transparent proxy to the daemon) shows 0.173.0, 0.169.0 and 0.167.2 TUIs sending only initialize/config/model/account/hooks calls for 15–25 s, no `thread/start`. On 11 Nov the idle 0.167.2 TUI joined (`codex-watch/runs/0.167.2-*/steady.log`). So `tui-steady --joins` (ex1) cannot pass for any version now: `ex1-before-fix` shows joined [] and refused [].
- `explore-lifecycle-0173` (QUALIFY 0.173.0): first TUI joins, request delivered, native approval waits; FAILS at "busy holds": the second request is read by the busy agent itself via the MCP `inbox` tool (attempt outcome `inbox`) ~4 s after it arrives, while its shell call waits on approval. agent-link did not submit into the busy thread.
- `control-lifecycle-01672` (admitted 0.167.2): FAILS identically (outcome `inbox`).
- `explore-resume-fork-0173`: join, request, correlated answer, disconnect all pass; FAILS at `codex resume <thread>` with no prompt never re-binding (live-codex.mjs:83).
- `control-resume-fork-01672`: FAILS identically.
- So 0.173.0 behaves exactly like the admitted 0.167.2 on every live step; the failing steps fail for all versions (idle/resumed TUIs open threads lazily now; agents pull inbox mid-turn).
Options: (A, recommended) admit 0.173.x on "same live behavior as admitted 0.167.2" evidence, then fix the live checks in a separate build; (B) fix the live checks first (start threads with a first prompt; treat an agent's own inbox read as not a busy submission), rerun on 0.173, then admit; (C) admit nothing.
Next step: apply the owner's answer as an amendment (Decisions line; supersede ex1–3 if the owner says so) and continue.
