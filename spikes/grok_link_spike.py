# THROWAWAY spike (2026-10-14, spike 4): stand-in agent-linkd for Grok over ACP (`grok agent --leader stdio`).
# Tests whether session/load with `mcpServers` attaches a per-session MCP server to a live leader-mode session.
# Commands appended to <run>/cmds:  list | load <sessionId> | prompt <text> | quit
# Usage: python3 -I grok_link_spike.py <run-dir> <leader.sock> <session-cwd> <probe_mcp.py>
import json, os, subprocess, sys, threading, time

RUN, SOCK, CWD, PROBE = sys.argv[1:5]
os.makedirs(RUN, exist_ok=True)
LOG, CMDS = os.path.join(RUN, "bridge.log"), os.path.join(RUN, "cmds"); open(CMDS, "a").close()

def log(kind, **kw):
    rec = {"t": time.strftime("%H:%M:%S"), "kind": kind, **kw}
    with open(LOG, "a") as f: f.write(json.dumps(rec) + "\n")
    print(json.dumps(rec)[:500], flush=True)

proc = subprocess.Popen(["grok", "agent", "--leader", "stdio", "--leader-socket", SOCK],
                        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=open(os.path.join(RUN, "grok-stdio.err"), "w"),
                        text=True, bufsize=1, cwd=CWD)
responses, _id, wlock = {}, 0, threading.Lock()
def send(obj):
    with wlock: proc.stdin.write(json.dumps(obj) + "\n"); proc.stdin.flush()

chunks = []
def reader():
    for line in proc.stdout:
        line = line.strip()
        if not line: continue
        try: m = json.loads(line)
        except Exception: log("raw", line=line[:300]); continue
        if "method" in m and "id" in m:
            log("AGENT_REQUEST", method=m["method"], params=json.dumps(m.get("params"))[:600])
            if m["method"] == "session/request_permission":
                send({"jsonrpc": "2.0", "id": m["id"], "result": {"outcome": {"outcome": "cancelled"}}})
            else:
                send({"jsonrpc": "2.0", "id": m["id"], "error": {"code": -32601, "message": "not supported by spike"}})
        elif m.get("method") == "session/update":
            u = m["params"].get("update", {}); kind = u.get("sessionUpdate")
            if kind == "agent_message_chunk": chunks.append(u.get("content", {}).get("text", ""))
            elif kind in ("tool_call", "tool_call_update"):
                log("tool", update=json.dumps(u)[:400])
            elif kind not in ("agent_thought_chunk", "user_message_chunk", "usage_update"):
                log("update", ukind=kind, update=json.dumps(u)[:200])
        elif "method" in m:
            log("note", method=m["method"], params=json.dumps(m.get("params"))[:300])
        else:
            responses[m.get("id")] = m
    log("stdio_closed")
threading.Thread(target=reader, daemon=True).start()

def call(method, params, timeout=120):
    global _id
    _id += 1; rid = _id
    send({"jsonrpc": "2.0", "id": rid, "method": method, "params": params})
    end = time.time() + timeout
    while time.time() < end:
        if rid in responses:
            r = responses.pop(rid)
            if "error" in r: raise RuntimeError(f"{method}: {json.dumps(r['error'])[:400]}")
            return r.get("result")
        time.sleep(0.1)
    raise TimeoutError(method)

r = call("initialize", {"protocolVersion": 1, "clientCapabilities": {"fs": {"readTextFile": False, "writeTextFile": False}, "terminal": False},
                        "clientInfo": {"name": "agent-link-spike", "version": "0.0.1"}})
log("initialized", result=json.dumps(r)[:600])

sid, pos = None, 0
while True:
    time.sleep(0.5)
    with open(CMDS) as f: f.seek(pos); lines = f.readlines(); pos = f.tell()
    for line in lines:
        cmd, _, arg = line.strip().partition(" ")
        try:
            if cmd == "list":
                log("sessions", result=json.dumps(call("session/list", {"cwd": CWD}))[:1500])
            elif cmd == "load":
                sid = arg
                mcp = [{"name": "probe_grok", "command": "python3", "args": ["-I", PROBE, "probe_grok", os.path.join(RUN, "probe.log")], "env": []}]
                log("loaded", result=json.dumps(call("session/load", {"sessionId": sid, "cwd": CWD, "mcpServers": mcp}))[:600])
            elif cmd == "prompt":
                chunks.clear()
                r = call("session/prompt", {"sessionId": sid, "prompt": [{"type": "text", "text": arg}]}, timeout=300)
                log("prompt_done", stopReason=r.get("stopReason"), reply="".join(chunks)[:600])
            elif cmd == "quit":
                log("quit"); proc.terminate(); os._exit(0)
        except Exception as e: log("cmd_error", cmd=line.strip()[:80], error=str(e))
