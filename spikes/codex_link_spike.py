# THROWAWAY spike (2026-10-14, spikes 1-3): a stand-in agent-linkd connected to the shared Codex daemon.
# - creates a thread with a `agentlink_send` dynamic tool, an asking approval policy, and a probe MCP server
# - logs every notification and server request; answers tool calls; holds approval requests, then declines
# - takes commands appended to <run>/cmds:  turn <text>  |  hold <seconds>  |  quit
# Usage: python3 -I codex_link_spike.py <run-dir> <thread-cwd> <probe_mcp.py>
import json, os, sys, threading, time

RUN, CWD, PROBE = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(RUN, exist_ok=True)
LOG = os.path.join(RUN, "bridge.log"); CMDS = os.path.join(RUN, "cmds"); open(CMDS, "a").close()

def log(kind, **kw):
    rec = {"t": time.strftime("%H:%M:%S"), "kind": kind, **kw}
    with open(LOG, "a") as f: f.write(json.dumps(rec) + "\n")
    print(json.dumps(rec)[:400], flush=True)

# WebSocket-over-Unix-socket plumbing, same as the 2026-10-13 spike client (codex_client.py)
import socket, base64, struct
SOCK = os.path.expanduser("~/.codex/app-server-control/app-server-control.sock")
ws = socket.socket(socket.AF_UNIX); ws.connect(SOCK)
ws.sendall(("GET / HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
            "Sec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\n\r\n" % base64.b64encode(os.urandom(16)).decode()).encode())
buf = b""
while b"\r\n\r\n" not in buf: buf += ws.recv(4096)
buf = buf.split(b"\r\n\r\n", 1)[1]
def _recvn(n):
    global buf
    while len(buf) < n:
        c = ws.recv(65536)
        if not c: raise EOFError
        buf += c
    out, buf = buf[:n], buf[n:]; return out
_wlock = threading.Lock()
def _send_frame(op, payload):
    hdr = bytes([0x80 | op]); n = len(payload)
    hdr += bytes([0x80 | n]) if n < 126 else (bytes([0x80 | 126]) + struct.pack(">H", n) if n < 65536 else bytes([0x80 | 127]) + struct.pack(">Q", n))
    mask = os.urandom(4); ws.sendall(hdr + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(payload)))
def send_json(obj):
    with _wlock: _send_frame(1, json.dumps(obj).encode())

responses, _id, _idlock = {}, 0, threading.Lock()
resolved = set()
HOLD = [30]

def respond(rid, result): send_json({"id": rid, "result": result})

DECLINES = {
    "item/commandExecution/requestApproval": {"decision": "decline"},
    "item/fileChange/requestApproval": {"decision": "decline"},
    "item/permissions/requestApproval": {"permissions": {}, "scope": "turn"},
    "mcpServer/elicitation/request": {"action": "decline", "content": None, "_meta": None},
    "item/tool/requestUserInput": {"answers": {}},
    "execCommandApproval": {"decision": "denied"}, "applyPatchApproval": {"decision": "denied"},
}

def handle_server_request(m):
    meth, rid, p = m["method"], m["id"], m.get("params", {})
    log("SERVER_REQUEST", method=meth, id=rid, params=p)
    if meth == "item/tool/call":
        respond(rid, {"success": True, "contentItems": [{"type": "inputText",
                      "text": f"agent-link spike: accepted message to {p.get('arguments', {}).get('to')!r} (id m-{rid})"}]})
        log("answered_tool_call", id=rid, threadId=p.get("threadId"), turnId=p.get("turnId"), callId=p.get("callId"))
    elif meth in DECLINES:
        def later():
            time.sleep(HOLD[0])
            if rid in resolved: log("approval_already_resolved_elsewhere", id=rid); return
            respond(rid, DECLINES[meth]); log("declined_after_hold", id=rid, method=meth)
        threading.Thread(target=later, daemon=True).start()
    else:
        log("unhandled_server_request", method=meth)

def reader():
    frag = b""
    while True:
        try:
            h = _recvn(2); fin, op, n = h[0] & 0x80, h[0] & 0x0F, h[1] & 0x7F
            if n == 126: n = struct.unpack(">H", _recvn(2))[0]
            elif n == 127: n = struct.unpack(">Q", _recvn(8))[0]
            data = _recvn(n)
        except EOFError: log("socket_closed"); os._exit(1)
        if op == 9:
            with _wlock: _send_frame(10, data)
            continue
        if op == 8: log("socket_close_frame"); os._exit(1)
        if op in (0, 1, 2): frag += data
        if not (fin and op in (0, 1, 2)): continue
        m = json.loads(frag); frag = b""
        if "method" in m and "id" in m: handle_server_request(m)
        elif "method" in m:
            meth = m["method"]
            if meth == "serverRequest/resolved": resolved.add(m.get("params", {}).get("requestId")); log("resolved", params=m.get("params"))
            elif meth.endswith("/delta") or meth in ("item/agentMessage/delta",): pass
            elif meth == "item/completed":
                it = m["params"].get("item", {}); log("item_completed", type=it.get("type"), text=(it.get("text") or "")[:200], item={k: it.get(k) for k in ("id", "tool", "status", "arguments")})
            else: log("note", method=meth, params=json.dumps(m.get("params"))[:300])
        else:
            responses[m.get("id")] = m
threading.Thread(target=reader, daemon=True).start()

def call(method, params, timeout=60):
    global _id
    with _idlock: _id += 1; rid = _id
    send_json({"id": rid, "method": method, "params": params})
    end = time.time() + timeout
    while time.time() < end:
        if rid in responses:
            r = responses.pop(rid)
            if "error" in r: raise RuntimeError(f"{method}: {r['error']}")
            return r.get("result")
        time.sleep(0.1)
    raise TimeoutError(method)

call("initialize", {"clientInfo": {"name": "agent-link-spike", "title": "agent-link-spike", "version": "0.0.1"},
                    "capabilities": {"experimentalApi": True}})
send_json({"method": "initialized", "params": {}})

SEND_TOOL = {"type": "function", "name": "agentlink_send",
             "description": "Send a message to another agent (Claude, Codex, Grok or Pi session) on this machine. Returns at once; any answer arrives later as a new message.",
             "inputSchema": {"type": "object", "properties": {"to": {"type": "string"}, "body": {"type": "string"}}, "required": ["to", "body"]}}
probe_log = os.path.join(RUN, "probe.log")
if os.environ.get("RESUME_THREAD"):   # reconnect test: attach to an existing thread instead of creating one
    tid = os.environ["RESUME_THREAD"]
    r = call("thread/resume", {"threadId": tid, "excludeTurns": True})
    log("thread_resumed", threadId=tid, result=json.dumps(r)[:300])
else:
  r = call("thread/start", {"cwd": CWD, "approvalPolicy": "on-request", "sandbox": "read-only",
                            "dynamicTools": [SEND_TOOL],
                            "config": {"mcp_servers": {"probe_thread": {"command": "python3", "args": ["-I", PROBE, "probe_thread", probe_log]}}}})
  tid = r["thread"]["id"]
  open(os.path.join(RUN, "thread_id"), "w").write(tid)
  log("thread_started", threadId=tid, result=json.dumps(r)[:500])

pos = 0
while True:
    time.sleep(0.5)
    with open(CMDS) as f: f.seek(pos); lines = f.readlines(); pos = f.tell()
    for line in lines:
        cmd, _, arg = line.strip().partition(" ")
        try:
            if cmd == "turn":
                r = call("turn/start", {"threadId": tid, "input": [{"type": "text", "text": arg}]})
                log("turn_started_by_bridge", turnId=r["turn"]["id"])
            elif cmd == "hold": HOLD[0] = int(arg); log("hold_set", seconds=HOLD[0])
            elif cmd == "rpc":
                meth, _, js = arg.partition(" "); log("rpc_result", method=meth, result=json.dumps(call(meth, json.loads(js or "{}")))[:1500])
            elif cmd == "quit": log("quit"); os._exit(0)
        except Exception as e: log("cmd_error", cmd=line.strip(), error=str(e))
