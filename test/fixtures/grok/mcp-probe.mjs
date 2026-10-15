#!/usr/bin/env node
// Grok-lane fixture MCP server (stdio, newline JSON-RPC). Stands in for the parent's agent-link MCP server:
// each tools/call is forwarded with the token from this process's environment to AGENT_LINK_SOCKET.
// The model's arguments are forwarded separately and never supply identity.
import { connect } from 'node:net';
import { createInterface } from 'node:readline';

const token = process.env.AGENT_LINK_GROK_TOKEN ?? '';
const socket = process.env.AGENT_LINK_SOCKET ?? '';
const reply = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
const forward = request => new Promise(resolve => {
  const c = connect(socket); let buf = '';
  c.setTimeout(5000, () => { c.destroy(); resolve({ error: 'timeout' }); });
  c.on('error', error => resolve({ error: String(error) }));
  c.on('connect', () => c.write(JSON.stringify(request) + '\n'));
  c.on('data', d => { buf += d; if (buf.includes('\n')) { c.destroy(); resolve(JSON.parse(buf.slice(0, buf.indexOf('\n')))); } });
});
for await (const line of createInterface({ input: process.stdin })) {
  let m; try { m = JSON.parse(line); } catch { continue; }
  if (m.id === undefined) continue;
  if (m.method === 'initialize') reply(m.id, { protocolVersion: m.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'agent-link-probe', version: '0' } });
  else if (m.method === 'tools/list') reply(m.id, { tools: [{ name: 'whoami', description: 'agent-link test probe: report which agent-link endpoint this Grok session is.',
    inputSchema: { type: 'object', properties: { note: { type: 'string' } } } }] });
  else if (m.method === 'tools/call') {
    const r = await forward({ token, args: m.params?.arguments ?? {}, meta: m.params?._meta ?? null, pid: process.pid });
    reply(m.id, { content: [{ type: 'text', text: JSON.stringify(r) }] });
  } else reply(m.id, {});
}
