# agent-link

Goal: let Claude Code, Codex, Grok and Pi sessions message each other directly, the way
[pi-claude-link](https://github.com/alonw0/pi-claude-link) does for Pi and Claude, while each agent
stays a visible TUI (usually a Superset pane).

**Status: build in progress — routing-core preview, not a working four-harness bridge yet.**
`BRIEF.md` tracks the build lane. The TypeScript/Node core now has a transactional SQLite mailbox,
identity/generation checks, correlated replies, crash-safe submission intent, private local IPC,
a CLI and an official-SDK MCP process. Native discovery/delivery and live acceptance remain pending.

## Try the current slice

Requires Node >=22.13 and npm. From this directory:

```sh
npm ci
npm run demo
```

The demo is **offline**, with a demonstration adapter, not real Codex/Grok/Claude/Pi integration.
It stores a request, submits it, correlates one answer, and prints both delivery records.

The daemon/CLI can also inspect and persist pause state (no native adapters enabled yet):

```sh
npm run build
AGENT_LINK_STATE="$PWD/.build/runtime/manual" node dist/daemon.js
# In another terminal, with the same AGENT_LINK_STATE:
AGENT_LINK_STATE="$PWD/.build/runtime/manual" node dist/cli.js status
```

Use `list`, `trace [message_id]`, `pause`, or `resume` in place of `status`.
Without `AGENT_LINK_STATE`, state is under `~/.local/state/agent-link`.
An existing socket is never unlinked automatically: after an unclean exit, inspect its owner and
verify no daemon is running before removing **your own** stale `tools.sock`. Never remove the mailbox.
SQLite's experimental-feature warning on Node 22 is expected.

Checks are recorded through `~/.claude/build-lane/bin/build-check`; current local tests are not
substitutes for the brief's live `ex1` / lifecycle acceptance.

The mechanisms each route needs have been shown to work on the tested versions; a full router
running every route is acceptance work for the build.

| Piece | Status |
|---|---|
| Outside process ↔ Claude via Claude's native peer protocol | ✅ proven (pi-claude-link) |
| Outside process → visible Codex TUI, reply returned | ✅ proven (app-server daemon) |
| Outside process → visible Grok TUI, reply returned | ✅ proven (leader + ACP) |
| Codex starting a message (config MCP `send` tool, sender in `_meta`) | ✅ checked (2026-10-15); dynamic tools also proven (2026-10-14), kept as fallback |
| Grok starting a message (per-session MCP `send` tool) | ✅ proven (2026-10-14) |
| Claude → stub → Codex → reply to Claude | ✅ proven (2026-10-14) |
| Pi → stub → Codex → reply to Pi | ✅ proven (2026-10-14) |
| Stub anchored on a real pid that lives exactly as long as its session | ❓ untested |
| Telling a live Grok session from an old one | ❓ untested |

## Layout

| Path | What |
|---|---|
| [`docs/design-overview.md`](docs/design-overview.md) | The design (revision 4): how Claude, Pi, Codex and Grok reach each other through agent-linkd; message rules, delivery, permissions, accepted risks, acceptance tests, decisions, review dispositions. The main input to the spec |
| [`docs/diagrams/`](docs/diagrams/) | Architecture and Claude → Codex message-flow diagrams (HTML/SVG, revision 4) |
| [`docs/findings-2026-10-15.md`](docs/findings-2026-10-15.md) | Checks behind the 2026-10-15 decisions: Codex MCP `_meta`, tool pre-approval, the Superset `codex` wrapper, daemon start, thread unload timing, Grok session listing |
| [`docs/findings-2026-10-14.md`](docs/findings-2026-10-14.md) | Design spikes 1–6: approvals, Codex dynamic tools, MCP under `--remote`, Grok per-session MCP, stubs, Pi |
| [`docs/findings-2026-10-13.md`](docs/findings-2026-10-13.md) | Feasibility spikes: protocol details, open questions, security constraints |
| [`docs/suggestions/`](docs/suggestions/) | External reviews: `file-1.md` (of revision 1, folded into revision 2) and `file-2.md` (of revision 3, folded into revision 4) |
| [`spikes/`](spikes/) | Throwaway clients and stand-in bridges from both spike rounds; reference for wire formats only |
| [`research/`](research/) | Background research (ChatGPT, 2026-10-11): pi-claude-link vs agmsg, native socket options |

Related: `~/Projects/mac-setup/harness/pi/claude-link.md` (pi-claude-link install and review),
`~/Projects/exploration-related/github-repos/pi-claude-link` (source, incl. `claude-protocol.ts`).
