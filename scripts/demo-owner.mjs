// Offline owner API walkthrough. Never discovers or contacts real harness sessions.
import { mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { connect } from 'node:net';
import { startDaemon } from '../dist/daemon.js';
import { call } from '../dist/ipc.js';

await mkdir('.build/runtime', { recursive: true, mode: 0o700 });
const dir = await mkdtemp(resolve('.build/runtime/od-'));
process.env.AGENT_LINK_STATE = dir;
delete process.env.AGENT_LINK_SOCKET;
await writeFile(join(dir, 'config.json'), JSON.stringify({ codex: false, grok: false, peers: false }));
let daemon, subscription;
try {
  daemon = await startDaemon();
  const socket = join(dir, 'tools.sock');
  const api = (method, args = {}) => call(socket, { method, ...args });
  const hello = await api('hello');
  console.log('hello:', JSON.stringify(hello, null, 2));
  console.log('endpoints:', JSON.stringify(await api('endpoints', { include_left: true }), null, 2));
  console.log('candidates:', JSON.stringify(await api('candidates')));
  console.log('messages:', JSON.stringify(await api('messages', { after_seq: 0, limit: 100 })));
  const event = new Promise((resolve, reject) => {
    subscription = connect(socket); let buf = '';
    subscription.setEncoding('utf8'); subscription.setTimeout(3000, () => reject(new Error('demo subscription timed out')));
    subscription.on('error', reject);
    subscription.on('connect', () => subscription.write(JSON.stringify({ method: 'subscribe', after_seq: hello.seq }) + '\n'));
    subscription.on('data', chunk => {
      buf += chunk;
      if (buf.includes('\n')) { console.log('subscription:', buf.slice(0, buf.indexOf('\n'))); resolve(); }
    });
  });
  await api('pause'); await event;
  try { await api('resolve', { id: 'msg_not_present', action: 'done' }); throw new Error('missing message unexpectedly resolved'); }
  catch (error) { if (error.code !== 'UNKNOWN_MESSAGE') throw error; console.log('structured error:', JSON.stringify({ code: error.code, message: error.message })); }
  console.log('Offline demo complete. No live sessions contacted; see docs/owner-api.md.');
} finally {
  subscription?.destroy(); await daemon?.close(); await rm(dir, { recursive: true });
}
