// The lifecycle check's "busy holds" judgment, from one message's trace ({ message, attempts }).
// agent-link must never push into a busy recipient: every push is recorded as an attempt that starts `pending`
// and resolves to delivered/failed/unknown with its native turn. The recipient reading its own queue through the
// MCP `inbox` tool is recorded as an `inbox` attempt with no native turn; that is the agent's choice, not a push.
export function judgeBusyHold({ message, attempts }) {
  const pushed = attempts.filter(a => a.outcome !== 'inbox');
  if (pushed.length) return { ok: false, reason: `agent-link made ${pushed.length} delivery attempt(s) into the busy recipient (${pushed.map(a => `${a.outcome}${a.native_turn ? ` turn ${a.native_turn}` : ''}`).join(', ')})` };
  if (!attempts.length && message.state === 'queued') return { ok: true, path: 'queued' };
  if (attempts.length && message.state === 'delivered' && message.reason === 'read via inbox') return { ok: true, path: 'inbox' };
  return { ok: false, reason: `unexpected state ${message.state} (${message.reason ?? 'no reason'}) with ${attempts.length} inbox read(s)` };
}
