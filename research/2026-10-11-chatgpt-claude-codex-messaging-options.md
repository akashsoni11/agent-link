---
title: "Claude Codex Messaging Options"
source: "chatgpt"
url: "https://chatgpt.com/c/6ac98b75-cb40-83ee-8b65-cc7c3264c304"
exported_at: "2026-10-11T16:50:46.502Z"
---

# Claude Codex Messaging Options

## User

is there something like this [https://github.com/alonw0/pi-claude-link](https://github.com/alonw0/pi-claude-link) for claude and codex

so that they can message each other ?

## Assistant

**Yes! There are several open-source projects that allow Claude Code and OpenAI Codex CLI to message each other directly**, including existing running sessions.

I found three particularly relevant options. One is almost exactly what you're looking for with `pi-claude-link`.

## Best options

1. [fujibee/agmsg](https://github.com/fujibee/agmsg)

Best starting pointTwo-way messaging across Claude Code, Codex, Pi alternatives, Gemini and other agents. Uses local SQLite, supports named agents, and provides real-time delivery modes.

**2. [whooperlove/cross-agent_mcp](https://github.com/whooperlove/cross-agent_mcp)**

Particularly interesting because it explicitly targets **existing Claude Code and Codex sessions**, preserving their conversation context. Uses an MCP relay with session discovery and resumption.

**3. [raysonmeng/agent-bridge](https://github.com/raysonmeng/agent-bridge)**

A dedicated Claude ↔ Codex bridge using Codex's app-server protocol and MCP notifications, including bidirectional messaging and mechanisms to avoid message loops.

These projects use different delivery mechanisms, which matters because your goal is not simply asking Claude to launch Codex. You want one live agent to contact another live agent and receive a reply without manual copying. ![image](https://www.google.com/s2/favicons?domain=https://github.com&sz=32)GitHub+2

## How they compare to pi-claude-link

| Feature | agmsg | cross-agent_mcp | agent-bridge |
| --- | --- | --- | --- |
| Claude ↔ Codex | Yes | Yes | Yes |
| Bidirectional | Yes | Yes | Yes |
| Existing session support | Yes, with configured delivery | Yes, explicit session targeting | Yes, within bridged sessions |
| Automatic incoming messages | Monitor or turn hooks | MCP relay and injection | MCP notifications |
| Multi-agent expansion | Strong | Claude, Codex, Grok | Primarily Claude + Codex |
| Setup complexity | Low–medium | Medium–high | Medium |

One important distinction: `agmsg` requires its Codex monitor bridge for real-time injection into the current thread. Its simpler turn mode checks messages between turns, which is not the same as immediately interrupting an idle Codex session. ![image](https://www.google.com/s2/favicons?domain=https://github.com&sz=32)GitHub+2

## Trying agmsg

On your Mac Studio:

```bash
npx agmsg
```

Restart Claude Code and Codex, then:

```plaintext
Claude Code: /agmsg
Codex:       $agmsg
```

Join both to the same team, assign names such as `architect` and `reviewer`, and ask Claude:

> Send reviewer a message asking it to review the current implementation.

The project documents this workflow directly. ![image](https://www.google.com/s2/favicons?domain=https://github.com&sz=32)GitHub

## Which would I choose?

For your specific workflow, where you already run multiple CLI agents in separate terminals:

**I'd test `agmsg` first**, because it's the simplest general messaging layer and supports more than just Claude and Codex.

But **`cross-agent_mcp` is worth investigating closely** if your priority is addressing an exact existing Codex session, maintaining both agents' conversation histories, and delivering replies automatically. Its author explicitly documents that scenario, although it's a much smaller project and I'd validate its behavior before relying on it.

One final caveat: none of these should be assumed to integrate with Claude Code's native `/list-agents` discovery or `@`-mention autocomplete the same way `pi-claude-link` does. The messaging capability is confirmed; identical native UI integration is not.

Sources: [agmsg](https://github.com/fujibee/agmsg) · [cross-agent_mcp](https://github.com/whooperlove/cross-agent_mcp) · [agent-bridge](https://github.com/raysonmeng/agent-bridge)

## User

help me understand the difference between `pi-claude-link` and agmsg technically

how they are different when two harness claude and codex, or say claude and pi are communicating

underneath how it is doing

## Assistant

The biggest difference between [pi-claude-link](https://github.com/alonw0/pi-claude-link) and [agmsg](https://github.com/fujibee/agmsg) is **where the communication happens and how messages enter the receiving agent's context**.

- **pi-claude-link:** Makes Pi impersonate a native Claude Code messaging peer. It communicates directly using Claude Code's Unix socket protocol.
- **agmsg:** Creates an independent messaging system backed by SQLite. Claude, Codex, and other agents use adapters to read messages and deliver them into their sessions.
Neither requires sending messages through a cloud messaging service for ordinary local communication.

## 1. The architecture, side by side

pi-claude-link — direct peer communication

![image](data:image/svg+xml;charset=utf-8,%3Csvg%20font-family%3D%22-apple-system-body%2C%20ui-sans-serif%2C%20-apple-system%2C%20system-ui%2C%20%26quot%3BSegoe%20UI%26quot%3B%2C%20Helvetica%2C%20%26quot%3BApple%20Color%20Emoji%26quot%3B%2C%20Arial%2C%20sans-serif%2C%20%26quot%3BSegoe%20UI%20Emoji%26quot%3B%2C%20%26quot%3BSegoe%20UI%20Symbol%26quot%3B%22%20font-weight%3D%22400%22%20data-d-component%3D%22svg%22%20fill%3D%22currentColor%22%20style%3D%22color%3Argb(13%2C%2013%2C%2013)%22%20viewBox%3D%220%200%20340%20156%22%20width%3D%22100%25%22%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%3E%3Crect%20x%3D%227%22%20y%3D%2210%22%20width%3D%22130%22%20height%3D%2275%22%20rx%3D%229%22%20fill%3D%22%230D9488%22%20fill-opacity%3D%22.12%22%20stroke%3D%22%230D9488%22%2F%3E%3Ctext%20x%3D%2272%22%20y%3D%2235%22%20font-size%3D%2214%22%20fill%3D%22currentColor%22%20text-anchor%3D%22middle%22%20font-weight%3D%22600%22%3EClaude%20Code%3C%2Ftext%3E%3Ctext%20x%3D%2272%22%20y%3D%2253%22%20font-size%3D%2210%22%20fill%3D%22currentColor%22%20text-anchor%3D%22middle%22%3ENative%20peer%20protocol%3C%2Ftext%3E%3Ctext%20x%3D%2272%22%20y%3D%2269%22%20font-size%3D%2210%22%20fill%3D%22currentColor%22%20text-anchor%3D%22middle%22%3EUnix%20socket%3C%2Ftext%3E%3Crect%20x%3D%22203%22%20y%3D%2210%22%20width%3D%22130%22%20height%3D%2275%22%20rx%3D%229%22%20fill%3D%22%232563EB%22%20fill-opacity%3D%22.12%22%20stroke%3D%22%232563EB%22%2F%3E%3Ctext%20x%3D%22268%22%20y%3D%2235%22%20font-size%3D%2214%22%20fill%3D%22currentColor%22%20text-anchor%3D%22middle%22%20font-weight%3D%22600%22%3EPi%20Harness%3C%2Ftext%3E%3Ctext%20x%3D%22268%22%20y%3D%2253%22%20font-size%3D%2210%22%20fill%3D%22currentColor%22%20text-anchor%3D%22middle%22%3Epi-claude-link%3C%2Ftext%3E%3Ctext%20x%3D%22268%22%20y%3D%2269%22%20font-size%3D%2210%22%20fill%3D%22currentColor%22%20text-anchor%3D%22middle%22%3EExtension%3C%2Ftext%3E%3Cpath%20d%3D%22M139%2041%20H201%20M148%2035%20L139%2041%20L148%2047%20M192%2035%20L201%2041%20L192%2047%22%20fill%3D%22none%22%20stroke%3D%22%230D9488%22%20stroke-width%3D%222%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%2F%3E%3Crect%20x%3D%2255%22%20y%3D%22109%22%20width%3D%22230%22%20height%3D%2232%22%20rx%3D%227%22%20fill%3D%22%2364748B%22%20fill-opacity%3D%22.1%22%20stroke%3D%22%2394A3B8%22%20stroke-dasharray%3D%224%203%22%2F%3E%3Ctext%20x%3D%22170%22%20y%3D%22129%22%20font-size%3D%2211%22%20fill%3D%22currentColor%22%20text-anchor%3D%22middle%22%3EClaude's%20session%20registry%20(discovery)%3C%2Ftext%3E%3Cpath%20d%3D%22M72%2086%20V101%20H130%20V108%20M268%2086%20V101%20H209%20V108%22%20stroke%3D%22%2394A3B8%22%20stroke-dasharray%3D%223%203%22%20fill%3D%22none%22%2F%3E%3C%2Fsvg%3E)Discovery uses the Claude registry; actual messages travel directly between the processes over local sockets.agmsg — shared persistent mailbox

![image](data:image/svg+xml;charset=utf-8,%3Csvg%20font-family%3D%22-apple-system-body%2C%20ui-sans-serif%2C%20-apple-system%2C%20system-ui%2C%20%26quot%3BSegoe%20UI%26quot%3B%2C%20Helvetica%2C%20%26quot%3BApple%20Color%20Emoji%26quot%3B%2C%20Arial%2C%20sans-serif%2C%20%26quot%3BSegoe%20UI%20Emoji%26quot%3B%2C%20%26quot%3BSegoe%20UI%20Symbol%26quot%3B%22%20font-weight%3D%22400%22%20data-d-component%3D%22svg%22%20fill%3D%22currentColor%22%20style%3D%22color%3Argb(13%2C%2013%2C%2013)%22%20viewBox%3D%220%200%20340%20185%22%20width%3D%22100%25%22%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%3E%3Crect%20x%3D%227%22%20y%3D%2210%22%20width%3D%22130%22%20height%3D%2265%22%20rx%3D%229%22%20fill%3D%22%230D9488%22%20fill-opacity%3D%22.12%22%20stroke%3D%22%230D9488%22%2F%3E%3Ctext%20x%3D%2272%22%20y%3D%2235%22%20font-size%3D%2214%22%20fill%3D%22currentColor%22%20text-anchor%3D%22middle%22%20font-weight%3D%22600%22%3EClaude%20Code%3C%2Ftext%3E%3Ctext%20x%3D%2272%22%20y%3D%2254%22%20font-size%3D%2211%22%20fill%3D%22currentColor%22%20text-anchor%3D%22middle%22%3EHooks%20%2F%20Monitor%3C%2Ftext%3E%3Crect%20x%3D%22203%22%20y%3D%2210%22%20width%3D%22130%22%20height%3D%2265%22%20rx%3D%229%22%20fill%3D%22%232563EB%22%20fill-opacity%3D%22.12%22%20stroke%3D%22%232563EB%22%2F%3E%3Ctext%20x%3D%22268%22%20y%3D%2235%22%20font-size%3D%2214%22%20fill%3D%22currentColor%22%20text-anchor%3D%22middle%22%20font-weight%3D%22600%22%3ECodex%3C%2Ftext%3E%3Ctext%20x%3D%22268%22%20y%3D%2254%22%20font-size%3D%2211%22%20fill%3D%22currentColor%22%20text-anchor%3D%22middle%22%3EApp-server%20bridge%3C%2Ftext%3E%3Cpath%20d%3D%22M72%2076%20V114%20M268%2076%20V114%22%20stroke%3D%22%2364748B%22%20stroke-width%3D%222%22%20fill%3D%22none%22%2F%3E%3Cpath%20d%3D%22M67%20106%20L72%20115%20L77%20106%20M263%20106%20L268%20115%20L273%20106%20M67%2084%20L72%2075%20L77%2084%20M263%2084%20L268%2075%20L273%2084%22%20stroke%3D%22%2364748B%22%20stroke-width%3D%222%22%20fill%3D%22none%22%2F%3E%3Crect%20x%3D%2256%22%20y%3D%22116%22%20width%3D%22228%22%20height%3D%2255%22%20rx%3D%229%22%20fill%3D%22%23A16207%22%20fill-opacity%3D%22.11%22%20stroke%3D%22%23CA8A04%22%2F%3E%3Ctext%20x%3D%22170%22%20y%3D%22138%22%20font-size%3D%2214%22%20fill%3D%22currentColor%22%20text-anchor%3D%22middle%22%20font-weight%3D%22600%22%3ESQLite%20message%20store%3C%2Ftext%3E%3Ctext%20x%3D%22170%22%20y%3D%22155%22%20font-size%3D%2211%22%20fill%3D%22currentColor%22%20text-anchor%3D%22middle%22%3ETeams%20%C2%B7%20Inbox%20%C2%B7%20History%3C%2Ftext%3E%3C%2Fsvg%3E)Both harnesses write to and read from shared storage. Delivery mechanisms are different for each harness.This is not simply socket versus SQLite. It is **native protocol interoperability versus an independent communication layer**.

Sources: [pi-claude-link implementation](https://github.com/alonw0/pi-claude-link#how-it-works) and [agmsg architecture](https://github.com/fujibee/agmsg/blob/main/ARCHITECTURE.md). ![image](https://www.google.com/s2/favicons?domain=https://github.com&sz=32)GitHub+1

## 2. How pi-claude-link works internally

Suppose you have Claude Code in terminal A and Pi in terminal B.

When Pi starts, the extension:

1. Locates Claude Code's local socket directory, normally under `/tmp/cc-socks`.
2. Opens its own Unix domain socket, something like `<pid>.sock`.
3. Writes an entry under `~/.claude/sessions/<pid>.json` to register itself.
4. Implements the wire protocol Claude Code expects from another Claude session.
Now Claude's `/list-agents` sees Pi as another peer.

When Claude calls `SendMessage`, the message is sent directly to Pi's socket. The extension strips Claude's cross-session envelope and calls Pi's `pi.sendUserMessage(...)`.

If Pi is idle, this can start a new turn. If Pi is already working, the message can steer the running turn. When Pi completes its turn, an `agent_end` hook sends the response back to Claude.

**The important part:** Pi is actively participating in Claude's existing messaging protocol, rather than implementing a separate inbox that Claude must periodically check.

The protocol is reverse-engineered/internal, however. The project's documented compatibility is Pi 0.80.6 and Claude Code 2.1.224, so changes to Claude's protocol could break the bridge. ![image](https://www.google.com/s2/favicons?domain=https://github.com&sz=32)GitHub

## 3. How agmsg works internally

Let's use Claude Code → Codex as the example.

1. **Claude writes a message.** Its agmsg skill invokes a Bash script such as `send.sh`, which persists a message addressed to the Codex agent in a local SQLite database.
2. **The database stores the communication independently of either agent.** It maintains team identities, unread state, and message history. Its newer storage implementation uses append-only lifecycle events, so sending and reading are represented as separate events.
3. **Codex receives the message using a delivery driver.** It isn't directly listening on a native Claude messaging socket. A Codex-specific mechanism retrieves the message and gets it into Codex's active conversation.
4. **Codex replies.** Its agmsg skill writes the response to the same SQLite store, now addressed to Claude. Claude's delivery mechanism picks it up.
The SQLite store uses WAL mode to allow concurrent readers and writers, and messages remain available after a session ends. That's useful when an agent crashes or you resume a conversation later. ![image](https://www.google.com/s2/favicons?domain=https://github.com&sz=32)GitHub+1

### The important complication: delivering messages into a live harness

Persisting a message is easy. The difficult part is **making an already-running LLM agent notice it and respond without a human sending another prompt**.

agmsg has different solutions depending on the harness.

**Claude Code: Monitor tool**

agmsg uses a `SessionStart` hook and Claude's `Monitor` capability to start a watcher over the SQLite inbox. When a new message is detected, a monitor event reaches the running Claude session. The documentation describes approximately five-second delivery, provided the monitor is active and the session has completed its initial priming turn.

**Codex: app-server bridge**

Codex does not expose the same Monitor tool. For real-time delivery, agmsg intercepts interactive Codex launches with a shell/PATH shim and runs a bridge built on Codex's app-server protocol.

That bridge can turn inbound agmsg messages into new turns on the current Codex thread.

In contrast, `turn` mode checks for messages at a lifecycle boundary. A message can remain unread while Codex sits idle.

This is an important operational difference: **Codex real-time delivery requires changing how Codex is launched.** An already-running ordinary Codex TUI cannot simply be retrofitted with the documented monitor bridge; you must restart it under the shim. The repository also documents orphaned bridge processes when the TUI closes.

Sources: [Codex monitor implementation](https://github.com/fujibee/agmsg/blob/main/docs/codex-monitor-beta.md) and [agmsg delivery modes](https://github.com/fujibee/agmsg#delivery-modes). ![image](https://www.google.com/s2/favicons?domain=https://github.com&sz=32)GitHub+1

## 4. Technical comparison

| Dimension | pi-claude-link | agmsg |
| --- | --- | --- |
| Main abstraction | Native Claude messaging peer | Independent message bus |
| Transport | Unix domain sockets | Local persistent store |
| Discovery | Claude session registry | agmsg team registry |
| Message storage | No independent durable mailbox | SQLite, append-only event history |
| Claude integration | Native SendMessage protocol | Skill, hooks, Monitor |
| Pi integration | In-process Pi extension | Requires a Pi-compatible integration |
| Codex integration | Not provided | Skill + optional app-server bridge |
| Live delivery | Direct socket and Pi event injection | Harness-specific monitor/bridge |
| Message history after exit | No separate durable agmsg-style store | Yes |
| Cross-vendor extensibility | Requires implementing Claude protocol | Pluggable agent drivers |
| Protocol maintenance risk | Claude internal protocol changes | Changes in harness hooks, Monitor or Codex app-server |

One correction to keep in mind: **agmsg's current documented agent-driver catalog does not explicitly list Pi.** You could build a Pi driver or extension for it, but I would not count Pi as natively supported just because the system supports other CLI agents.

## 5. Which architecture is better?

It depends on the communication guarantees you want.

For Claude ↔ Pi messaging, I prefer **pi-claude-link**. It is small, integrates with Claude's existing session discovery, injects messages into Pi in real time, and avoids maintaining an additional communication namespace. Its disadvantage is reliance on Claude's internal protocol.

For Claude ↔ Codex, **agmsg is the more immediately applicable project**, since its Codex integration already exists. But its app-server bridge has more moving parts than pi-claude-link's socket integration.

For a future network of many agents—Claude, Codex, Pi, perhaps multiple instances of each—agmsg has the stronger general architecture because identities, durable messages, terminal placement, delivery mechanisms, and agent-specific integrations are separated.

There is also a useful architectural insight here: these approaches are not mutually exclusive.

You could use a **durable shared mailbox for addressing, storage, history, and acknowledgements**, while using native socket delivery for Claude and Pi, the Codex app-server for Codex, and other extension APIs for additional harnesses.

That gives you native-feeling communication and durable messaging. The tradeoff is that you must carefully handle duplicate delivery, session restarts, message IDs, acknowledgements, and whether an incoming message is allowed to interrupt an active turn.

**Bottom line:** pi-claude-link is a protocol bridge; agmsg is a messaging infrastructure with per-harness delivery drivers. The protocol bridge gives deeper integration where supported. The messaging infrastructure scales more naturally across different harnesses and session lifecycles.

## User

is it possible to build a native socket way between claude and codex ?

## Assistant

**Yes. You can build a Claude Code ↔ Codex bridge that communicates over local Unix domain sockets, much like `pi-claude-link`.** And because Codex is open source, you have more implementation options than you do with Claude Code.

There is one important distinction:

- **Claude Code** already has a peer-to-peer Unix socket messaging protocol that `pi-claude-link` uses.
- **Codex** has an app-server protocol that supports programmatic conversation control, including starting turns and steering active turns. Its recent documentation also describes Unix socket transport.
So the key engineering problem is translating between these two protocols, not creating a new messaging infrastructure.

## What the architecture could look like

![image](data:image/svg+xml;charset=utf-8,%3Csvg%20font-family%3D%22-apple-system-body%2C%20ui-sans-serif%2C%20-apple-system%2C%20system-ui%2C%20%26quot%3BSegoe%20UI%26quot%3B%2C%20Helvetica%2C%20%26quot%3BApple%20Color%20Emoji%26quot%3B%2C%20Arial%2C%20sans-serif%2C%20%26quot%3BSegoe%20UI%20Emoji%26quot%3B%2C%20%26quot%3BSegoe%20UI%20Symbol%26quot%3B%22%20font-weight%3D%22400%22%20data-d-component%3D%22svg%22%20fill%3D%22currentColor%22%20style%3D%22color%3Argb(13%2C%2013%2C%2013)%22%20viewBox%3D%220%200%20340%20250%22%20width%3D%22100%25%22%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%3E%3Crect%20x%3D%226%22%20y%3D%2212%22%20width%3D%22145%22%20height%3D%2258%22%20rx%3D%229%22%20fill%3D%22%230D9488%22%20fill-opacity%3D%22.13%22%20stroke%3D%22%230D9488%22%2F%3E%3Ctext%20x%3D%2278%22%20y%3D%2236%22%20font-size%3D%2214%22%20font-weight%3D%22600%22%20text-anchor%3D%22middle%22%20fill%3D%22currentColor%22%3EClaude%20Code%3C%2Ftext%3E%3Ctext%20x%3D%2278%22%20y%3D%2253%22%20font-size%3D%2210%22%20text-anchor%3D%22middle%22%20fill%3D%22currentColor%22%3ESendMessage%3C%2Ftext%3E%3Crect%20x%3D%22189%22%20y%3D%2212%22%20width%3D%22145%22%20height%3D%2258%22%20rx%3D%229%22%20fill%3D%22%232563EB%22%20fill-opacity%3D%22.13%22%20stroke%3D%22%232563EB%22%2F%3E%3Ctext%20x%3D%22261%22%20y%3D%2236%22%20font-size%3D%2214%22%20font-weight%3D%22600%22%20text-anchor%3D%22middle%22%20fill%3D%22currentColor%22%3ECodex%3C%2Ftext%3E%3Ctext%20x%3D%22261%22%20y%3D%2253%22%20font-size%3D%2210%22%20text-anchor%3D%22middle%22%20fill%3D%22currentColor%22%3EActive%20conversation%3C%2Ftext%3E%3Cpath%20d%3D%22M78%2071%20V91%20H170%20V112%20M261%2071%20V91%20H170%22%20stroke%3D%22currentColor%22%20stroke-opacity%3D%22.5%22%20stroke-width%3D%221.6%22%20fill%3D%22none%22%2F%3E%3Crect%20x%3D%2274%22%20y%3D%22113%22%20width%3D%22192%22%20height%3D%2253%22%20rx%3D%2210%22%20fill%3D%22%23A16207%22%20fill-opacity%3D%22.12%22%20stroke%3D%22%23CA8A04%22%2F%3E%3Ctext%20x%3D%22170%22%20y%3D%22135%22%20font-size%3D%2214%22%20font-weight%3D%22600%22%20text-anchor%3D%22middle%22%20fill%3D%22currentColor%22%3ESocket%20Bridge%3C%2Ftext%3E%3Ctext%20x%3D%22170%22%20y%3D%22151%22%20font-size%3D%2210%22%20text-anchor%3D%22middle%22%20fill%3D%22currentColor%22%3EProtocol%20translation%3C%2Ftext%3E%3Cpath%20d%3D%22M74%20139%20H33%20V188%20H93%20M266%20139%20H307%20V188%20H247%22%20stroke%3D%22currentColor%22%20stroke-opacity%3D%22.55%22%20stroke-width%3D%221.6%22%20fill%3D%22none%22%2F%3E%3Crect%20x%3D%227%22%20y%3D%22190%22%20width%3D%22154%22%20height%3D%2248%22%20rx%3D%228%22%20stroke%3D%22%230D9488%22%20fill%3D%22%230D9488%22%20fill-opacity%3D%22.07%22%2F%3E%3Ctext%20x%3D%2284%22%20y%3D%22209%22%20font-size%3D%2211%22%20font-weight%3D%22600%22%20text-anchor%3D%22middle%22%20fill%3D%22currentColor%22%3EClaude%20peer%20socket%3C%2Ftext%3E%3Ctext%20x%3D%2284%22%20y%3D%22224%22%20font-size%3D%2210%22%20text-anchor%3D%22middle%22%20fill%3D%22currentColor%22%3ERegistry%20%2B%20wire%20protocol%3C%2Ftext%3E%3Crect%20x%3D%22180%22%20y%3D%22190%22%20width%3D%22154%22%20height%3D%2248%22%20rx%3D%228%22%20stroke%3D%22%232563EB%22%20fill%3D%22%232563EB%22%20fill-opacity%3D%22.07%22%2F%3E%3Ctext%20x%3D%22257%22%20y%3D%22209%22%20font-size%3D%2211%22%20font-weight%3D%22600%22%20text-anchor%3D%22middle%22%20fill%3D%22currentColor%22%3ECodex%20app-server%3C%2Ftext%3E%3Ctext%20x%3D%22257%22%20y%3D%22224%22%20font-size%3D%2210%22%20text-anchor%3D%22middle%22%20fill%3D%22currentColor%22%3EJSON-RPC%20%2B%20thread%20APIs%3C%2Ftext%3E%3C%2Fsvg%3E)Conceptual architecture: the bridge exposes Codex as a Claude-compatible peer while controlling Codex through its supported app-server interface.The resulting flow would be:

1. Claude discovers a Codex peer in `/list-agents`.
2. Claude sends a message using its existing `SendMessage` tool.
3. Your bridge receives that message over a Unix socket.
4. The bridge translates it into a Codex `turn/start` or `turn/steer` request.
5. Codex processes the request in its conversation.
6. The bridge receives Codex's response and sends it back through Claude's socket protocol.
No SQLite database, external relay, or cloud message broker is necessary.

The building blocks are documented in [pi-claude-link](https://github.com/alonw0/pi-claude-link) and the [Codex app-server implementation](https://github.com/openai/codex/tree/main/codex-rs/app-server). ![image](https://www.google.com/s2/favicons?domain=https://github.com&sz=32)GitHub+1

## The catch: can you message an already-running Codex TUI?

This is the most important limitation.

There are actually two different architectures you could build.

| Approach | Feasible? | Keep normal Codex TUI? | Complexity |
| --- | --- | --- | --- |
| External socket bridge using Codex app-server | Yes | Not necessarily; requires managed sessions | Medium |
| Native socket receiver added to Codex's Rust codebase | Yes, by modifying Codex | Yes, with a custom Codex build | Medium–high |

### Option A — External bridge, without modifying Codex

You run a small bridge that launches or manages Codex through `codex app-server`.

The bridge maps Claude peer messages to Codex JSON-RPC methods:

```plaintext
Claude SendMessage
    ↓
Unix socket
    ↓
Bridge
    ↓
Codex app-server
    ├── turn/start   (Codex idle)
    └── turn/steer   (Codex busy)
    ↓
Codex response
    ↓
Bridge → Claude socket
```

The limitation is that a separate app-server connection is not automatically attached to whichever ordinary `codex` TUI you already launched in another terminal.

Codex has had explicit feature requests for this sort of TUI session injection. One proposal, `codex inject`, was closed as not planned. ![image](https://www.google.com/s2/favicons?domain=https://github.com&sz=32)GitHub+1

### Option B — Add native peer messaging to Codex itself

This is closer to what you originally imagined.

Because the [Codex CLI](https://github.com/openai/codex) is open source, you can add the equivalent of `pi-claude-link` directly to its Rust runtime.

The implementation would:

1. Register each Codex session in Claude's peer registry.
2. Expose a Unix socket that implements Claude's messaging protocol.
3. Route incoming messages to Codex's internal conversation/event machinery.
4. Expose an agent messaging tool so Codex can initiate messages.
5. Route outgoing messages directly to Claude's sockets and correlate replies to requests.
This would mean Codex appears inside Claude's `/list-agents`, while Codex can also discover and message Claude sessions.

It would need careful handling of busy versus idle turns, trust boundaries, and session cleanup. You would also need to maintain your Codex modifications across upstream releases.

## What I'd build for your setup

I would use a hybrid:

- **Claude-facing side:** Reuse the wire protocol and session registration logic from `pi-claude-link`.
- **Codex-facing side:** Initially use Codex's app-server APIs for message injection and responses.
- **Transport:** Unix domain sockets exclusively, with restrictive filesystem permissions.
- **Session registry:** A small adapter connecting Claude peer IDs to Codex thread IDs.
- **Reliability:** Delivery IDs, acknowledgements, timeout handling, and protection against agents endlessly replying to each other.
Start without patching Codex. Verify native discovery, sending messages, receiving replies, and preserving context in a managed Codex session. Only modify Codex's Rust runtime if preserving the unmodified interactive TUI becomes a hard requirement.

That gives you a practical implementation path without committing immediately to maintaining a Codex fork.

**My conclusion:** A `claude-codex-link` equivalent of `pi-claude-link` is technically feasible. The Claude-compatible socket portion is largely demonstrated by `pi-claude-link`; the difficult remaining piece is integrating that socket into Codex's live conversation lifecycle, particularly for ordinary TUI sessions you didn't launch through the bridge.
