# THROWAWAY spike client: talk to the shared Codex app-server daemon (WebSocket over its Unix control socket).
# Usage:
#   python3 -I client.py list
#   python3 -I client.py send <threadId> "<text>"     # resume-subscribe, turn/start, print reply
import json, sys, threading, queue, time

import socket, base64, os, struct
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
def _send_frame(op, payload):
    hdr = bytes([0x80 | op]); n = len(payload)
    hdr += bytes([0x80 | n]) if n < 126 else (bytes([0x80 | 126]) + struct.pack(">H", n) if n < 65536 else bytes([0x80 | 127]) + struct.pack(">Q", n))
    mask = os.urandom(4); ws.sendall(hdr + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(payload)))
_wlock = threading.Lock()
def send_json(obj):
    with _wlock: _send_frame(1, json.dumps(obj).encode())
inbox = queue.Queue()
def reader():
    frag = b""
    while True:
        try:
            h = _recvn(2); fin, op, n = h[0] & 0x80, h[0] & 0x0F, h[1] & 0x7F
            if n == 126: n = struct.unpack(">H", _recvn(2))[0]
            elif n == 127: n = struct.unpack(">Q", _recvn(8))[0]
            data = _recvn(n)
        except EOFError: return
        if op == 9:
            with _wlock: _send_frame(10, data)
            continue
        if op == 8: return
        if op in (0, 1, 2): frag += data
        if fin and op in (0, 1, 2):
            try: inbox.put(json.loads(frag))
            except Exception: print("RAW:", frag[:300], file=sys.stderr)
            frag = b""
threading.Thread(target=reader, daemon=True).start()

_id = 0
notes = []
def call(method, params=None, timeout=30):
    global _id
    _id += 1; rid = _id
    send_json({"id": rid, "method": method, "params": params or {}})
    end = time.time() + timeout
    while time.time() < end:
        try: m = inbox.get(timeout=0.5)
        except queue.Empty: continue
        if m.get("id") == rid and "method" not in m:
            if "error" in m: raise RuntimeError(f"{method}: {m['error']}")
            return m.get("result")
        notes.append(m)
    raise TimeoutError(method)

def notify(method, params=None):
    send_json({"method": method, "params": params or {}})

init = call("initialize", {"clientInfo": {"name": "spike-link", "title": "spike-link", "version": "0.0.1"},
                           "capabilities": {"experimentalApi": True}})
notify("initialized")
cmd = sys.argv[1]

if cmd == "list":
    print("loaded:", json.dumps(call("thread/loaded/list", {})))
    tl = call("thread/list", {"limit": 5})
    for t in tl.get("data", []):
        print(t.get("id"), "|", t.get("cwd"), "|", (t.get("preview") or "")[:60].replace("\n", " "), "|", t.get("status"))

elif cmd == "send":
    tid, text = sys.argv[2], sys.argv[3]
    r = call("thread/resume", {"threadId": tid, "excludeTurns": True})
    print("resumed:", json.dumps(r)[:300])
    r = call("turn/start", {"threadId": tid, "input": [{"type": "text", "text": text}]})
    turn_id = r["turn"]["id"]; print("turn started:", turn_id)
    reply, end = [], time.time() + 300
    pending = notes[:]; notes.clear()
    while time.time() < end:
        if pending: m = pending.pop(0)
        else:
            try: m = inbox.get(timeout=1)
            except queue.Empty: continue
        meth = m.get("method", "")
        if "id" in m and meth:  # server->client request (approval etc.)
            print("SERVER REQUEST:", meth, json.dumps(m.get("params"))[:200])
        if meth == "item/completed":
            item = m["params"].get("item", {})
            if item.get("type") == "agentMessage": reply.append(item.get("text", ""))
        if meth == "turn/completed":
            print("turn completed:", json.dumps(m["params"].get("turn", {}).get("status")))
            break
    print("REPLY >>>\n" + "\n".join(reply))

ws.close()
