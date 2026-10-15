# THROWAWAY spike check (2026-10-15): verify the probe log from model-made MCP calls in Codex --remote TUIs.
# Usage: python3 -I verify_remote_meta.py <probe-log.jsonl>
# Passes when every call carries Codex-set _meta identifying its thread, turn and call; calls come from
# at least two threads; turn and call ids are unique; and ids the model put in its arguments never reach _meta.
import json, sys

rows = [json.loads(l) for l in open(sys.argv[1])]
calls = [r["params"] for r in rows if r["event"] == "tool_called"]
fail = []
threads, turns, call_ids = set(), [], []
for i, p in enumerate(calls):
    m = p.get("_meta", {}); t = m.get("x-codex-turn-metadata", {})
    tid = m.get("threadId")
    if not tid or tid != t.get("thread_id") or tid != m.get("sessionId"):
        fail.append(f"call {i}: thread ids missing or inconsistent")
    if not t.get("turn_id") or not m.get("callId"):
        fail.append(f"call {i}: turn_id or callId missing")
    if t.get("turn_trigger") != "user":
        fail.append(f"call {i}: turn_trigger {t.get('turn_trigger')!r}, expected 'user' (TUI turn, not exec)")
    if "SPOOFED" in json.dumps(m):
        fail.append(f"call {i}: model-supplied value reached _meta")
    threads.add(tid); turns.append(t.get("turn_id")); call_ids.append(m.get("callId"))
spoofed = [p for p in calls if "SPOOFED" in json.dumps(p.get("arguments"))]
if not spoofed: fail.append("no spoof attempt recorded")
if len(threads) < 2: fail.append(f"calls from {len(threads)} thread(s), expected >= 2")
if len(set(turns)) != len(turns) or len(set(call_ids)) != len(call_ids): fail.append("duplicate turn or call ids")
starts = [r for r in rows if r["event"] == "started"]
print(f"{len(calls)} calls, {len(threads)} threads, {len(starts)} server starts, {len(spoofed)} spoof attempt(s)")
for f in fail: print("FAIL:", f)
sys.exit(1 if fail else 0)
