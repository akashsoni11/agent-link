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
- Integrated Grok worker handoff (real leader/TUI linkage, visible-conversation requirement, exact prompt correlation, session token authentication) and launcher/template worker handoff. Native Grok adapter live check passed with a fixture MCP; production MCP token path is wired and will be validated in the full matrix. Launcher rendering is pure and CLI generation is exclusive-create only; no user configuration was installed. See docs/findings-2026-10-15-grok.md and docs/launcher.md.
- `live-peers` passed for real Claude, Pi and Codex TUIs in all six directed routes, with exact correlated replies in both bridge directions. Two earlier runs failed honestly: Pi was launched with an unauthenticated provider, then same-line reply markers exposed an actual parser defect. The provider now follows the current authenticated Pi model, and public-boundary marker regression fails before / passes after the repair. Temporary native discovery misses now preserve verified process bindings; busy probes precede durable submission intent; unsupported Codex thread switches revoke the old binding. Official SDK identity spoof refusal, real SIGKILL mailbox recovery and daemon stale-socket restart are locally covered. Broad suite: 17 tests passed (`test`); complete ex1–ex6 acceptance remains pending.
- At that integration checkpoint, the next work was full four-harness acceptance and delivery review; the example script names were still planned, not passed. That historical pending status is resolved by the entries below.
- Owner clarified final delegation must use native Pi subagents, not Claude peer sessions. Two native Pi workers completed isolated README and real daemon-scheduling seams (workflow `58b728ac-15df-4893-b656-f0ec07b7b061`); parent integrated their reviewed handoffs. Both child terminal proofs were observed. The disposable RPC supervisor stayed open and required explicit test-owned host shutdown: the `pi-native-workers` wrapper exited 1, not a passed check. Parent independently rebuilt and ran the integrated 18-test suite successfully. The worker's long-path stub fixture failure remains logged; the main-checkout suite passes.
- Complete real four-harness acceptance passed twice, including final `.build/live/mx-1792065661750`: all 12 directed routes, exact identities, correlated returned requests, direct native Claude/Pi receiving transcripts, and **production** Grok MCP token identity. The initial matrix exposed Codex codemode searching unqualified tool names/descriptions for agent-link; product-prefixed descriptions and an official-SDK regression repaired discovery. No fixture substituted for ex1.
- All `check:ex1`–`check:ex6` commands now exist and pass through build-check. Real Codex approval waiting preserved the native human prompt, queued a later message with zero submission attempts, and revoked membership on close without auto-answer. Grok busy/idle, switch ambiguity and close passed; an initially missing queued-busy reason was repaired. Real Codex resume retained endpoint ID with generation 2; fork created a distinct endpoint, both in the exact trusted caller cwd. Actual CLI template generation and refusal to overwrite passed; no persistent installation, user-config/trust edit or Grok ask-first change occurred. See `docs/findings-2026-10-15-acceptance.md` and README for evidence distinctions and limits.
- Final delivery preparation: rerun broad build/test/demo, syntax/whitespace and all numbered example checks on final code; preserve their logged receipts, commit, then run the single delivery review. Do not run the review a second time after repairs.

## Finish
**Status**: works
**Run**: `node dist/cli.js templates .build/install/manual`

This generates reviewable installation files only; follow README and docs/launcher.md for owner-controlled setup. The already-generated `.build/install/validated` is available to inspect without running anything.

### Examples
| # | Example (short) | Result | Evidence |
|---|---|---|---|
| 1 | All four visible harnesses; 12 directed routes and returned request answers | pass | `ex1`, final `.build/live/mx-1792065661750`; production Grok MCP, direct native Claude/Pi transcripts |
| 2 | Concurrent identities, duplicates, ambiguous names and helper refusal | pass | `ex2`, official-SDK identity/metadata admission and real native stub boundary |
| 3 | Out-of-order/explicit replies, contaminated turns, acknowledgement suppression | pass | `ex3`, router and exact native Codex/Grok turn tests |
| 4 | Durable acceptance, actual SIGKILL recovery, unknown submission and expiry | pass | `ex4`, actual daemon scheduling/IPC/proxy and crash child processes |
| 5 | Busy, closed, switched and human-approval-waiting exact bindings | pass | `ex5`, native protocol negative cases plus real Codex/Grok lifecycle checks; no automatic consent |
| 6 | CLI controls, generated config and native Codex resume/fork/cwd | pass | `ex6`, plus `template-cli` and `template-cli-no-overwrite`; no persistent installation |

### Checks
The generated report below is verbatim, captured before the final report-format audit; additional artifact-only audit receipts remain in `.build/checks.log`. Historical before-fix repros, intentional mutants, failed debug probes and isolated-worker infrastructure failures remain visible; they are not claimed passed. Final example/broad checks are the latest `ex1`–`ex6`, `build`, `test` (18 tests), `demo`, `integration-syntax` and `delivery-whitespace` rows. Earlier lane checks document the lane's then-current source, not the final checkout.

| Check | Result | Exit | Last run (UTC) | Secs | Runs | Command |
|---|---|---|---|---|---|---|
| prereq-codex-remote-meta | pass | 0 | 2026-10-15T08:31:00Z | 0 | 1 | `python3 -I spikes/verify_remote_meta.py spikes/evidence/2026-10-15-remote-meta-probe.jsonl` |
| build | pass | 0 | 2026-10-15T12:09:41Z | 1 | 15 | `npm run build` |
| core | pass | 0 | 2026-10-15T08:43:00Z | 0 | 3 | `node --test test/router.test.mjs` |
| demo | pass | 0 | 2026-10-15T12:01:00Z | 1 | 2 | `npm run demo` |
| cli | pass | 0 | 2026-10-15T08:44:42Z | 0 | 1 | `node --test test/cli.test.mjs` |
| codex-lifetime | pass | 0 | 2026-10-15T08:43:52Z | 73 | 1 | `node scripts/probe-codex-lifetime.mjs` |
| tests | pass | 0 | 2026-10-15T11:14:48Z | 0 | 3 | `npm test` |
| whitespace | pass | 0 | 2026-10-15T12:09:46Z | 0 | 4 | `git diff --check` |
| pi-host-dependency-diagnosis | pass | 0 | 2026-10-15T11:00:10Z | 0 | 3 | `node --input-type=module -e import\ fs\ from\ \"node:fs\"\;\ import\ \{resolveHostPeerAliases\}\ from\ \"/Users/tanujsharma/.pi/agent/npm/node_modules/pi-subagents/src/runs/background/runner-aliases.js\"\;\ const\ root=\"/Users/tanujsharma/.pi/agent/install/releases/1.2.0/node_modules/@earendil-works/pi-coding-agent\"\;\ const\ p=JSON.parse\(fs.readFileSync\(root+\"/package.json\"\,\"utf8\"\)\)\;\ const\ ext=JSON.parse\(fs.readFileSync\(\"/Users/tanujsharma/.pi/agent/npm/node_modules/pi-subagents/package.json\"\,\"utf8\"\)\)\;\ const\ result=resolveHostPeerAliases\(root\)\;\ console.log\(JSON.stringify\(\{hostVersion:p.version\,subagentsVersion:ext.version\,hostDeclaresChord:Object.hasOwn\(p.dependencies\,\"@earendil-works/chord\"\)\,resolverMissing:result.missing\}\,null\,2\)\)\;\ process.exitCode=result.missing.length\?1:0\;` |
| live-codex | pass | 0 | 2026-10-15T11:10:54Z | 33 | 1 | `node scripts/live-codex.mjs` |
| native-stubs | pass | 0 | 2026-10-15T11:11:50Z | 0 | 1 | `node --test test/stubs.test.mjs` |
| native-proxy | pass | 0 | 2026-10-15T11:13:53Z | 0 | 1 | `node --test test/codex-proxy.test.mjs test/queue.test.mjs` |
| install | pass | 0 | 2026-10-15T11:17:17Z | 2 | 3 | `node --test test/install.test.mjs` |
| test | pass | 0 | 2026-10-15T12:16:07Z | 4 | 5 | `npm test` |
| install-mutations | pass | 0 | 2026-10-15T11:13:56Z | 6 | 1 | `python3 -I test/install-mutations.py` |
| peer-timezone-before | FAIL | 1 | 2026-10-15T11:17:16Z | 0 | 2 | `node --test test/stubs.test.mjs` |
| peer-timezone | pass | 0 | 2026-10-15T11:17:17Z | 0 | 1 | `node --test test/stubs.test.mjs` |
| peers-progress | pass | 0 | 2026-10-15T11:19:41Z | 0 | 1 | `bash -c superset\ terminals\ list\ --local\ --workspace\ a803b977-cc52-43b0-9a9f-cd4f1b10f586\ --json\ \>\ .build/live/peers-terminals.json` |
| peers-debug | pass | 0 | 2026-10-15T11:20:02Z | 1 | 1 | `bash -c for\ id\ in\ 2c7302b4-aa74-4713-a975-bd9242eb2d73\ 8c7152e8-7b44-4009-b0b8-8a49b4506305\ eed9712c-28bb-4b2f-8be9-8eabbc262ccd\;\ do\ superset\ terminals\ read\ --local\ --workspace\ a803b977-cc52-43b0-9a9f-cd4f1b10f586\ --terminal\ \"\$id\"\ --max-lines\ 100\ --json\;\ done\ \>\ .build/live/peers-debug.json` |
| live-peers | pass | 0 | 2026-10-15T11:33:05Z | 40 | 3 | `node scripts/live-peers.mjs` |
| crash-recovery | pass | 0 | 2026-10-15T11:21:55Z | 0 | 1 | `node --test test/crash.test.mjs` |
| peers-trace-debug | pass | 0 | 2026-10-15T11:24:39Z | 0 | 1 | `bash -c AGENT_LINK_STATE=\"\$PWD/.build/live/pe-1792063252494\"\ node\ dist/cli.js\ trace\ \>\ .build/live/peers-trace-debug.json` |
| inline-marker-before | FAIL | 1 | 2026-10-15T11:25:24Z | 0 | 1 | `node --test --test-name-pattern=correlation test/router.test.mjs` |
| probe-intent-before | FAIL | 1 | 2026-10-15T11:28:43Z | 0 | 1 | `node --test test/codex-proxy.test.mjs` |
| core-fixes | pass | 0 | 2026-10-15T11:28:44Z | 1 | 1 | `node --test test/router.test.mjs test/codex-proxy.test.mjs test/cli.test.mjs test/queue.test.mjs test/crash.test.mjs` |
| grok-build | pass | 0 | 2026-10-15T11:24:56Z | 1 | 1 | `npx tsc -p .` |
| grok-live | pass | 0 | 2026-10-15T11:26:58Z | 109 | 1 | `node scripts/grok-live.mjs spikes/evidence/2026-10-15-grok-live.json` |
| grok-test | pass | 0 | 2026-10-15T11:32:11Z | 3 | 2 | `node --test test/grok.test.mjs` |
| lane-build | pass | 0 | 2026-10-15T11:32:10Z | 1 | 2 | `npx tsc -p .` |
| lane-test | pass | 0 | 2026-10-15T11:33:11Z | 4 | 2 | `npm test` |
| grok-whitespace | pass | 0 | 2026-10-15T11:33:15Z | 0 | 1 | `git diff --check` |
| peer-miss-before | FAIL | 1 | 2026-10-15T11:37:10Z | 0 | 1 | `node --test test/stubs.test.mjs` |
| integration-syntax | pass | 0 | 2026-10-15T12:09:46Z | 0 | 2 | `bash -c for\ path\ in\ scripts/\*.mjs\ test/\*.mjs\;\ do\ node\ --check\ \"\$path\"\ \\|\\|\ exit\;\ done` |
| live-script-syntax | pass | 0 | 2026-10-15T11:45:25Z | 0 | 1 | `bash -c node\ --check\ scripts/live-codex.mjs\ \&\&\ node\ --check\ scripts/live-peers.mjs` |
| ex2 | pass | 0 | 2026-10-15T12:16:06Z | 1 | 3 | `npm run check:ex2` |
| ex3 | pass | 0 | 2026-10-15T12:00:56Z | 3 | 2 | `npm run check:ex3` |
| ex4 | pass | 0 | 2026-10-15T12:00:59Z | 1 | 2 | `npm run check:ex4` |
| ex6 | pass | 0 | 2026-10-15T11:57:21Z | 29 | 2 | `npm run check:ex6` |
| ex5 | pass | 0 | 2026-10-15T12:01:01Z | 122 | 4 | `npm run check:ex5` |
| matrix-debug | pass | 0 | 2026-10-15T11:46:55Z | 0 | 1 | `bash -c AGENT_LINK_STATE=\"\$PWD/.build/live/mx-1792064662489\"\ node\ dist/cli.js\ trace\ \>\ .build/live/matrix-trace.json\;\ superset\ terminals\ list\ --local\ --workspace\ a803b977-cc52-43b0-9a9f-cd4f1b10f586\ --json\ \>\ .build/live/matrix-terminals.json` |
| matrix-sender-debug | pass | 0 | 2026-10-15T11:47:17Z | 1 | 1 | `bash -c superset\ terminals\ read\ --local\ --workspace\ a803b977-cc52-43b0-9a9f-cd4f1b10f586\ --terminal\ 2c77bfe0-76da-4073-8c1d-9ded4811bb01\ --max-lines\ 100\ --json\ \>\ .build/live/matrix-sender-debug.json` |
| ex1 | pass | 0 | 2026-10-15T12:01:01Z | 89 | 3 | `npm run check:ex1` |
| matrix-mcp-debug | pass | 0 | 2026-10-15T11:48:17Z | 1 | 1 | `node --input-type=module -e import\ \{RPC\}\ from\ \"./dist/rpc.js\"\;\ const\ r=await\ RPC.websocket\(process.cwd\(\)+\"/.build/live/mx-1792064662489/up.sock\"\)\;\ try\{await\ r.call\(\"initialize\"\,\{clientInfo:\{name:\"agent-link-diagnostic\"\,version:\"0.1\"\}\,capabilities:\{experimentalApi:true\}\}\)\;r.notify\(\"initialized\"\,\{\}\)\;\ console.log\(JSON.stringify\(await\ r.call\(\"mcpServerStatus/list\"\,\{serverName:\"agent-link\"\,limit:20\}\)\,null\,2\)\)\}finally\{r.close\(\)\}` |
| matrix-thread-mcp-debug | FAIL | 1 | 2026-10-15T11:48:43Z | 0 | 1 | `node --input-type=module -e import\ \{RPC\}\ from\ \"./dist/rpc.js\"\;import\{call\}from\"./dist/ipc.js\"\;const\ base=process.cwd\(\)+\"/.build/live/mx-1792064662489\"\;const\ agents=await\ call\(base+\"/tools.sock\"\,\{method:\"list\"\}\)\;const\ r=await\ RPC.websocket\(base+\"/up.sock\"\)\;try\{await\ r.call\(\"initialize\"\,\{clientInfo:\{name:\"agent-link-diagnostic\"\,version:\"0.1\"\}\,capabilities:\{experimentalApi:true\}\}\)\;r.notify\(\"initialized\"\,\{\}\)\;for\(const\ e\ of\ agents.filter\(e=\>e.harness===\"codex\"\)\)\{console.log\(JSON.stringify\(\{id:e.id\,native:e.native\,status:await\ r.call\(\"mcpServerStatus/list\"\,\{serverName:\"agent-link\"\,threadId:e.native\,limit:20\}\)\}\,null\,2\)\)\}\}finally\{r.close\(\)\}` |
| matrix-failure-inspect | pass | 0 | 2026-10-15T11:49:16Z | 0 | 1 | `node --input-type=module -e import\{DatabaseSync\}from\"node:sqlite\"\;const\ d=new\ DatabaseSync\(\".build/live/mx-1792064662489/mail.sqlite\"\,\{readOnly:true\}\)\;console.log\(JSON.stringify\(d.prepare\(\"select\ native\,id\,harness\,joined\ from\ endpoints\"\).all\(\)\)\)\;d.close\(\)\;` |
| mcp-discovery-before | FAIL | 1 | 2026-10-15T11:51:50Z | 0 | 1 | `node --test test/mcp.test.mjs` |
| docs-source | pass | 0 | 2026-10-15T11:44:45Z | 0 | 1 | `` node --input-type=module -e $'\nimport assert from "node:assert/strict";\nimport {readFileSync, existsSync} from "node:fs";\nconst read = p => readFileSync(p, "utf8");\nconst doc = read("README.md");\nconst pkg = JSON.parse(read("package.json"));\nassert.equal(pkg.engines.node, ">=22.13");\nfor (const name of ["build", "test", "demo"]) assert.ok(pkg.scripts[name]);\nfor (let i = 1; i <= 6; i++) assert.equal(pkg.scripts[`check:ex${i}`], undefined);\nfor (const cmd of ["status", "list", "trace", "pause", "resume", "ensure", "templates"]) {\n  assert.ok(doc.includes(`node dist/cli.js ${cmd}`));\n  assert.ok(read("src/cli.ts").includes(cmd));\n}\nfor (const tool of ["list_agents", "send", "reply", "message_status"]) {\n  assert.ok(doc.includes(`\\`${tool}\\``));\n  assert.ok(read("src/mcp.ts").includes(`${tool}:`));\n}\nfor (const file of ["codex-mcp.toml", "grok-config.toml", "agent-link-codex.zsh", "superset-preset.json"]) {\n  assert.ok(doc.includes(file)); assert.ok(read("src/install.ts").includes(file));\n}\nfor (const field of ["binary", "leaderSockets", "registry", "node", "stallMs", "submitMs", "interactionMs"]) {\n  assert.ok(doc.includes(`\\`${field}\\``)); assert.ok(read("src/grok.ts").includes(`${field}?:`));\n}\nassert.ok(read("src/paths.ts").includes("AGENT_LINK_STATE"));\nassert.ok(read("src/paths.ts").includes("AGENT_LINK_SOCKET"));\nfor (const [, target] of doc.matchAll(/\\]\\(([^)]+)\\)/g)) {\n  if (!target.startsWith("https:") && !target.startsWith("#")) assert.ok(existsSync(target), target);\n}\nconsole.log("README CLI/tool/template/config references and local links match this checkout; planned ex1-ex6 scripts are absent. No runtime calls made.");\n' `` |
| docs-diff | pass | 0 | 2026-10-15T11:44:52Z | 0 | 1 | `git diff --check` |
| daemon-queue-build | pass | 0 | 2026-10-15T11:43:34Z | 1 | 1 | `npm run build` |
| daemon-queue | pass | 0 | 2026-10-15T11:53:08Z | 1 | 2 | `node --test test/daemon-queue.test.mjs` |
| daemon-queue-regression-mutant | FAIL | 1 | 2026-10-15T11:43:58Z | 3 | 1 | `node --test test/daemon-queue.test.mjs` |
| daemon-queue-restore-build | pass | 0 | 2026-10-15T11:44:01Z | 1 | 1 | `npm run build` |
| daemon-queue-restored | pass | 0 | 2026-10-15T11:44:02Z | 1 | 1 | `node --test test/daemon-queue.test.mjs` |
| daemon-queue-suite | FAIL | 1 | 2026-10-15T11:44:17Z | 4 | 1 | `npm test` |
| daemon-queue-repeat | pass | 0 | 2026-10-15T11:44:40Z | 6 | 1 | `bash -c for\ run\ in\ 1\ 2\ 3\ 4\ 5\;\ do\ node\ --test\ test/daemon-queue.test.mjs\ \\|\\|\ exit\;\ done` |
| daemon-queue-diff | pass | 0 | 2026-10-15T11:44:45Z | 0 | 1 | `git diff --check` |
| daemon-queue-no-staged | pass | 0 | 2026-10-15T11:44:45Z | 0 | 1 | `bash -c test\ -z\ \"\$\(git\ diff\ --cached\ --name-only\)\"\ \&\&\ git\ status\ --short\ \&\&\ git\ diff\ --numstat\ \&\&\ wc\ -l\ test/daemon-queue.test.mjs` |
| daemon-queue-siblings | pass | 0 | 2026-10-15T11:44:56Z | 1 | 1 | `node --test test/daemon-queue.test.mjs test/codex-proxy.test.mjs test/queue.test.mjs` |
| daemon-queue-stubs-isolated | FAIL | 1 | 2026-10-15T11:44:57Z | 1 | 1 | `node --test test/stubs.test.mjs` |
| daemon-queue-new-file-whitespace | FAIL | 1 | 2026-10-15T11:45:11Z | 0 | 1 | `git diff --no-index --check /dev/null test/daemon-queue.test.mjs` |
| daemon-queue-new-file-whitespace-verified | pass | 0 | 2026-10-15T11:45:19Z | 0 | 1 | `bash -c output=\$\(git\ diff\ --no-index\ --check\ /dev/null\ test/daemon-queue.test.mjs\ 2\>\&1\)\;\ result=\$\?\;\ printf\ \"%s\"\ \"\$output\"\;\ test\ -z\ \"\$output\"\ \&\&\ test\ \"\$result\"\ -le\ 1` |
| daemon-queue-final-state | pass | 0 | 2026-10-15T11:45:19Z | 0 | 1 | `bash -c test\ -z\ \"\$\(git\ diff\ --cached\ --name-only\)\"\ \&\&\ git\ status\ --short\ \&\&\ printf\ \"\\nTracked\ diff:\\n\"\ \&\&\ git\ diff\ --stat\ \&\&\ printf\ \"\\nNew\ test:\\n\"\ \&\&\ wc\ -l\ test/daemon-queue.test.mjs` |
| mcp-discovery | pass | 0 | 2026-10-15T11:57:21Z | 1 | 2 | `node --test test/mcp.test.mjs` |
| pi-worker-cleanup | pass | 0 | 2026-10-15T11:57:43Z | 0 | 1 | `node --input-type=module -e import\{readFileSync\}from\"node:fs\"\;import\{execFileSync\}from\"node:child_process\"\;import\ assert\ from\"node:assert/strict\"\;const\ rows=readFileSync\(\".build/lanes/pi-worker-rpc.jsonl\"\,\"utf8\"\).trim\(\).split\(\"\\n\"\).map\(JSON.parse\)\;const\ done=rows.filter\(r=\>r.kind===\"terminal-status\"\).at\(-1\).value\;assert.equal\(done.details.workflowTerminalProof.state\,\"observed\"\)\;assert.equal\(done.details.workflowTerminalProof.children.length\,2\)\;assert.ok\(done.details.workflowTerminalProof.children.every\(c=\>c.state===\"observed\"\)\)\;const\ fact=execFileSync\(\"ps\"\,\[\"-p\"\,\"90506\"\,\"-o\"\,\"ppid=\,command=\"\]\,\{encoding:\"utf8\"\}\).trim\(\)\;assert.match\(fact\,/\^90486\\s+pi\\s\*\$/\)\;process.kill\(90506\,\"SIGTERM\"\)\;console.log\(\"Both\ native\ Pi\ child\ processes\ proved\ terminal\;\ closed\ only\ their\ disposable\ controller\ host.\"\)\;` |
| pi-native-workers | FAIL | 1 | 2026-10-15T11:41:59Z | 944 | 1 | `node .build/lanes/run-pi-workers.mjs` |
| template-cli | pass | 0 | 2026-10-15T12:02:30Z | 0 | 1 | `node dist/cli.js templates .build/install/validated` |
| template-cli-no-overwrite | pass | 0 | 2026-10-15T12:02:30Z | 0 | 1 | `node --input-type=module -e import\{spawnSync\}from\"node:child_process\"\;import\{readFileSync\}from\"node:fs\"\;import\ assert\ from\"node:assert/strict\"\;const\ p=\".build/install/validated/codex-mcp.toml\"\,before=readFileSync\(p\,\"utf8\"\)\;const\ r=spawnSync\(process.execPath\,\[\"dist/cli.js\"\,\"templates\"\,\".build/install/validated\"\]\,\{encoding:\"utf8\"\}\)\;assert.notEqual\(r.status\,0\)\;assert.match\(r.stderr\,/EEXIST/\)\;assert.equal\(readFileSync\(p\,\"utf8\"\)\,before\)\;console.log\(\"Existing\ rendered\ files\ were\ not\ overwritten\;\ no\ user\ settings\ installed.\"\)\;` |
| delivery-whitespace | pass | 0 | 2026-10-15T12:16:11Z | 0 | 1 | `git diff --check 95e7a65` |

Source: .build/checks.log since 95e7a65 — 68 check name(s) ran, 0 listed but not run.

### Example changes since the brief
None. All six original examples are unchanged. The rejected MCP-lifetime assumption was resolved internally by native TUI attachment/proxy evidence and dedicated PID anchors, not by weakening visibility or substituting mocks.

### Limitations
- Local single-user/macOS validation only. Codex 0.162.1 and Grok 1.0.52 are observed versions; joining is gated. Claude/Pi claims are not cryptographically authenticated. Grok's accepted unsandboxed/always-approve risk remains; Grok ask-first is excluded, not verified.
- Only live, exact native bindings are reachable. Grok must have a visible conversation, not its home view, and a single unambiguous session per TUI. Direct-upstream Codex/exec/helper threads do not automatically join. Keep native Unix socket paths short; the isolated worker's long-path fixture failure remains recorded.
- Acceptance means durably stored, not acted upon. Uncertain submissions remain unknown and require owner judgement; they are never blindly replayed. Native versions beyond the gates, giant native payloads and leader replacement mid-turn are not established.
- Installation remains an owner action. No persistent launchd service, trust change, user-config edit, push, publish or deployment was performed. Live check commands require credentials and separate authorization for paid calls and test-owned native runtime.
- The native Pi children completed with observed terminal proofs, but their disposable RPC controller required shutdown and its wrapper exited 1. That infrastructure check is not called passed. The integrated test and README handoffs were independently verified.

### Review
Initial wrapper preflight (no reviewer started): `Review: not run (uncommitted changes — commit first so the review sees exactly what ships)`. Its redirected output log was itself untracked; moving that owned log into the ignored runtime directory restored the clean-tree prerequisite.

`Review: PASS (codex, base 95e7a65; .build/review.md)`

One actual Codex delivery review ran against committed implementation `735f26f`; there were no blocking findings. Both minor limitations were repaired afterward: the stale incomplete-matrix README sentence and pre-existing test trailing whitespace. `ex2`, the full 18-test suite and baseline-wide `delivery-whitespace` passed after those repairs. No second model review was run. The original review is retained in `.build/review.md`.
