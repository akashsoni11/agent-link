## Overall verdict

**This is a good foundation, and I would build a prototype from it—but I would change several parts before treating it as the implementation contract.**

The strongest part is the decision to preserve the existing sessions and native TUIs, rather than launching replacement agents or typing into terminals. The split between inbound delivery through each harness’s control protocol and outbound messaging through tools is also sensible. Those are worth keeping. design-overview design-overview

The biggest risks are not socket performance or message serialization. They are:

- **Targeting the wrong live session**, especially when several agents share a project or daemon.
- **Mistaking a turn’s output for a reply**, causing cross-talk, duplicate replies, or loops.
- **Changing execution permissions or repeating work** while trying to guarantee delivery.

My central recommendation is:

> **Let agent-link own identities, message semantics, and delivery state. Use Claude’s registry and peer protocol as a compatibility surface—not as the authority for the entire system.**

I reviewed the uploaded overview, checked current official documentation, and inspected the referenced `pi-claude-link` protocol implementation. The companion `findings-2026-10-13.md` was not available in the supplied material, and I have not run the local harness spikes. Consequently, API/source confirmation below is distinct from end-to-end behavior that still needs testing. Your overview itself correctly identifies this as a proposed design. design-overview

---

## 1. What I would keep

| Design choice | Assessment |
|---|---|
| **One per-user daemon** | Keep. It gives you one place for routing, bounded queues, identity bindings, and recovery. |
| **Native TUIs and existing conversation context** | Keep. This is the main product advantage over a separate agent-chat application. |
| **Separate harness adapters** | Keep. Normalize the messaging contract, not every detail of how each harness executes. |
| **Asynchronous `send`** | Keep. Sending a message should not require holding an MCP call open until another agent finishes work. |
| **Claude-compatible stubs** | Keep as a native discovery and addressing integration, subject to compatibility tests. |
| **A bounded message envelope** | Keep, but extend its semantics and make its limits precise. |

These choices are already present in the overview; the recommendations below refine them rather than replace the architecture. design-overview design-overview

Also, the Codex launch direction is supported by current documentation: `--remote unix://` connects its TUI to an app-server, and the server supports WebSocket handshakes over a Unix socket. This is not merely a speculative transport choice. [OpenAI Developers](https://developers.openai.com/codex/developer-commands)

---

## 2. Change the identity model: names and registry entries are not enough

The overview uses registry names as `from` and `to`, discovers sessions through the harnesses, and creates a Claude-compatible entry for each Codex/Grok target. design-overview design-overview

**I would separate four concepts:**

| Concept | Purpose |
|---|---|
| `endpoint_id` | Agent-link’s stable address for a particular provider conversation. |
| Native session/thread ID | The exact conversation the adapter must address. For Codex, this must identify the target thread. |
| Attachment/incarnation | The currently enrolled runtime binding, with a generation number to detect replacement. |
| Display name | Human-readable discovery, such as `codex-api-reviewer-7c9a`. Not the routing key. |

This prevents a straightforward failure:

> Two Codex sessions work in the same folder. Both have the same derived name. One closes, another opens. A queued reply must not silently go to whichever session currently matches that name.

Resolve names when accepting a send, then retain the exact endpoint and incarnation. Do not re-resolve a queued message by name later.

### The directory should distinguish “discovered” from “messageable”

Codex’s `thread/loaded/list` lists threads in memory—not TUIs currently being watched. Its subscription lifecycle can also keep threads loaded after clients detach. **Therefore, loaded-thread discovery alone does not establish that a target is a live, visible TUI session.** [OpenAI Developers](https://developers.openai.com/codex/app-server)

My recommendation is to require an explicit enrollment record binding the native conversation to its intended live attachment. Use discovery to reconcile that record, not to authorize every discovered thread automatically.

This also resolves an ambiguity in the overview: it proposes discovering loaded sessions, but later says sessions started outside the launcher are invisible. Choose one membership rule. For the first version, I would use:

> **A session is messageable when it is explicitly enrolled and its native binding is healthy. Discovery alone does not enroll it.**

### Keep Claude’s registry as a projection

Agent-link’s own directory should store canonical identities and bindings. Claude registry entries become generated views of those records.

That means a Claude rename, registry cleanup, or socket-path change does not destroy the underlying identity or message history. It also lets you support another harness later without forcing its identity into Claude’s process model.

---

## 3. Make MCP caller identity deterministic—not inferred from activity

The overview explicitly leaves caller identification open, suggesting matching MCP calls against tool-call events observed on the daemon or leader. design-overview

**This is a correctness requirement, not just an integration detail.**

Consider two Codex sessions making this call concurrently:

```text
send(to="grok-api", body="What is your current status?")
```

Matching timestamps, arguments, working directories, or “the most recently active thread” cannot reliably distinguish them.

### What I would implement

Where the harness supports it, give each session’s MCP connection a launcher/adapter-issued credential. Agent-link binds that connection to:

```text
endpoint_id
native_session_or_thread_id
generation
allowed_operations
```

The model supplies the recipient and content. **It does not supply an authoritative `from`.**

Importantly, “the TUI inherited an environment variable” is not sufficient proof. With a shared daemon, test which process actually starts the MCP server and whether the configuration and credential are session-specific.

When the binding is missing or ambiguous, reject the send with a useful error. Do not guess.

### A potentially better Codex-specific route

Before committing to MCP for Codex outbound messages, I would spike **app-server dynamic tools**.

Codex documents these as experimental, but their tool-call schema includes `threadId`, `turnId`, and `callId` directly. That offers a much cleaner correlation mechanism than observing an unrelated MCP connection and trying to infer its caller. [OpenAI Developers](https://developers.openai.com/codex/app-server) 

A possible arrangement is:

```text
Codex → dynamic agent-link tool → agent-linkd
Grok  → session-bound MCP tool  → agent-linkd
```

There is no architectural requirement that every harness use MCP for outbound messages. The common contract should be above the adapter.

**Still to prove:** which connected client receives dynamic-tool requests when both the native TUI and agent-linkd are attached, and whether the tools remain usable throughout that lifecycle.

---

## 4. Replace universal automatic replies with explicit message semantics

This is the part I would change most substantially.

The overview automatically returns the final answer from every message-started Codex/Grok turn, then uses a six-hop limit to stop conversations from continuing indefinitely. design-overview

That combines three different things:

1. Delivering information.
2. Requesting a response.
3. Deciding which output constitutes that response.

They should be separate.

### Add three message kinds

| Kind | Meaning | Automatic response behavior |
|---|---|---|
| `notification` | “The migration finished.” | No automatic reply. |
| `request` | “Review this change and report your findings.” | One response expected. |
| `response` | “Here are the findings for request X.” | Must not automatically generate another response. |

Separately define delivery scheduling, such as `when_idle`. A notification can still wake an agent where delivery starts a turn; **“no reply expected” does not mean “no model execution.”**

I would make automatic final-answer forwarding an optional policy:

```text
reply_policy = explicit | auto_once
```

Use `auto_once` only for a request that starts a clean, attributable turn.

### Why this matters beyond loop prevention

Suppose Claude asks Codex for a review. During that turn:

- Codex explicitly sends its findings using the messaging tool.
- Codex then finishes with “I sent the review to Claude.”

The current automatic-forwarding rule could send both messages.

Or the human adds another instruction while that turn is running. Its final answer may now contain material unrelated to the original peer request.

My rule would be:

> **Explicit replies take precedence. Automatic forwarding is permitted only for an isolated request-owned turn, and only when no explicit response has already completed that request.**

For a message injected into an existing human turn, require an explicit reply. Do not assume the turn’s final answer belongs to the peer.

### The hop limit is not yet an enforceable guarantee

Your envelope includes `conversation`, `in_reply_to`, and `hop`. However, the overview does not establish how that metadata survives a native Claude/Pi reply. design-overview

A possible failure is:

```text
Claude → Codex: request, hop 1
Codex → Claude: response, hop 2
Claude → Codex: new native SendMessage
```

How does agent-link know the third message belongs to the original conversation rather than a new one?

Unless the reply carries a preserved identifier, or a trusted adapter supplies the association, the counter can restart. Matching participants is insufficient because the same pair can have several simultaneous conversations.

Use a broker-issued reply handle or explicit `in_reply_to`, validated against the caller and pending request. For native messages that do not preserve that association, describe correlation as best-effort rather than claiming a hard conversation limit.

Also, Claude↔Claude and Claude↔Pi intentionally bypass agent-linkd in this design. Agent-link cannot enforce global hop, rate, or audit guarantees on traffic it never sees. design-overview

**Keep the hop limit as a secondary guard. Add broker-side request budgets, per-endpoint rate limits, and a pause switch. Do not make hop counting the primary loop-prevention mechanism.**

---

## 5. Redesign the approval section around permission preservation

The overview’s planned response to approval-routing uncertainty is to start delivered turns with a policy that never asks. design-overview

That can be a valid operating mode, but it needs a much tighter contract.

### “Never ask” is not the same as “approve everything”

Codex separates approval policy from sandbox restrictions. A never-ask policy can operate inside a restricted sandbox; it does not inherently require unrestricted execution. [OpenAI Developers](https://developers.openai.com/codex/agent-approvals-security)

My concern is therefore not the word `never` by itself. It is:

> **What exact permissions does a peer-started turn receive, and can starting that turn alter the human’s session afterward?**

Codex’s app-server documentation says that specified turn configuration overrides can become defaults for subsequent turns. Do not assume a delivery-time override is temporary. [OpenAI Developers](https://developers.openai.com/codex/app-server)

### Recommended policy

For the first version, I would preserve the recipient’s effective restrictions and handle approval requests explicitly. When the bridge cannot safely route an approval, return a clear blocked/declined outcome rather than silently hanging or weakening policy.

A preauthorized noninteractive profile can be supported, but it should be an explicit session enrollment choice—not something the bridge imposes whenever a message arrives.

Also handle non-approval interactions. App-server can request user input and MCP elicitation as well as execution approval; “never ask for execution approval” is not a complete solution to every server-initiated request. [OpenAI Developers](https://developers.openai.com/codex/app-server)

### Preserve the difference between a peer request and human consent

Claude’s documented messaging behavior explicitly distinguishes incoming peer messages from user authorization: they cannot approve pending actions or authorize configuration changes. [Claude](https://code.claude.com/docs/en/cross-session-messaging)

I would preserve that distinction across adapters. The frame should say that the content is a **peer request**, while actual tool authorization remains enforced outside the message text.

A framing sentence is helpful context, not a security boundary.

### Grok has an additional compatibility issue

Grok’s repository guide documents `--leader`, but also says leader mode is refused when a non-`off` sandbox profile is requested. That makes leader-plus-sandbox compatibility an additional architectural spike. 

**Do not silently disable sandboxing to make messaging work.** Test the installed build and decide whether its available permission model meets the intended operating requirements.

---

## 6. Add a durable mailbox and define what “accepted” means

The overview includes queues, deduplication, and receipts, but does not specify persistence or recovery semantics. design-overview

I would add a small durable mailbox—SQLite would be my choice here—and make one promise precise:

> **An `accepted` response means the message has been durably recorded by agent-link, not that the recipient has read it or completed the work.**

Track delivery separately from request completion.

For example, delivery can be `queued`, `submitted`, `held`, `refused`, `expired`, or `delivery_unknown`. A request can independently be `awaiting_response`, `responded`, `cancelled`, or `failed`.

Do not force every adapter to claim a “read” receipt when its protocol supplies no such evidence.

### The crash window that matters

Consider:

1. Agent-link submits `turn/start`.
2. Codex starts working.
3. Agent-link crashes before recording the returned turn ID.
4. Agent-link restarts.

Blindly retrying might execute the request twice. Never retrying might leave an undelivered request unresolved.

This cannot be solved merely by putting an `id` in your envelope. The recipient must either support an appropriate idempotency mechanism, or the adapter must reconcile the uncertain submission.

For ambiguous cases, retain `delivery_unknown`, inspect available native state, and avoid automatically repeating potentially side-effecting work.

I would promise **durable acceptance and explicit uncertainty**, not “exactly-once execution.”

### Keep the storage model small

You need message records, delivery attempts, native turn/request mappings, and terminal outcomes. You do not need a general event-sourcing framework.

Also specify expiry, queue limits by both count and bytes, and behavior when the target exits. A reply should remain associated with the original endpoint—not be redirected to a newer session with a similar name.

---

## 7. Tighten busy-session handling and output attribution

The overview sensibly queues Codex messages while busy, with optional steering, and queues Grok messages until its current prompt returns. design-overview

There are several additional cases to specify.

### A per-session queue does not eliminate races with the human

Agent-link can observe “idle,” then the human can submit a prompt before the bridge submits its own request.

Use the native submission result as authoritative. On a busy/conflict outcome, retain or requeue the message. Do not silently convert it into a steer.

For the first version, **I would remove sender-requested steering** and use `when_idle` only. Add steering later with recipient-side opt-in and separate output-attribution rules. Codex’s steer operation explicitly targets an expected active turn and does not accept the same turn-level overrides as starting a turn. [OpenAI Developers](https://developers.openai.com/codex/app-server)

### Asynchronous `send` does not automatically prevent deadlock

A can send a request to B, then remain inside an active turn waiting for B’s answer. If replies to A are queued until A finishes, neither side makes useful progress.

For the initial contract, tell requesters to finish/yield their current turn after sending an asynchronous request. Do not implement a long-polling `ask` tool that holds the recipient session busy while the answer is waiting in its queue.

### Silence is not completion

The five-minute watchdog is useful as an alert, but it should not establish that the native turn ended. design-overview

Distinguish transport loss, lack of progress, waiting for approval, and confirmed turn completion. A stalled target can be marked unavailable for further dispatch while recovery proceeds; this should not block unrelated recipients.

If cancellation is requested, confirm the native outcome before starting conflicting work. ACP explicitly allows updates after cancellation is requested and defines a final cancellation response. [Agent Client Protocol](https://agentclientprotocol.com/protocol/prompt-turn)

Finally, maintain an exact mapping:

```text
message_id ↔ native thread/session ↔ native turn/request ↔ response
```

Never collect “the latest final answer from this session” and assume it belongs to the message you sent.

---

## 8. Reuse the Claude adapter carefully—not wholesale

Reusing `pi-claude-link` is a good starting point, but I inspected the proposed reusable file and would harden several behaviors before making it infrastructure.

Its header says it was verified against Claude Code `2.1.224`. The implementation also contains behaviors that are reasonable in a small extension but need stronger ownership and recovery rules in a multi-session daemon. 

| Existing implementation behavior | Modification I recommend |
|---|---|
| Registry entries are written directly. | Use atomic replacement and verify ownership before updating or deleting entries. |
| Socket setup unlinks the supplied path. | Only replace sockets proven to belong to this adapter incarnation. |
| Exact-name lookup selects the first match. | Reject ambiguous names, including exact duplicate names. |
| Socket-write completion resolves the send operation. | Treat this as transport progress—not proof of durable acceptance or model consumption. |
| Registration includes `pid` and `procStart`. | Test real process-lifetime semantics before inventing registry PIDs. |

For the stub spike, I would first test whether a real enrolled launcher/TUI process can anchor each entry. If the protocol requires a distinct live process per peer, use a lightweight helper. **I would not build around fabricated PIDs without evidence that cleanup, identity checks, and PID reuse are handled correctly.**

Also, avoid hard-coding `/tmp/cc-socks/`. Claude now documents an exported messaging-socket path and a possible per-user fallback directory. [Claude](https://code.claude.com/docs/en/cross-session-messaging)

The startup check should therefore combine a tested-version record with capability and health probes. A version warning alone is not enough when an incompatible adapter can misroute messages.

---

## 9. Two alternative ideas worth testing

### A. Claude Channels as an optional managed transport

Claude now has a documented Channels interface for pushing events into an existing session through an MCP server. It supports routing metadata and explicit reply tools. That makes it worth comparing against synthetic peer registration for the **managed** messaging path. [Claude](https://code.claude.com/docs/en/channels?utm_source=chatgpt.com)

The trade-off is important: channel-only integration would not automatically preserve your per-agent native peer-list/`@` experience. Custom channels are also still subject to preview/development loading restrictions, and channel notifications do not themselves provide processing acknowledgments. [Claude](https://code.claude.com/docs/en/channels-reference)

My recommendation is **one comparative spike, not an immediate rewrite**:

- Peer stubs optimize native discovery and messaging UX.
- Channels could simplify explicit metadata and reply handling.

If you retain both, choose one delivery path for each message. Do not deliver through the socket and channel simultaneously.

### B. A single gateway peer as a fallback to many stubs

If per-session Claude stubs prove fragile, register one real peer such as `agent-link`.

Claude sends it a structured message naming the final target; the gateway routes it. Replies identify the originating endpoint in their content.

This loses native per-target discovery convenience, so I would not choose it first given your design goals. But it is a useful fallback: failure of the many-PID registration scheme would not require abandoning the entire bridge.

---

## 10. The minimal interface I would specify

I would keep the model-facing surface small:

```text
list_agents(filters?)
send(to, body, kind, idempotency_key?)
reply(reply_handle, body)
message_status(message_id)
```

The daemon supplies authoritative sender identity and validates reply handles.

An illustrative internal envelope—not a proposed native harness format—would be:

```json
{
  "version": 1,
  "id": "msg_...",
  "conversation_id": "conv_...",
  "in_reply_to": null,
  "kind": "request",
  "from": {
    "endpoint_id": "ep_claude_...",
    "generation": 3
  },
  "to": {
    "endpoint_id": "ep_codex_...",
    "generation": 7
  },
  "delivery": "when_idle",
  "reply_policy": "auto_once",
  "expires_at": "2026-10-14T12:00:00Z",
  "body": "Review the API change and report correctness issues."
}
```

Store native transport IDs and execution mappings alongside the envelope. Keep authorization, remaining budgets, and identity validation broker-owned rather than trusting values generated by a model.

Retain the small payload limit, but define it in UTF-8 bytes. For larger material, prefer an explicitly shared artifact reference rather than quietly truncating a review or diff.

---

## 11. What I would build first—and defer

**First, prove a vertical slice:** native Claude/Pi messaging to an enrolled Codex session, with correct identity, visible delivery, one correlated response, and recovery. Then implement Grok against the same contract, with its leader/permission behavior explicitly tested.

I would make these the acceptance tests:

| Test | Required outcome |
|---|---|
| **Two sessions in the same directory send identical messages concurrently.** | Sender and recipient attribution remain exact. |
| **A bridge-started turn runs while the native TUI is attached.** | It reaches the same conversation and appears in that TUI. |
| **The human submits or interrupts while a peer request is pending.** | No unrelated output is auto-forwarded; no silent retargeting or steering occurs. |
| **A delivered request needs approval.** | It completes, blocks, or declines explicitly; recipient permissions remain unchanged afterward. |
| **The daemon crashes around native submission.** | Recovery does not blindly duplicate execution. |
| **Two requests and an explicit reply overlap.** | Responses remain correlated; explicit-plus-automatic forwarding does not duplicate the answer. |
| **A target closes or is replaced.** | Queued messages do not go to its namesake replacement. |
| **A reply chain crosses native and managed paths.** | The system accurately reports where budgets and correlation are enforceable. |

I would defer cross-machine transport, broadcast, rooms, multi-agent task scheduling, automatic reviewer selection, and generic workflow orchestration. None is necessary to establish reliable live-session messaging.

### Bottom line

**Keep the daemon, adapters, native TUIs, and stub-based UX. Modify the identity and request/reply contracts. Remove universal auto-reply and unrestricted sender-controlled steering from the first version. Add durable acceptance, permission preservation, and explicit uncertain-delivery handling.**

The best version of this project is not a larger agent framework. It is a small messaging system that can reliably answer:

> **Who sent this, which exact conversation received it, what response belongs to it, and what happened when delivery failed?**

Once those answers are dependable, the existing design becomes a strong basis for agent-to-agent collaboration.