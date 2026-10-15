## Yes—start building from this revision

**Revision 3 is a substantially better implementation foundation. I would proceed with the MVP now, rather than run another broad architecture-design cycle.** Keep the overall architecture, make a few targeted changes to the messaging contract, and turn the remaining uncertainties into implementation acceptance tests.

I reviewed `main` at **`b3bf700`**, including the revised overview, both findings documents, and the Codex, Grok, and stub spike programs. This review is based on those sources; **I have not independently rerun the native-harness experiments on your Mac.** The repository still describes the product as unbuilt and the spike programs as throwaway reference code.   

My assessment is:

| Decision | Recommendation |
|---|---|
| Start implementing the core? | **Yes.** |
| Replace the architecture? | **No.** |
| Treat every behavior in the overview as settled? | **Not yet.** Reply matching and session lifecycle need tighter rules. |
| Add more platforms or orchestration features now? | **No.** Get a dependable Claude↔Codex path working first, then complete Pi and Grok. |

## 1. What is now good enough—and should stop changing

The revised design incorporates the important architectural corrections: agent-link owns identities rather than borrowing names as addresses; enrollment controls membership; SQLite owns accepted messages; uncertain delivery is not blindly retried; busy recipients are queued rather than steered; and delivered Codex turns do not override session permissions. **I would retain all of these decisions.** 

The findings also reduce several major feasibility risks. They report that Codex dynamic tools identify the calling thread, remain usable on human-started turns, and recover after bridge reconnection. They also report that Codex approval requests appear in the native TUI, and that Grok can expose an MCP server to one session without exposing it to another. These are meaningful results, not merely proposed integrations. 

Current official Codex documentation independently supports the dynamic-tool request flow and persistence of dynamic tools across thread resume, while still labeling the interface experimental. I would keep the adapter version-tested, but that is not a reason to abandon this route. [OpenAI Developers](https://developers.openai.com/codex/app-server)

I also agree with simplifying the earlier review: **two message kinds plus `in_reply_to`, four delivery states, and one fixed reply policy are reasonable for an MVP.** You do not need to introduce more enums or configuration switches merely for architectural completeness.

The remaining work is primarily about making a few rules unambiguous.

---

## 2. The most important change: do not close requests using “oldest open request”

The current design says that a native Claude/Pi message is linked to the oldest open request from that stub to the sending session. It acknowledges that this is best-effort when multiple requests are open. 

**I would change this before implementing request completion.** Best-effort grouping is acceptable for displaying a conversation. It is not a good basis for declaring that a particular request has been answered.

For example:

```text
Codex → Claude: R1 — Review the authentication change.
Codex → Claude: R2 — Tell me which test command to run.

Claude → Codex: "Run cargo test --package auth."
```

The current rule can close R1 even though the answer concerns R2.

There is another case even with only one outstanding request: Claude might send an unrelated warning, and the bridge could mistakenly treat that as the requested review.

### My recommended small change

**Only an explicit correlation identifier should close a request.** Uncorrelated messages can still be delivered normally; they simply do not complete a pending request.

Codex and Grok already have the proposed `reply(message_id, body)` tool. For native Claude/Pi messaging, use a small, documented text convention inside the existing message body—for example:

```text
[agent-link reply_to=msg_123]
The authentication change has two correctness issues…
```

This is a proposed agent-link convention, not a native Claude protocol field. The bridge should validate that the identified request exists and that the caller is its intended responder.

You could similarly distinguish a new native request:

```text
[agent-link request]
Review the authentication change and report back.
```

An unmarked native message can remain a notification. The agents can be instructed to add these markers; the user should not need to type them manually.

**Do not use an LLM classifier to infer which request was answered.** That would put probabilistic interpretation into the part of the system that is supposed to provide reliable correlation.

### This also fixes the Pi workaround more cleanly

The current Pi rule treats a message arriving after an answer as a notification, preventing another automatically forwarded answer. The spike demonstrates why a loop guard is necessary. However, ordering alone cannot distinguish Pi’s “Received” acknowledgment from a genuine new request.  

For example:

```text
Codex → Pi: "The review is complete."
Pi → Codex: "Now check whether the same bug exists in the other module."
```

That second message might need a response, even though it arrived after an answer.

My preferred rule is:

> **Explicit request → eligible for one answer. Explicit reply → completes its request. Unmarked message → delivered without automatic answer forwarding.**

Keep the pair budget and pause switch as backstops. Replace the timing-based Pi heuristic with message semantics.

This is the only change I would make to the fundamental message model.

---

## 3. Tighten crash recovery: deduplication must replay the original result

The design correctly says that Codex can redeliver a pending dynamic-tool call after agent-linkd reconnects, and that known `callId` values should be treated as already handled. 

That needs one additional sentence:

> **A repeated call returns the original committed tool result; it is not merely ignored.**

Otherwise, this can happen:

```text
1. Codex calls send().
2. agent-link stores the message.
3. agent-link crashes before returning “accepted.”
4. Codex redelivers the call.
5. agent-link recognizes the duplicate and ignores it.
6. Codex continues waiting for a tool result.
```

I would implement acceptance as a single database transaction containing the invocation identity, accepted message, and response payload:

```text
Receive call
    ↓
Find existing invocation by stable identity
    ├─ Found → return its original result
    └─ New   → store message + result atomically
                   ↓
                commit
                   ↓
                respond
```

For Codex, scope the deduplication identity to the harness, native thread, and `callId`; do not base it on the transport connection or a connection-local JSON-RPC request number. On redelivery, answer the current RPC request with the saved result.

Apply equivalent stable invocation handling to Grok’s MCP forwarding, and preserve native message IDs where available on the Claude/Pi leg.

### Record the delivery attempt before sending it

The overview already has the right external `unknown` state. Internally, make sure the database records that submission is being attempted **before** the adapter writes to the native transport.

Otherwise, after a crash, a message can still look safely queued even though a native turn may already have started.

You do not need additional public delivery states. A small internal delivery-attempt record is enough to support the four-state model.

**This is implementation detail to settle while building the mailbox—not a reason for another large design document.**

---

## 4. Define session lifetime more precisely than “the TUI PID is alive”

The TUI-PID-backed stub is a reasonable next experiment, and the overview explicitly acknowledges that this exact arrangement remains untested. Keep it as the preferred approach, with the existing gateway fallback. 

But this statement needs qualification:

> The TUI process is alive exactly as long as the session.

A process lifetime and a conversation attachment should be treated as separate concepts. The implementation must account for a TUI changing conversations, an attachment reconnecting, or the shared backend restarting.

### Add this lifecycle contract

| Situation | Recommended behavior |
|---|---|
| agent-linkd reconnects to the same native conversation | Revalidate the existing binding and recover pending calls; do not silently create a different target. |
| A TUI switches to another conversation | Do not assume the old conversation remains the visible recipient. Reconcile enrollment or suspend delivery. |
| The TUI exits but the native thread remains loaded | Do not treat “loaded” as evidence of a live visible recipient. |
| A process ID is reused | Require matching process-start identity and native binding, not PID alone. |

These are proposed rules; the findings do not establish all of these lifecycle behaviors.

For the first implementation, test two real TUI-backed stubs, leave them running beyond the registry-cleanup interval observed in the spike, then close one and confirm that only its own entry is removed. That is enough to validate the chosen registration mechanism without exploring every possible alternative.

### Make the launcher preserve the intended environment

The earlier findings recorded a particularly relevant issue: the Codex daemon reported a different working directory than the scratch directory expected from the terminal launch. The revised design also notes that the launcher creates the Codex thread before attaching its TUI.  

Therefore, explicitly verify the new thread’s effective working directory, model/provider settings, permission configuration, and intended project context.

**“Never change permissions on delivered turns” is good, but it does not prove that the launcher created the session with the right configuration in the first place.**

Keep the short setup-turn workaround for now. Finding a cheaper bootstrap mechanism is an optimization, not a blocker.

---

## 5. Grok needs an explicit opt-in—not automatic sandbox removal

There is one important tension within the revised overview:

- The permissions section says agent-link never changes session permissions.
- The launching section says `agent-link grok` ensures leader mode **and no sandbox profile**.  

These can be reconciled, but the launcher behavior must be explicit.

**My recommendation: when a sandbox profile is configured, refuse enrollment rather than silently removing it.** The user can separately choose to launch an unsandboxed leader-mode session after seeing that limitation. Do not rewrite global Grok settings to make messaging work.

This matters because the October 13 findings recorded `permission_mode = "always-approve"` in the tested environment. The newer statement that Grok’s permission mode “still applies” does not establish that the effective mode has become safer. 

Also, do not extrapolate Codex’s approval-routing result to Grok. The Grok spike program explicitly cancels `session/request_permission`; it is not evidence that a bridge-started Grok request can be approved through the visible TUI. Test that separately before promising equivalent approval behavior. 

### Distinguish routing identity from authenticated identity

The overview’s sender table is also slightly too strong for Claude/Pi. A message arriving on a particular **stub socket identifies its destination**. The claimed sender comes from the peer frame.

The stub code reads that sender from the incoming `from` field or envelope. That alone does not authenticate the originating agent. 

For this local MVP, I would document that limitation rather than build a heavyweight authentication system. Validate peers against known registry entries, reject invalid destinations and paths, and **never grant additional execution privileges based on a claimed sender name**.

---

## 6. Treat the spikes as capability evidence, not completed integration coverage

The overview says every route has now been run end to end. I would narrow that wording.

The findings provide useful evidence for the individual delivery and tool-exposure mechanisms. However, the checked-in Codex `agentlink_send` implementation returns a synthetic acceptance message rather than routing it through a durable mailbox to another harness. The Grok experiment primarily verifies per-session MCP visibility and invocation. Those programs do not themselves demonstrate every composed route through the final router.  

A more defensible statement would be:

> **The required transport and tool-integration capabilities have been demonstrated on the tested versions. Full-router integration and failure handling remain implementation acceptance work.**

That does not undermine the project. It describes exactly why you are ready to build.

There is also one concrete protocol detail still open: the findings say the stub’s `"delivered"` receipt was displayed by Claude as **“approved and released.”** Verify the expected receipt mapping before making delivery-status promises through Claude’s native UI. Socket acceptance, durable mailbox acceptance, and recipient processing should not be conflated. 

And do not promote the spike programs directly into production modules. For example, the Codex spike deliberately declines approvals after a delay, while the stub spike logs and ignores server requests. Those are experimental behaviors, not the revised design’s policy.  

## How I would build it without slowing the project down

I would use three implementation milestones.

### Milestone 1: One useful path

Build the durable mailbox, endpoint enrollment, one Claude-compatible stub, and the Codex adapter. Demonstrate:

```text
Claude sends a request
    → exact enrolled Codex thread receives it
    → message appears in its existing TUI
    → one correlated answer returns
```

Include `send`, `reply`, and `message_status`; leave broad filtering and convenience features for later.

### Milestone 2: Make that path dependable

Use a small set of failure-oriented tests rather than a large matrix of superficially different messages:

| Test | What it protects |
|---|---|
| Two outstanding requests receive answers out of order | No wrong request is closed. |
| Crash after database commit but before tool response | One message exists; the original acceptance result is replayed. |
| Crash around native submission | Uncertain work is not blindly executed again. |
| Explicit reply and turn completion occur close together | Only one answer is recorded and forwarded. |
| Human input, interruption, or approval occurs during delivery | No unrelated final output is forwarded; human control is preserved. |
| A TUI exits or changes conversation | Messages do not reach a stale or replacement binding. |

Keep the rule for automatic replies conservative: **when the adapter cannot establish that a turn stayed attributable to the peer request, require an explicit reply.**

### Milestone 3: Complete Pi and Grok against the same contract

Add the Pi loop regression and explicit native-message conventions. Then add Grok’s session-bound MCP path, including token handling across reconnection and a real permission-flow test.

Do not reopen rooms, broadcasts, cross-machine transport, task scheduling, or Claude Channels. The current deferred list is appropriate. 

One small addition would be especially useful during development: **a message trace command**, showing why a message is queued, its native turn mapping, any pending approval, and its reply status. That would be more valuable initially than a graphical dashboard.

## Bottom line

**Yes, use this design and start building. The architecture is ready for an MVP; it does not need another rewrite.**

The changes I would make are bounded: replace oldest-request reply matching with explicit correlation, persist and replay tool results, define attachment lifecycle, and make Grok’s unsandboxed mode an explicit choice.

Everything else should become a test or a small implementation task—not another reason to postpone the first working version.