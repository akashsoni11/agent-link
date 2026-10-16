// THROWAWAY spike: which threads does a real Codex TUI start/resume/fork over its own --remote connection,
// in what order, and with which helper markers? A transparent WebSocket tap between one visible TUI (in a
// Superset pane) and an isolated `codex app-server`. Records thread results and thread/started notifications.
// Usage: PATH=~/.local/bin:$PATH node spikes/tap-codex-threads.mjs   (run from the repo, Superset workspace)
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync, openSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import WebSocket, { WebSocketServer } from 'ws';

const root = process.cwd();
const state = resolve('.build/live', `tap-${Date.now()}`); mkdirSync(state, { recursive: true, mode: 0o700 });
const backend = join(state, 'up.sock'), tap = join(state, 'tap.sock');
const version = execFileSync('codex', ['--version'], { encoding: 'utf8' }).trim();
const fd = openSync(join(state, 'runtime.log'), 'a');
const server = spawn('codex', ['app-server', '--listen', `unix://${backend}`], { cwd: root, stdio: ['ignore', fd, fd] });
const log = []; const t0 = Date.now();
const note = (dir, m) => {
  const pick = th => th && { id: th.id, ephemeral: th.ephemeral, threadSource: th.threadSource, source: th.source, cliVersion: th.cliVersion, status: th.status?.type };
  log.push({ ms: Date.now() - t0, dir, method: m.method, id: m.id, thread: pick(m.result?.thread ?? m.params?.thread), params: m.method?.startsWith('thread/') ? m.params : undefined });
};
const requests = new Map();
const http = createServer(); const wss = new WebSocketServer({ server: http });
wss.on('connection', down => {
  const up = new WebSocket(`ws+unix://${backend}:/`); const early = [];
  up.on('open', () => { for (const [d, b] of early) up.send(d, { binary: b }); early.length = 0; });
  down.on('message', (data, binary) => {
    try { const m = JSON.parse(data.toString()); if (m.method && m.id !== undefined) requests.set(String(m.id), m.method); if (m.method?.startsWith('thread/')) note('tui->server', m); if (m.method === 'initialize') log.push({ ms: Date.now() - t0, method: 'initialize', clientInfo: m.params?.clientInfo }); } catch {}
    if (up.readyState === WebSocket.OPEN) up.send(data, { binary }); else early.push([data, binary]);
  });
  up.on('message', (data, binary) => {
    try {
      const m = JSON.parse(data.toString());
      if (!m.method && m.id !== undefined) { const method = requests.get(String(m.id)); if (method?.startsWith('thread/')) note('server->tui', { ...m, method: `${method} (result)` }); }
      else if (m.method === 'thread/started' || m.method === 'turn/completed') note('server->tui', m);
    } catch {}
    down.send(data, { binary });
  });
  for (const ws of [up, down]) ws.on('close', () => { up.close(); down.close(); });
});
const cli = (...args) => JSON.parse(execFileSync('superset', [...args, '--json'], { encoding: 'utf8', timeout: 30_000 }));
let pane;
try {
  for (let n = 0; n < 100 && !existsSync(backend); n++) await sleep(200);
  await new Promise(r => http.listen(tap, r));
  const workspace = cli('workspaces', 'list', '--local').find(w => w.worktreePath === root)?.id;
  const res = cli('terminals', 'create', '--local', '--workspace', workspace, '--cwd', root, '--command',
    `exec codex --remote 'unix://${tap}' --sandbox read-only 'This is a test-owned probe. Do not call any tools or write files. Reply with exactly READY.'`);
  pane = res.terminalId ?? res.id;
  const end = Date.now() + 180_000;
  while (Date.now() < end && !log.some(e => e.method === 'turn/completed')) await sleep(500);
  await sleep(15_000); // title generation may follow the first turn
  writeFileSync(join(state, 'screen.json'), JSON.stringify(cli('terminals', 'read', '--local', '--workspace', workspace, '--terminal', pane, '--max-lines', '60'), null, 2));
} finally {
  if (pane) { try { const ws = cli('workspaces', 'list', '--local').find(w => w.worktreePath === root)?.id; cli('terminals', 'close', '--local', '--workspace', ws, '--terminal', pane); } catch {} }
  writeFileSync(join(state, 'threads.json'), JSON.stringify({ version, log }, null, 2));
  console.log(JSON.stringify({ version, log }, null, 2)); console.log(`Evidence: ${state}`);
  server.kill('SIGTERM'); http.close(); for (const c of wss.clients) c.terminate();
  await sleep(1000); process.exit(0);
}
