# agent-link

Goal: let Claude Code, Codex, Grok and Pi sessions message each other directly, the way
[pi-claude-link](https://github.com/alonw0/pi-claude-link) does for Pi and Claude, while each agent
stays a visible TUI (usually a Superset pane).

**Status: design at revision 4, nothing built.** The next step is a spec (`/spec:new`);
building the bridge is architectural work. agent-linkd will be TypeScript on Node with a SQLite
mailbox.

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
