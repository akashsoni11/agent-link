# agent-link

Goal: let Claude Code, Codex, Grok and Pi sessions message each other directly, the way
[pi-claude-link](https://github.com/alonw0/pi-claude-link) does for Pi and Claude, while each agent
stays a visible TUI (usually a Superset pane).

**Status: design spiked end to end, nothing built.** The next step is a spec (`/spec:new`);
building the bridge is architectural work.

| Piece | Status |
|---|---|
| Outside process ↔ Claude via Claude's native peer protocol | ✅ proven (pi-claude-link) |
| Outside process → visible Codex TUI, reply returned | ✅ proven (app-server daemon) |
| Outside process → visible Grok TUI, reply returned | ✅ proven (leader + ACP) |
| Codex starting a message (`send` dynamic tool, sender known) | ✅ proven (2026-10-14) |
| Grok starting a message (per-session MCP `send` tool) | ✅ proven (2026-10-14) |
| Claude → stub → Codex → reply to Claude | ✅ proven (2026-10-14) |
| Pi → stub → Codex → reply to Pi | ✅ proven (2026-10-14) |

## Layout

| Path | What |
|---|---|
| [`docs/design-overview.md`](docs/design-overview.md) | Proposed design: how Claude, Pi, Codex and Grok reach each other through agent-linkd (diagrams, flows, message rules, spike results) |
| [`docs/findings-2026-10-14.md`](docs/findings-2026-10-14.md) | Design spikes 1–6: approvals, Codex dynamic tools, MCP under `--remote`, Grok per-session MCP, stubs, Pi |
| [`docs/findings-2026-10-13.md`](docs/findings-2026-10-13.md) | Feasibility spikes: protocol details, open questions, security constraints |
| [`docs/suggestions/`](docs/suggestions/) | External review of design revision 1 (folded into revision 2) |
| [`spikes/`](spikes/) | Throwaway clients and stand-in bridges from both spike rounds |
| [`research/`](research/) | Background research (ChatGPT, 2026-10-11): pi-claude-link vs agmsg, native socket options |

Related: `~/Projects/mac-setup/harness/pi/claude-link.md` (pi-claude-link install and review),
`~/Projects/exploration-related/github-repos/pi-claude-link` (source, incl. `claude-protocol.ts`).
