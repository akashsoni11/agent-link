# Brief: Four-harness local messaging
**Started**: 2026-10-15 · **Owner's words**: "/Users/tanujsharma/Projects/agent-link/docs/design-overview.md"

## Goal
Build the revision-4 design in `docs/design-overview.md`: Claude Code, Pi, Codex and Grok sessions can message one another while remaining visible, unwrapped TUIs. Deliver a local TypeScript/Node daemon, SQLite mailbox, Claude-peer stubs, Codex/Grok adapters, official-SDK MCP server, CLI and user-installable launch/config templates.

## Success examples
<!-- append-only: never edit or delete an example. Add new ones at the end with "(added <date>: why)".
     An owner-approved change adds a new example and appends "(superseded by #N)" to the old one. -->
1. Given visible sessions of all four harnesses, when each sends a uniquely tagged message to each other harness, then each tag reaches the intended conversation and a request's answer returns to its sender. Check: `npm run check:ex1` (live harness integration; no model or peer transport substitutes).
2. Given concurrent same-folder sessions and duplicate names, when they send identical bodies, retry calls, or address an ambiguous name, then identities remain exact, retries return the original acceptance, ambiguous names list candidates, and unjoined/helper senders are refused. Check: `npm run check:ex2`.
3. Given two open requests, when replies arrive out of order, explicit reply races turn completion, human input contaminates a turn, or Pi acknowledges an answer, then correlation is exact, only one answer closes each request, contaminated output is not auto-forwarded, and acknowledgements do not loop. Check: `npm run check:ex3`.
4. Given durable queued messages, when the daemon crashes before returning acceptance or around native submission, then restart preserves deduplication and recorded attempts, uncertain submissions stay unknown rather than blindly retrying, and expired requests notify their senders. Check: `npm run check:ex4`.
5. Given busy, closed, switched or approval-waiting sessions, when delivery is attempted, then busy sessions queue, stale bindings never receive retargeted messages, liveness is verified independently of saved history, and no approval/sandbox overrides or automatic consent are introduced. Check: `npm run check:ex5` (local failure cases plus live lifecycle/approval evidence).
6. Given the packaged project, when the owner uses its CLI and launcher templates, then they can inspect agents/message traces, pause/resume delivery, generate launchd/MCP configuration, and launch Codex including resume/fork without silently rewriting user settings. Check: `npm run check:ex6`.

## Constraints
- TypeScript on Node; SQLite transactions; official MCP SDK; native control protocols, no TUI wrapping or keystroke injection.
- Local single-user MVP. Preserve permissions; Grok's unsandboxed always-approve configuration and claimed Claude/Pi sender identity are the design's accepted risks, not guarantees of safety.
- Idle-only delivery; 16 KiB UTF-8 bodies; exact request correlation; pair/hop budgets; no blocking ask; unknown submissions never retried blindly.
- Stay inside this repository. Obtain owner permission before dependency downloads, paid/model calls, external messages, or runtime/config writes outside it. No push, publish or deployment is implied.

## Exclusions
- Cross-machine delivery, broadcasts/rooms, scheduling, steering, semantic history search and Grok ask-first mode (follow-up in the design).
- Promoting throwaway spike policies into production or claiming fixture-only checks prove real harness integration.

## Open assumptions
- Remote Codex model-made MCP calls expose reliable thread/call metadata, and config-file tool pre-approval works.
- A session-specific MCP process can safely anchor each stub; live/visible Grok and Codex bindings can be established. If these fail, reassess against the design before changing a success example.
- Installing persistent per-user settings is an owner action unless separately authorised; generated templates remain in-repo.

## Working notes
- Architectural work under the build lane, not the spec kit. Repository initially contains design/evidence and throwaway Python spikes only; no application or dependency manifest.
- First validate the design's explicit prerequisite: a model-made MCP call from a Codex `--remote` TUI. This requires a live model call and harness runtime writes outside the repository; the existing `codex exec` evidence does not establish it.
- Boundary decision (2026-10-15): owner chose "Option 1, allow live validation" (confirmed directly to the agent-link-2c session): dependency downloads, paid Codex/Grok calls in test-owned sessions, temporary harness/peer-registry writes outside the repo; no persistent user-config edits, push, publish or deploy.
- Prerequisite validated (2026-10-15, `docs/findings-2026-10-15-remote.md`, check `prereq-codex-remote-meta`): model-made MCP calls from two concurrent visible `--remote` TUIs carry Codex-set `_meta` with the right thread id and unique turn and call ids, and model-supplied ids stay in `arguments`. Read identity only from top-level `_meta`.
- Design impact found: a `--remote` session runs in the daemon's directory, not the TUI's. The Codex launcher must add `-C "$PWD"` unless the caller passed `-C`/`--cd`. With `-C`, Codex shows its own folder-trust prompt (exact-path match observed); it is the user's consent step, never auto-answered.
- Core slice implemented: transactional SQLite acceptance/result deduplication, stable endpoint generations, explicit/clean-turn reply rules, budgets, expiry notices, pre-submit attempt records and restart-to-unknown recovery; private IPC, CLI and official-SDK MCP process. `npm run demo` is explicitly offline, not ex1 evidence. Checks `build`, `demo`, `core`, `cli` recorded through build-check. Native discovery/delivery are not enabled yet.
- Native lifecycle experiment `codex-lifetime` found that a subscribed Codex thread and MCP process survived 68 seconds after its TUI closed (`docs/findings-2026-10-15-lifecycle.md`). Internal solution: a transparent local native-control proxy observes exact TUI attachment/switch/disconnect and injects peer turns over that same client; it never wraps the TUI, types into it or changes permissions. The supplied launcher selects the proxy socket; direct-upstream sessions are safely refused. Native proxy implementation compiles; live acceptance still pending.
- Delegation authorised by owner (2026-10-15). Multi-seam build: parent owns integration, Codex proxy, mailbox/MCP and Claude stubs; isolated Grok writer owns only live Grok discovery/delivery; isolated launcher writer owns only generated install templates and launcher behavior. Parent reviews and integrates each durable handoff; no child commits, publication, user-config edits or nested delegation.
- Original Pi workflow could not start children because pi-subagents 0.76.1 incorrectly required Chord for Pi 1.2.0 (not a missing declared host dependency). Owner updated it to 0.78.0; `pi-host-dependency-diagnosis` now passes. Owner instructed continuation. Existing Claude helper agent-link-2c accepted the isolated Grok lane through the available messaging interface; launcher lane was offered separately to agent-link-8d. No two writers share a worktree.
- Integrated Codex native proxy, dedicated real PID stub anchors, Claude/Pi directory scanning and owner-safe registry/socket cleanup; daemon/CLI/MCP are wired. `live-codex` passed with two actual visible same-folder Codex TUIs: MCP request, exact receiver turn, one correlated answer returned to sender, and immediate membership removal on TUI close. See docs/findings-2026-10-15-build-codex.md. `native-stubs` and `native-proxy` local boundary checks pass separately. Service delivery notices are queued as non-request messages; no synthetic delivered/approval-release receipt is sent to Claude.
- Next: directory/stubs, adapters/MCP identity lifecycle, CLI/install templates, full local and live acceptance. Run every planned `check:exN` and broad tests/build only through build-check. Run delivery review once, then finish. Script names above are planned evidence commands, not existing or passing checks.
