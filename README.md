# agent-link

Goal: let Claude Code, Codex and Grok sessions message each other directly, the way
[pi-claude-link](https://github.com/alonw0/pi-claude-link) does for Pi and Claude, while each agent
stays a visible TUI (usually a Superset pane).

**Status: feasibility proven, nothing built.** The next step is a spec (`/spec:new`); building the
bridge is architectural work.

| Piece | Status |
|---|---|
| Outside process ↔ Claude via Claude's native peer protocol | ✅ proven (pi-claude-link) |
| Outside process → visible Codex TUI, reply returned | ✅ proven (app-server daemon) |
| Outside process → visible Grok TUI, reply returned | ✅ proven (leader + ACP) |
| Codex / Grok starting a message (MCP `send` tool) | ⏳ not tested |

## Layout

| Path | What |
|---|---|
| [`docs/findings-2026-10-13.md`](docs/findings-2026-10-13.md) | What was done, results, protocol details, open questions, security constraints |
| [`spikes/`](spikes/) | Throwaway clients that proved the Codex and Grok halves |
| [`research/`](research/) | Background research (ChatGPT, 2026-10-11): pi-claude-link vs agmsg, native socket options |

Related: `~/Projects/mac-setup/harness/pi/claude-link.md` (pi-claude-link install and review),
`~/Projects/exploration-related/github-repos/pi-claude-link` (source, incl. `claude-protocol.ts`).
