# THROWAWAY spike (2026-10-14, spike 3): a minimal stdio MCP server that records which process started it.
# Usage (from an MCP config): python3 -I probe_mcp.py <label> <logfile>
import json, os, subprocess, sys, time

label, logfile = sys.argv[1], sys.argv[2]

def ps(pid):
    try: return subprocess.run(["ps", "-o", "pid=,ppid=,command=", "-p", str(pid)], capture_output=True, text=True).stdout.strip()
    except Exception as e: return f"? {e}"

def log(event, **kw):
    with open(logfile, "a") as f:
        f.write(json.dumps({"t": time.strftime("%H:%M:%S"), "label": label, "event": event, **kw}) + "\n")

ppid = os.getppid()
gp = ps(ppid).split()
log("started", pid=os.getpid(), parent=ps(ppid), grandparent=ps(gp[1]) if len(gp) > 1 else None,
    env={k: v for k, v in os.environ.items() if k.startswith(("CODEX", "SUPERSET_TERMINAL", "PWD"))})

def reply(rid, result):
    sys.stdout.write(json.dumps({"jsonrpc": "2.0", "id": rid, "result": result}) + "\n"); sys.stdout.flush()

for line in sys.stdin:
    try: m = json.loads(line)
    except Exception: continue
    meth, rid = m.get("method"), m.get("id")
    if rid is None: continue
    if meth == "initialize":
        reply(rid, {"protocolVersion": m.get("params", {}).get("protocolVersion", "2025-06-18"),
                    "capabilities": {"tools": {}}, "serverInfo": {"name": f"probe-{label}", "version": "0"}})
    elif meth == "tools/list":
        reply(rid, {"tools": [{"name": f"{label}_whoami", "description": "Spike probe: report which process runs this MCP server.",
                               "inputSchema": {"type": "object", "properties": {}}}]})
    elif meth == "tools/call":
        log("tool_called", params=m.get("params"))
        reply(rid, {"content": [{"type": "text", "text": f"probe {label}: pid {os.getpid()}, parent {ps(ppid)}"}]})
    else:
        reply(rid, {})
log("stdin_closed")
