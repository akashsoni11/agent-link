# Native integration acceptance — 2026-10-15

Production Node daemon, SQLite router, native Codex proxy/PID stubs, Grok adapter and official-SDK
MCP server. Owner-authorised paid calls used only test-owned visible TUIs. User configuration,
trust lists, unrelated sessions, publication and deployment were not changed.

## Four-harness matrix

`build-check ex1 -- npm run check:ex1` runs `scripts/live-peers.mjs --matrix`, not model or transport
fixtures. The completed run under `.build/live/mx-1792065214158` used real Claude Code, Pi with
pi-claude-link, Codex 0.162.1 and Grok 1.0.52. Its evidence JSON, mailbox and pane captures are
local ignored runtime artifacts. The final recheck `.build/live/mx-1792065661750` also passed;
its check receipt is recorded in `.build/checks.log`.

| From / to | Claude | Pi | Codex | Grok |
|---|---|---|---|---|
| Claude | — | native peer | native stub → proxy | native stub → ACP |
| Pi | native peer | — | native stub → proxy | native stub → ACP |
| Codex | production MCP → peer | production MCP → peer | — | production MCP → ACP |
| Grok | production MCP → peer | production MCP → peer | production MCP → proxy | — |

Every off-diagonal route carried a unique tag to its exact recipient. Requests in both bridge
directions returned answers correlated to their original message IDs; reverse endpoints/generations
were retained. Direct Claude/Pi messages bypass the mailbox, so the check also inspected their real
receiving conversation transcripts. Grok's outbound sends used the **production** MCP process,
whose environment token authenticated the exact joined Grok endpoint; this closes the fixture-MCP
limitation of the earlier standalone Grok check. Native submission acknowledgement is not a claim
that a model acted on an arbitrary message or that exactly-once model action is possible.

## Lifecycle and human approval

`build-check ex5 -- npm run check:ex5` combines protocol-boundary failure cases with real Codex and
Grok lifecycle checks. The Codex run explicitly launches test-owned read-only/on-request sessions;
the adapter itself adds no permission or sandbox override.

- A peer requested a harmless Python print using the native shell's explicit human-approval path.
  `item/commandExecution/requestApproval` reached the visible recipient TUI, and the router stored
  a waiting notice for the exact request. No approval response or consent was supplied.
- A second message stayed queued with **zero submission attempts** while approval was pending.
- Closing that TUI revoked membership; the queued message failed rather than moving to another
  session. No automatic answer was forwarded from the interrupted approval turn.
- Real Grok checks proved home-view refusal, live PID/leader linkage, an idle request and its exact
  prompt answer, queueing during a human turn, subsequent delivery after idle, `/new` ambiguity
  revocation and removal on close. The standalone lifecycle check's MCP remains a fixture;
  production Grok MCP is independently covered by ex1 above.
- Grok ask-first mode remains excluded. The owner's accepted native always-approve/unsandboxed
  risk is not mitigated by a messaging envelope. No persistent permission-mode change was made.

## Packaging, resume and fork

`build-check ex6 -- npm run check:ex6` exercises real CLI daemon status/control/restart and generated
launcher execution against argv fixtures, then real native Codex request/reply, close, resume and fork.
In `.build/live/cx-1792065443569`, resume rejoined the original native thread with the same endpoint ID
and generation 2; fork joined a different native thread/endpoint. Both retained `~/Projects`, an
already-trusted exact folder, with explicit `-C`; no folder-trust prompt was answered or saved.

The generated zsh launcher's daemon-start/error/argument behavior is separately executed in real
zsh with fixture executables, including resume/fork and difficult paths. The live check uses the same
native argument forms on a test-owned server, not the owner's managed app-server. Persistent
launchd installation and merging user configuration are deliberately owner actions, not automated
acceptance steps. `template-cli` and `template-cli-no-overwrite` also exercised the actual packaged
CLI: `.build/install/validated` was generated and a second invocation refused without overwriting.

## Local recovery and correlation

The 18-test suite owns the protocol/storage failure cases, separately from live evidence:

- exact concurrent identities, ambiguous names, stable invocation replay, helper/unjoined refusal,
  official SDK top-level metadata admission and model-argument spoof rejection;
- out-of-order replies, explicit/automatic reply races, same-line markers, contamination and
  notification/answer loop suppression;
- actual SIGKILL after durable acceptance and recorded submission intent; WAL recovery retains one
  acceptance and never blindly retries an uncertain native submission;
- actual daemon SIGKILL/stale-socket recovery and persistent pause;
- a withheld native probe cannot block **later** messages to other endpoints, expiry/notices or
  owner controls. The canonical daemon test came from a native Pi worker and failed when the old
  global-tick lock was deliberately restored, then passed after rebuilding the unmodified source.

`ex2`, `ex3`, `ex4`, broad `build`/`test`, and offline `demo` are logged individually. The demo is not
live acceptance. Historical failed checks remain in the log; a later pass is never substituted for
running the actual affected command.

## Defects exposed and repaired

1. Real Claude registry timestamps used UTC while `ps` inherited the local timezone. Process-start
   checks now use canonical UTC and verify the exact historical local representation when needed.
2. Native Claude/Pi models emitted `[agent-link reply_to=…] answer` on one line. The parser formerly
   required a newline, so those were unrelated notifications. Leading markers now accept whitespace;
   the public router regression demonstrably failed before repair.
3. Busy/liveness probes formerly recorded submission intent before a native write was possible.
   Probes now precede intent; the daemon progresses independent endpoint jobs without a global wait.
4. One registry scan miss could unnecessarily re-key a live native peer. Bounded miss tolerance and
   exact unchanged native process bindings preserve correlation, without accepting a dead/reused PID.
5. Codex switched to an unsupported-version thread without revoking the old binding. Refusal now
   unbinds; human actions contaminate owned turns across all attachments to the same native thread.
6. Native Codex codemode listed unqualified tool names. A model's search for agent-link in names and
   descriptions found no tools even though the MCP server was healthy. All four descriptions now name
   agent-link, with an official-SDK discovery regression; the complete live matrix then passed.
7. The read-only busy probe initially omitted its visible queued reason. The standalone Grok check
   caught this; the router now reports native busy without manufacturing a submission attempt.

## Delegation and residual limits

Two native **Pi** workers, not Claude peer sessions, completed the final README and daemon-scheduling
seams in isolated worktrees. RPC workflow `58b728ac-15df-4893-b656-f0ec07b7b061` recorded both child
processes terminal; the parent reviewed and integrated their uncommitted handoffs. Its disposable
RPC controller stayed open after completion and was explicitly shut down: `pi-native-workers` thus
has exit 1, **not a passed check**. Child completion/terminal receipts and the independently rerun
18-test suite are the evidence. The worker's long-path native-stub fixture failed in its isolated
worktree; that failure remains recorded and did not occur in the main checkout's full suite.

Validated on macOS only. Keep Unix socket paths short (Darwin has a small pathname limit); long
worktree/socket paths are not established. Native API versions beyond the gates, giant native
payloads, leader replacement during a running turn, persistent launchd installation and Grok
ask-first approvals are not claimed verified. No cryptographic authentication of Claude/Pi claims
or sandboxing of the accepted Grok configuration is provided.
