# Spike clients (throwaway)

Reference code from the 2026-10-13 feasibility spikes and the 2026-10-14 design spikes. Not part of any build; kept to show the exact
wire calls that worked. See [`../docs/findings-2026-10-13.md`](../docs/findings-2026-10-13.md) and [`../docs/findings-2026-10-14.md`](../docs/findings-2026-10-14.md).

| File | Talks to | Needs |
|---|---|---|
| `codex_client.py` | Codex app-server daemon (WebSocket over `~/.codex/app-server-control/app-server-control.sock`) | `codex app-server daemon start`, and a TUI started with `codex --remote unix://` |
| `codex_link_spike.py` | Codex daemon (2026-10-14, spikes 1–3): creates a thread with a dynamic `send` tool, logs approvals and tool calls | `codex app-server daemon start`; TUI via `codex resume <thread> --remote unix://` after one turn |
| `grok_link_spike.py` | Grok leader over ACP (2026-10-14, spike 4): `session/load` with a per-session MCP server | a TUI started with `grok --leader --leader-socket <sock>` |
| `stub_spike.py` | Claude registry + Codex daemon (2026-10-14, spikes 5–6): two Claude-peer stubs forwarding to a Codex thread | the Codex daemon and a thread id; **relays every answer, so it loops with Pi — don't leave it running** |
| `probe_mcp.py` | stdio MCP server that logs which process started it (spikes 3–4) | started from an MCP config |
| `grok_client.py` | Grok leader via `grok agent --leader stdio` (ACP) | a TUI started with `grok --leader --leader-socket <sock>` |

```bash
python3 -I codex_client.py list
python3 -I codex_client.py send <threadId> "text"
SPIKE_CWD=<tui cwd> python3 -I grok_client.py <leader.sock> <sessionId> "text"
```

Codex protocol schema for the installed version (not stored here, 5.5 MB):
`codex app-server generate-json-schema --experimental --out <dir>`.
