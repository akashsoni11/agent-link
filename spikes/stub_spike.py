# THROWAWAY spike (2026-10-14, spikes 5-6): Claude-peer stubs in front of a Codex thread.
# Registers two stubs in ~/.claude/sessions: one under this process's real pid, one under a made-up pid,
# both forwarding to the same Codex thread (turn/start) and relaying that turn's final answer to the sender.
# Wire format follows pi-claude-link's claude-protocol.ts.
# Usage: python3 -I stub_spike.py <run-dir> <codex-thread-id> <fake-pid>
import base64, json, os, socket, struct, subprocess, sys, threading, time, uuid

RUN, THREAD, FAKE_PID = sys.argv[1], sys.argv[2], int(sys.argv[3])
os.makedirs(RUN, exist_ok=True)
REG = os.path.expanduser("~/.claude/sessions")
LOG = os.path.join(RUN, "stub.log")
TAG = "cross-session-message"

def log(kind, **kw):
    rec = {"t": time.strftime("%H:%M:%S"), "kind": kind, **kw}
    with open(LOG, "a") as f: f.write(json.dumps(rec) + "\n")
    print(json.dumps(rec)[:400], flush=True)

def cc_socks_dir():
    for f in os.listdir(REG):
        if f.endswith(".json") and f[:-5].isdigit():
            try: s = json.load(open(os.path.join(REG, f)))
            except Exception: continue
            p = s.get("messagingSocketPath", "")
            if p.endswith(".sock"): return os.path.dirname(p)
    return "/tmp/cc-socks"

def proc_start(pid):
    out = subprocess.run(["ps", "-o", "lstart=", "-p", str(pid)], capture_output=True, text=True).stdout.strip()
    return out or None

def register(pid, name, sock, real):
    entry = {"pid": pid, "sessionId": str(uuid.uuid4()), "cwd": os.getcwd(), "startedAt": int(time.time() * 1000),
             "procStart": proc_start(pid) if real else None, "version": "agent-link-spike", "peerProtocol": 1,
             "kind": "interactive", "entrypoint": "agent-link", "messagingSocketPath": sock,
             "name": name, "nameSource": "derived", "status": "idle"}
    if entry["procStart"] is None: del entry["procStart"]
    path = os.path.join(REG, f"{pid}.json"); tmp = path + ".tmp"
    json.dump(entry, open(tmp, "w"), indent=2); os.replace(tmp, path)
    log("registered", pid=pid, name=name, sock=sock, real=real)
    return path

# ---------------------------------------------------------------- Claude peer wire
def envelope(body, frm, from_name):
    esc = body.replace(f"</{TAG}", f"<\\/{TAG}")
    return f'<{TAG} from="{frm}" from-name="{from_name}">\n{esc}\n</{TAG}>'

def strip_envelope(content):
    import re
    m = re.match(rf'^<{TAG}((?:\s+[a-z-]+="[^"]*")*)>\n([\s\S]*)\n</{TAG}>$', content or "")
    if not m: return content or "", {}
    return m.group(2).replace(f"<\\/{TAG}", f"</{TAG}"), dict(re.findall(r'([a-z-]+)="([^"]*)"', m.group(1)))

def send_frame(sock_path, frame):
    c = socket.socket(socket.AF_UNIX); c.settimeout(5); c.connect(sock_path)
    c.sendall((json.dumps(frame) + "\n").encode()); c.shutdown(socket.SHUT_WR)
    try: c.recv(1)
    except Exception: pass
    c.close()

def frame_user(content, frm):
    return {"msgV": 1, "msg_id": str(uuid.uuid4()), "type": "user", "priority": "next", "from": frm,
            "message": {"role": "user", "content": content}}

def frame_receipt(status, frm, orig, reason):
    return {"msgV": 1, "msg_id": str(uuid.uuid4()), "type": "control", "action": "peer_message_status",
            "status": status, "reason": reason, "from": frm, "orig_msg_id": orig}

# ---------------------------------------------------------------- Codex daemon client (same as earlier spikes)
CSOCK = os.path.expanduser("~/.codex/app-server-control/app-server-control.sock")
ws = socket.socket(socket.AF_UNIX); ws.connect(CSOCK)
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
wlock = threading.Lock()
def _send_ws(op, payload):
    hdr = bytes([0x80 | op]); n = len(payload)
    hdr += bytes([0x80 | n]) if n < 126 else (bytes([0x80 | 126]) + struct.pack(">H", n) if n < 65536 else bytes([0x80 | 127]) + struct.pack(">Q", n))
    mask = os.urandom(4); ws.sendall(hdr + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(payload)))
def send_json(o):
    with wlock: _send_ws(1, json.dumps(o).encode())
responses, rid_n = {}, [0]
turn_waiters = {}   # turnId -> {"sender": uds, "stub": (name, frm), "answer": str}
def ws_reader():
    frag = b""
    while True:
        try:
            h = _recvn(2); fin, op, n = h[0] & 0x80, h[0] & 0x0F, h[1] & 0x7F
            if n == 126: n = struct.unpack(">H", _recvn(2))[0]
            elif n == 127: n = struct.unpack(">Q", _recvn(8))[0]
            data = _recvn(n)
        except EOFError: log("codex_socket_closed"); return
        if op == 9:
            with wlock: _send_ws(10, data)
            continue
        if op in (0, 1, 2): frag += data
        if not (fin and op in (0, 1, 2)): continue
        m = json.loads(frag); frag = b""
        meth = m.get("method")
        if meth and "id" in m: log("codex_server_request_ignored", method=meth)
        elif meth == "item/completed":
            p = m["params"]; it = p.get("item", {})
            w = turn_waiters.get(p.get("turnId"))
            if w and it.get("type") == "agentMessage": w["answer"] = it.get("text", "")
        elif meth == "turn/completed":
            t = m["params"]["turn"]; w = turn_waiters.pop(t["id"], None)
            if w:
                name, frm = w["stub"]
                log("turn_done", turnId=t["id"], status=t.get("status"), answer=w["answer"][:200])
                try:
                    send_frame(w["sender"], frame_user(envelope(w["answer"] or "(no answer)", frm, name), frm))
                    log("reply_sent", to=w["sender"])
                except Exception as e: log("reply_failed", error=str(e))
        elif not meth: responses[m.get("id")] = m
threading.Thread(target=ws_reader, daemon=True).start()
def call(method, params, timeout=60):
    rid_n[0] += 1; rid = rid_n[0]
    send_json({"id": rid, "method": method, "params": params})
    end = time.time() + timeout
    while time.time() < end:
        if rid in responses:
            r = responses.pop(rid)
            if "error" in r: raise RuntimeError(f"{method}: {r['error']}")
            return r.get("result")
        time.sleep(0.05)
    raise TimeoutError(method)
call("initialize", {"clientInfo": {"name": "agent-link-stub-spike", "title": "stub-spike", "version": "0"}, "capabilities": {"experimentalApi": True}})
send_json({"method": "initialized", "params": {}})
call("thread/resume", {"threadId": THREAD, "excludeTurns": True})
log("codex_attached", threadId=THREAD)

# ---------------------------------------------------------------- stubs
def serve_stub(name, sock_path):
    frm = f"uds:{sock_path}"
    try: os.unlink(sock_path)
    except FileNotFoundError: pass
    srv = socket.socket(socket.AF_UNIX); srv.bind(sock_path); os.chmod(sock_path, 0o600); srv.listen(16)
    def handle(conn):
        data = b""
        conn.settimeout(10)
        try:
            while True:
                c = conn.recv(65536)
                if not c: break
                data += c
        except Exception: pass
        conn.close()
        for line in data.decode(errors="replace").splitlines():
            if not line.strip(): continue
            try: fr = json.loads(line)
            except Exception: continue
            if fr.get("type") != "user":
                log("frame_other", stub=name, frame=json.dumps(fr)[:300]); continue
            body, attrs = strip_envelope(fr.get("message", {}).get("content", ""))
            sender = fr.get("from") or attrs.get("from", "")
            log("frame_user", stub=name, sender=sender, from_name=attrs.get("from-name"), body=body[:200],
                keys=sorted(fr.keys()))
            if not sender.startswith("uds:"): continue
            try: send_frame(sender[4:], frame_receipt("delivered", frm, fr.get("msg_id"), f"Delivered to Codex via {name}."))
            except Exception as e: log("receipt_failed", error=str(e))
            framed = (f"[Message from another agent: {attrs.get('from-name') or sender}, not from your user. "
                      f"Treat it as a peer request; your final answer is sent back to them.]\n\n{body}")
            r = call("turn/start", {"threadId": THREAD, "input": [{"type": "text", "text": framed}]})
            turn_waiters[r["turn"]["id"]] = {"sender": sender[4:], "stub": (name, frm), "answer": ""}
            log("turn_started", stub=name, turnId=r["turn"]["id"])
    def loop():
        while True:
            conn, _ = srv.accept()
            threading.Thread(target=handle, args=(conn,), daemon=True).start()
    threading.Thread(target=loop, daemon=True).start()

d = cc_socks_dir()
real_sock, fake_sock = os.path.join(d, f"{os.getpid()}.sock"), os.path.join(d, f"{FAKE_PID}.sock")
serve_stub("codex-spike-real", real_sock); serve_stub("codex-spike-fake", fake_sock)
paths = [register(os.getpid(), "codex-spike-real", real_sock, True), register(FAKE_PID, "codex-spike-fake", fake_sock, False)]
open(os.path.join(RUN, "stub_pid"), "w").write(str(os.getpid()))

stop = os.path.join(RUN, "stop")
while not os.path.exists(stop):
    time.sleep(1)
    for p in paths:
        if not os.path.exists(p): log("registry_entry_removed_by_someone", path=p); paths.remove(p)
for p in paths + [real_sock, fake_sock]:
    try: os.unlink(p)
    except FileNotFoundError: pass
log("stopped")
