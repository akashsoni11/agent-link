# agent-link design overview (proposed, revision 3, 2026-10-14)

How Claude Code, Codex, Grok and Pi sessions will message each other once agent-link is built. This
is the target design the spec will formalise; nothing here is built yet. Evidence for each
mechanism is in [`findings-2026-10-13.md`](findings-2026-10-13.md) and
[`findings-2026-10-14.md`](findings-2026-10-14.md).

Revision 2 folded in the review in [`suggestions/file-1.md`](suggestions/file-1.md) (see
[Review disposition](#review-disposition)). Revision 3 records the results of the six design spikes
(see [Spike results](#spike-results)); every route below has now been run end to end.

## The idea in one paragraph

Claude Code has a documented cross-session messaging feature
([docs](https://code.claude.com/docs/en/cross-session-messaging), v2.1.224+): every session binds
an inbox socket, other sessions find it with `ListAgents` and write to it with `SendMessage`. Pi
joins that network today through pi-claude-link. agent-link adds Codex and Grok to the same
network: one background process, **agent-linkd**, registers a stand-in Claude peer (a **stub**) for
every *enrolled* Codex and Grok session and translates between Claude's messaging and each agent's
own control protocol (Codex app-server, Grok ACP). agent-linkd owns identities, message state and
delivery; Claude's peer registry is only how Claude and Pi *see* those identities. Nobody's TUI is
wrapped or typed into.

## The big picture

```mermaid
flowchart TB
    subgraph top["Agents that already speak Claude's messaging"]
        CL["Claude Code TUI"]
        PI["Pi TUI + pi-claude-link"]
    end

    REG[("Claude peer registry + inbox sockets<br/>claude entries, pi entries,<br/>stubs for enrolled codex + grok")]

    subgraph linkd["agent-linkd (one per machine)"]
        direction TB
        ACL["Claude-protocol adapter<br/>serves the stubs"]
        RT["Router<br/>identity, reply rules, budgets"]
        DB[("Mailbox + directory<br/>SQLite")]
        MCP["MCP endpoint<br/>for Grok"]
        ACX["Codex adapter"]
        AGK["Grok adapter"]
        ACL <--> RT
        RT <--> DB
        MCP --> RT
        RT <--> ACX
        RT <--> AGK
    end

    subgraph bottom["Agents reached through their own control protocol"]
        CXD["Codex app-server daemon"]
        GKL["Grok leader"]
        CX["Codex TUI<br/>started by agent-link codex"]
        GK["Grok TUI<br/>started by agent-link grok"]
        CXD <--> CX
        GKL <--> GK
    end

    CL <-->|"SendMessage"| REG
    PI <-->|"claude-link tool"| REG
    REG <-->|"Claude peer protocol"| ACL
    ACX <-->|"turn/start in, send tool calls out"| CXD
    AGK <-->|"ACP: session/prompt in"| GKL
    GK -.->|"MCP send"| MCP
```

- **Into a session.** One push path per harness, working on idle sessions too: Claude and Pi
  through their inbox socket, Codex through `turn/start` on the app-server daemon, Grok through
  `session/prompt` on the leader.
- **Out of a session.** Claude uses `SendMessage`, Pi its `claude-link` tool; both reach the stubs
  directly. Codex calls a `send` tool that agent-link attaches to its thread as an app-server
  *dynamic tool*, so the call arrives over the same daemon connection, already tagged with the
  calling thread. Grok calls an MCP `send` tool that agent-linkd attaches to that one session.

## The four harnesses side by side

| | Claude Code | Pi | Codex | Grok |
|---|---|---|---|---|
| Appears to others as | its own registry entry | its own registry entry | a stub written by agent-linkd | a stub written by agent-linkd |
| Joins the network | automatically | with pi-claude-link installed | when started by `agent-link codex` | when started by `agent-link grok` |
| Receives by | inbox socket (native) | inbox socket (pi-claude-link) | agent-linkd → `turn/start` | agent-linkd → `session/prompt` |
| Sends by | `SendMessage` | `claude-link` tool | `send` dynamic tool | `send` MCP tool |
| Replies by | `SendMessage` to the stub | `claude-link send` to the stub | `reply` tool, or automatic (see below) | `reply` tool, or automatic |
| When busy | Claude reads it between tool calls | pi-claude-link handles it | queued until idle | queued until idle |

agent-linkd is only involved when Codex or Grok is on at least one end. Claude ↔ Claude and
Claude ↔ Pi stay direct; Pi ↔ Pi should work the same way through pi-claude-link but hasn't been
tried.

## Identity and enrollment

agent-linkd keeps four separate things for every endpoint:

| Concept | Example | Used for |
|---|---|---|
| Endpoint id | `ep_codex_4f2a` | agent-link's stable address; what messages are stored against |
| Native id | Codex thread id, Grok session id, Claude session id | what the adapter actually addresses |
| Generation | `7` | bumped each time the native session is re-attached; a message for generation 7 is never delivered to generation 8 without a check |
| Display name | `codex-agent-link` | what people and models type; never the routing key |

Rules:

- **Enrollment, not discovery, makes a session messageable.** `agent-link codex` and
  `agent-link grok` enroll the session they start. Discovery (Codex `thread/loaded/list`, Grok
  `session/list`) is only used to check that an enrolled session is still alive. A thread that is
  merely loaded in the daemon is not a live, visible TUI and is not enrolled.
- **Names are resolved once, when a message is accepted.** The message is stored against the
  endpoint id and generation. If that session closes and a new one takes the same name, queued
  messages fail for the old endpoint; they are not redirected.
- **Ambiguous names are rejected**, with the candidates listed. Claude already does the same for
  its own sessions.
- **The Claude registry is a projection.** Stub entries are generated from agent-linkd's directory.
  Losing or rewriting a registry entry doesn't lose the identity or its message history.

## Stubs

A stub makes an enrolled Codex or Grok session reachable from Claude and Pi:

1. On enrollment, agent-linkd writes a registry entry in `~/.claude/sessions/` with the display
   name, the session's `cwd`, and an inbox socket path.
2. It listens on that socket and speaks Claude's peer protocol (from pi-claude-link's
   `claude-protocol.ts`, hardened: atomic registry writes, ownership checks before replacing a
   socket or deleting an entry, no first-match name lookup).
3. Socket location follows Claude's own rules: `/tmp/cc-socks/`, or the private per-user
   `/tmp/cc-socks-<uid>` fallback Claude documents. Not hard-coded.
4. When the session ends, agent-linkd removes the entry and socket.

Registry files are named by process id, and entries with a dead pid get deleted: in the spike a
made-up-pid stub worked for about a minute and was then removed. So each stub's entry uses **the pid
of the Codex or Grok TUI it stands for**. That process is alive exactly as long as the session, and
no Claude session can ever use the same pid. agent-linkd serves the socket; the TUI process only
anchors the entry. Fallback if stubs prove fragile: one real peer named `agent-link` that routes on a
target named in the message (loses per-agent `/list-agents` rows, keeps everything else).

Inbound into Claude uses the documented route. Claude's own inbound rules still apply:
`crossSessionInbound` must be `accept` (it is), and a peer message can never approve anything in
the receiving Claude session.

## Who sent it: sender identity

The model never supplies `from`. agent-linkd works it out from the connection the call arrived on,
and rejects the call when it can't.

| Sender | How agent-linkd knows who it is |
|---|---|
| Claude, Pi | the peer frame arrives on a specific stub's socket and names its sender session |
| Codex | the `send` dynamic tool call carries `threadId`, `turnId` and `callId`, on turns agent-linkd started and on turns the human typed |
| Grok | a per-session MCP server, attached through ACP `session/load`, carrying that session's token; other sessions on the same leader can't see it |

With `codex --remote`, the shared daemon starts MCP servers, per thread, from the thread's config;
the TUI's own config doesn't start any. A per-thread MCP server with a token would also work, so it
stays as a fallback, but dynamic tools are simpler. Matching calls by timing or working directory is
not acceptable: two sessions in the same folder sending at the same moment must still be told apart.

Dynamic tools can only be attached when a thread is created, not when it is resumed. So
`agent-link codex` creates the thread through the daemon with the tools attached, runs one short
turn (a new thread has no history file, and the TUI refuses to open it until it does), then opens
the TUI on that thread.

## Messages

### Two kinds

| Kind | Meaning | Does the receiver owe an answer? |
|---|---|---|
| `notification` | "The migration finished." | No. It may still start a turn in the receiver. |
| `request` | "Review this change and report back." | Yes, one answer. |

A message with `in_reply_to` set is an answer. Answers never trigger automatic answers.

### Where the answer comes from

1. **Explicit reply first.** The receiver calls `reply` (Codex, Grok) or `SendMessage` to the stub
   (Claude, Pi). That closes the request.
2. **Automatic answer only in the clean case.** For a request delivered to Codex or Grok,
   agent-linkd forwards the turn's final answer *only if* agent-link started that turn, nobody else
   added input to it, and no explicit reply was sent during it. Otherwise it waits for an explicit
   reply.
3. Every forwarded answer is tied to the exact message id and native turn id. agent-linkd never
   takes "the latest answer from this session" as the answer to a message.

### Answers coming back from Claude and Pi

A native `SendMessage` carries no reply id. When Claude answers a stub, agent-linkd links it to
the oldest open request from that stub to that Claude session. With several requests open between
the same pair this is best-effort, and the design says so rather than claiming exact correlation on
that leg.

Pi needs one more rule. pi-claude-link sends Pi's final answer back for *every* message it
receives, answers included. In the spike that produced a loop: Codex answered Pi, Pi replied
"Received", which started a new Codex turn, whose answer went back to Pi, and so on. So a message
from a peer that arrives after agent-linkd delivered that peer an *answer* is treated as a
notification: it is delivered, but its turn's answer is not forwarded back.

### Stopping runaway conversations

Several layers, none of them relied on alone:

- Claude's own throttling on every Claude leg: per-sender rate limits, identical repeats dropped,
  at most 50 queued.
- A budget per pair of endpoints (default: 20 messages per 10 minutes), counted by agent-linkd.
- A hop counter on messages it can correlate (default limit 6). Secondary only, because native
  replies can reset it.
- A pause switch: `agent-link pause` stops all delivery until resumed.

### The envelope

Stored by agent-linkd; native formats are untouched.

| Field | Purpose |
|---|---|
| `id` | unique per message |
| `conversation_id` | groups a request with its answers |
| `in_reply_to` | the message this answers, if any |
| `kind` | `notification` or `request` |
| `from`, `to` | endpoint id + generation, filled in by agent-linkd |
| `hop` | as above |
| `expires_at` | queued messages past this fail instead of delivering late |
| `body` | text, capped at 16 KiB of UTF-8; larger material goes in a file and the message points to it |

The receiver sees the body inside a short frame that says it is a message from another agent, not
from the user, who sent it, and how to reply. The frame is context for the model; it is not what
enforces permissions.

## Delivery

- **Only when idle.** A message for a busy Codex or Grok session waits in its queue. No steering
  into a running turn in version 1.
- **The native result is the truth.** agent-linkd may think a session is idle and the human types
  first. If `turn/start` or `session/prompt` reports busy, the message goes back in the queue.
- **Accepted means stored.** `send` returns `accepted` once the message is written to the SQLite
  mailbox. That says nothing about whether the receiver has read it.
- **Four delivery states:** `queued`, `delivered` (native submission confirmed), `failed` (with a
  reason: expired, endpoint gone, refused, budget), `unknown`.
- **`unknown` is never retried blindly.** If agent-linkd crashes between submitting a turn and
  recording the result, it checks the native state on restart. If it still can't tell, the message
  stays `unknown` and the sender is told, rather than risking the same request running twice.
- **Silence is not completion.** A turn silent for 5 minutes is marked stalled and the sender is
  told; the session gets no further deliveries until it is confirmed idle again. Other sessions are
  unaffected.
- **Don't wait inside a turn.** `send` is asynchronous. A model that sends a request should finish
  its turn; the answer arrives as a new turn. There is no blocking `ask`.

## Permissions and approvals

- **agent-link never changes a session's permissions.** It passes no approval-policy or sandbox
  overrides on `turn/start`: Codex keeps those overrides for later turns too, so a one-off override
  would silently change the human's session.
- **Approvals stay with the human.** Codex sends approval requests to every client on the thread:
  agent-linkd and the TUI both get them, the TUI shows its normal prompt, the first answer wins and
  the rest are told it's resolved. So on a delivered turn you approve or decline in the TUI as usual.
  agent-linkd never answers an approval while a TUI is attached, and never answers one for a turn it
  didn't start (it receives those too). If an approval stays pending, the sender is told the
  message is waiting on approval.
- **A message is never consent.** Claude enforces this natively; agent-link keeps the same rule for
  Codex and Grok.
- **Grok constraint:** Grok refuses leader mode when a sandbox profile is set (confirmed in the
  1.0.52 binary). A Grok session on the network therefore runs without a sandbox profile; its
  `permission_mode` still applies.

## Message flows

### Claude → Codex (Pi → Codex is identical)

```mermaid
sequenceDiagram
    autonumber
    participant C as Claude TUI
    participant S as Stub codex-agent-link
    participant L as agent-linkd
    participant D as Codex app-server daemon
    participant X as Codex TUI
    C->>S: SendMessage, a request
    S->>L: frame names the sending Claude session
    L->>L: resolve endpoint, store as queued, check pair budget
    L-->>S: accepted
    Note over L: waits while Codex is busy
    L->>D: turn/start with the framed message, no overrides
    D-->>L: turn id, message marked delivered
    D-->>X: TUI shows the message and the answer live
    alt Codex calls the reply tool
        X->>D: reply tool call
        D->>L: item/tool/call with threadId and turnId
    else clean turn ends with no explicit reply
        D-->>L: final agentMessage for that turn id, then turn/completed
    end
    L->>C: answer sent to Claude's inbox, from codex-agent-link
    Note over C: arrives as a new message in Claude's session
```

### Codex → Grok

```mermaid
sequenceDiagram
    autonumber
    participant X as Codex TUI
    participant D as Codex app-server daemon
    participant L as agent-linkd
    participant G as Grok leader
    participant T as Grok TUI
    X->>D: send tool call to grok-api
    D->>L: item/tool/call with threadId, so the sender is known
    L->>L: store as queued
    L-->>D: tool result, accepted with message id
    Note over X: Codex finishes its own turn
    L->>G: session/prompt with the framed message
    G-->>T: TUI shows the message and the answer live
    G-->>L: agent_message_chunk updates, then stopReason end_turn
    L->>D: turn/start with Grok's answer, once Codex is idle
    D-->>X: answer appears as a new turn
```

### Every direction

| From ↓ / To → | Claude | Pi | Codex | Grok |
|---|---|---|---|---|
| **Claude** | native | pi-claude-link | `SendMessage` → stub → `turn/start` | `SendMessage` → stub → `session/prompt` |
| **Pi** | pi-claude-link | pi-claude-link | `claude-link send` → stub → `turn/start` | `claude-link send` → stub → `session/prompt` |
| **Codex** | `send` tool → Claude inbox | `send` tool → Pi inbox | `send` tool → `turn/start` | `send` tool → `session/prompt` |
| **Grok** | `send` tool → Claude inbox | `send` tool → Pi inbox | `send` tool → `turn/start` | `send` tool → `session/prompt` |

## Tools the models see

Codex and Grok get four tools; Claude and Pi keep their native ones.

| Tool | Does |
|---|---|
| `list_agents(filter?)` | enrolled and native peers with display names |
| `send(to, body, kind)` | stores a message, returns `accepted` and its id |
| `reply(message_id, body)` | answers a specific request; checked against the caller |
| `message_status(message_id)` | its delivery state |

## Inside agent-linkd

| Part | Job |
|---|---|
| Directory (SQLite) | endpoints, generations, native ids, display names, enrollment; writes and removes stubs |
| Mailbox (SQLite) | messages, delivery attempts, native turn ids, outcomes |
| Router | resolves names, applies budgets and hop limit, owns per-endpoint queues and the reply rules |
| Claude-protocol adapter | serves stub sockets; writes to Claude and Pi inboxes |
| Codex adapter | one connection to the shared daemon: `thread/start` with dynamic tools, `turn/start`, tool-call requests, approval requests, turn events |
| Grok adapter | `grok agent --leader stdio`: `session/load`, `session/prompt`, updates |
| MCP endpoint | `send`, `reply`, `list_agents`, `message_status` for Grok |

Reliability rules: redo the protocol handshake after every reconnect, never drop a daemon or leader
request it doesn't recognise, and check Claude, Codex and Grok versions plus capabilities at startup.
If agent-linkd is down, a Codex `send` call waits (it doesn't fail) and the daemon re-delivers it
when agent-linkd reconnects. So agent-linkd runs under launchd with automatic restart, and treats
a re-delivered call with a known `callId` as already handled.

## Launching

| What | How |
|---|---|
| agent-linkd | a launchd agent with automatic restart; one per user |
| Claude Code | unchanged; `crossSessionInbound: "accept"` (already set) |
| Pi | unchanged, with pi-claude-link installed |
| Codex | `agent-link codex`: starts the daemon if needed, creates the thread with the dynamic tools, runs one short setup turn, enrolls it, opens `codex resume <thread> --remote unix://`. Usable as a Superset agent preset. |
| Grok | `agent-link grok`: ensures `[cli] use_leader = true` and no sandbox profile, starts `grok`, enrolls the session. The TUI owns its leader; agent-linkd only connects as a client. |

A Codex or Grok session started any other way still works, but isn't on the network.

## Acceptance tests

Taken from the review; these become requirements.

| Scenario | Must hold |
|---|---|
| Two sessions in the same folder send identical messages at once | sender and receiver attribution stay exact |
| A delivered turn runs while the TUI is attached | it reaches the same conversation and shows in that TUI |
| The human types or interrupts while a peer request is pending | no unrelated output is forwarded; nothing is retargeted or steered |
| A delivered request needs approval | it completes, or is refused or declined explicitly; the session's permissions are unchanged afterwards |
| agent-linkd crashes around a submission | the request is not run twice blindly |
| Two requests and an explicit reply overlap | answers stay matched; no duplicate from explicit plus automatic |
| A target closes and a new one takes its name | queued messages don't go to the newcomer |
| A reply chain crosses Claude and Codex legs | the system reports honestly where correlation and budgets are enforced |

Deferred: cross-machine messaging, broadcast and rooms, task scheduling, steering into running
turns, Claude Channels.

## Spike results

All six spikes ran on 2026-10-14; details in [`findings-2026-10-14.md`](findings-2026-10-14.md).

| # | Question | Result |
|---|---|---|
| 1 | Who gets Codex approval requests on a delivered turn | every client on the thread; the human answers in the TUI as usual |
| 2 | Codex `send` as a dynamic tool | works on agent-linkd's and the human's turns, after an agent-linkd restart, and re-delivers calls made while agent-linkd was down |
| 3 | MCP servers under `codex --remote` | started by the daemon per thread from thread config; TUI config ignored |
| 4 | Per-session Grok MCP | works; owned by the leader, invisible to other sessions, usable on the human's turns |
| 5 | Stub registration | entries need a real live pid; made-up pids get deleted. Use the TUI's pid |
| 6 | Pi → stub → Codex | works both ways; Pi's automatic replies loop unless answers-to-answers are treated as notifications |

Still untested, for the build: a stub entry anchored on the TUI's pid (rather than the stub
process's own), and a cheaper way than a setup turn to make a new Codex thread openable.

## Review disposition

How each point in [`suggestions/file-1.md`](suggestions/file-1.md) was handled.

| Suggestion | Decision |
|---|---|
| Separate endpoint id, native id, generation, display name | adopted |
| Enrollment, not discovery, makes a session messageable | adopted |
| Claude registry as a projection | adopted |
| Deterministic sender identity, reject when unknown | adopted |
| Codex dynamic tools instead of MCP | adopted for Codex, with the catch that tools attach only at thread creation (so the launcher creates the thread) |
| Separate notification / request / response kinds and a reply-policy field | simplified to two kinds; `in_reply_to` marks answers; one fixed reply rule |
| Hop limit can't be enforced across native replies | adopted; hop limit is secondary, pair budgets and a pause switch added, and Claude's own throttling noted |
| Don't use never-ask overrides on delivered turns | adopted; confirmed that Codex keeps turn overrides for later turns |
| Answer every server request, including user input and elicitation | adopted |
| Grok leader mode refused with a sandbox profile | adopted; confirmed in the binary |
| Durable mailbox with precise "accepted" | adopted with four delivery states instead of about ten |
| No sender-requested steering in version 1 | adopted |
| Silence is not completion; exact message-to-turn mapping | adopted |
| Harden pi-claude-link code; don't hard-code `/tmp/cc-socks` | adopted; Claude documents `/tmp/cc-socks-<uid>` as its fallback |
| Comparative spike of Claude Channels | declined for now; agent-bridge already showed its costs, and Claude's messaging is now documented |
| Single gateway peer as fallback | adopted as fallback |
| Acceptance tests and deferred list | adopted |
