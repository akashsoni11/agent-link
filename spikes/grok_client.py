# THROWAWAY spike client: ACP over `grok agent --leader stdio` against a given leader socket.
# Usage: python3 -I client.py <leader.sock> <sessionId> "<text>"
import json, subprocess, sys, threading, queue, time, os

sock, sid, text = sys.argv[1], sys.argv[2], sys.argv[3]
proc = subprocess.Popen(["grok", "agent", "--leader", "stdio", "--leader-socket", sock],
                        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=open(os.devnull, "w"),
                        text=True, bufsize=1, cwd=os.environ.get("SPIKE_CWD", "."))
inbox = queue.Queue()
def reader():
    for line in proc.stdout:
        line = line.strip()
        if line:
            try: inbox.put(json.loads(line))
            except Exception: print("RAW:", line[:200])
threading.Thread(target=reader, daemon=True).start()

_id = 0
def send(obj): proc.stdin.write(json.dumps(obj) + "\n"); proc.stdin.flush()
def call(method, params, timeout=60, on_note=None):
    global _id
    _id += 1; rid = _id
    send({"jsonrpc": "2.0", "id": rid, "method": method, "params": params})
    end = time.time() + timeout
    while time.time() < end:
        try: m = inbox.get(timeout=0.5)
        except queue.Empty: continue
        if m.get("id") == rid and "method" not in m:
            if "error" in m: raise RuntimeError(f"{method}: {json.dumps(m['error'])[:400]}")
            return m.get("result")
        if "method" in m and "id" in m:  # agent->client request (permission etc.)
            print("AGENT REQUEST:", m["method"], json.dumps(m.get("params"))[:200])
        elif on_note: on_note(m)
    raise TimeoutError(method)

r = call("initialize", {"protocolVersion": 1, "clientCapabilities": {"fs": {"readTextFile": False, "writeTextFile": False}, "terminal": False},
                        "clientInfo": {"name": "spike-link", "version": "0.0.1"}})
print("init:", json.dumps(r)[:400])
cwd = os.path.abspath(os.environ.get("SPIKE_CWD", "."))
try:
    r = call("session/load", {"sessionId": sid, "cwd": cwd, "mcpServers": []}, timeout=60, on_note=lambda m: None)
    print("load:", json.dumps(r)[:300])
except Exception as e:
    print("load failed:", e)

chunks = []
def on_note(m):
    if m.get("method") == "session/update":
        u = m["params"].get("update", {})
        if u.get("sessionUpdate") == "agent_message_chunk":
            c = u.get("content", {})
            if c.get("type") == "text": chunks.append(c["text"])
r = call("session/prompt", {"sessionId": sid, "prompt": [{"type": "text", "text": text}]}, timeout=240, on_note=on_note)
print("prompt result:", json.dumps(r)[:200])
print("REPLY >>>\n" + "".join(chunks))
proc.stdin.close(); proc.terminate()
