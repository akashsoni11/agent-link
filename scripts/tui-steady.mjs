// A real Codex TUI through a freshly built, isolated agent-link proxy in front of the owner's running app-server.
// Read-only: the TUI opens and idles (no prompt, no turn), the owner's launchd daemon and its proxy are untouched.
// Default: the TUI must stay up on ONE tunnel for 12 s without "Reconnecting"/"unavailable" screens.
// --plugin-list: the plugin/list reply through the proxy must equal the direct reply in size.
// --joins: additionally, the TUI's thread must join the network (not be refused, e.g. UNTESTED_VERSION).
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, existsSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { homedir } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { Store } from '../dist/store.js';
import { Router } from '../dist/router.js';
import { Codex } from '../dist/codex.js';

const backend = process.env.AGENT_LINK_CODEX_BACKEND ?? join(homedir(), '.codex', 'app-server-control', 'app-server-control.sock');
assert.ok(existsSync(backend), `no running Codex app-server at ${backend} (run: codex app-server daemon start)`);
// macOS socket paths must stay short, so the isolated state lives under .build/t.
const dir = resolve('.build/t', `ts-${Date.now()}`); mkdirSync(dir, { recursive: true, mode: 0o700 });
process.on('exit', () => rmSync(dir, { recursive: true, force: true })); // also after a failed assertion
const store = new Store(join(dir, 'mail.sqlite')); const router = new Router(store);
// AGENT_LINK_QUALIFY=<version>: the watcher is qualifying that release, so this isolated proxy admits it.
const qualify = process.env.AGENT_LINK_QUALIFY;
if (qualify) writeFileSync(join(dir, 'codex-admitted.json'), JSON.stringify({ versions: [{ version: qualify, admitted_at: new Date().toISOString(), evidence: 'qualifying' }] }));
const proxy = new Codex(store, router, join(dir, 'proxy.sock'), backend, () => {}, qualify ? join(dir, 'codex-admitted.json') : undefined);
await proxy.start(); router.adapters.set('codex', proxy);
const done = async code => { await proxy.close(); store.close(); process.exit(code); };

async function pluginListBytes(socket) {
  const ws = new WebSocket(`ws+unix://${socket}:/`, { maxPayload: 0 });
  return new Promise((resolve, reject) => {
    const send = m => ws.send(JSON.stringify(m));
    ws.on('open', () => send({ id: 'i', method: 'initialize', params: { clientInfo: { name: 'agent-link-tui-steady', version: '0' }, capabilities: { experimentalApi: true } } }));
    ws.on('message', data => {
      const m = JSON.parse(data.toString());
      if (m.id === 'i') { send({ method: 'initialized' }); send({ id: 'p', method: 'plugin/list', params: { cwds: [process.cwd()], marketplaceKinds: null } }); }
      if (m.id === 'p') { ws.close(); m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(data.length); }
    });
    ws.on('close', code => reject(new Error(`closed ${code} before plugin/list replied`)));
    ws.on('error', reject);
  });
}

if (process.argv.includes('--plugin-list')) {
  const direct = await pluginListBytes(backend), proxied = await pluginListBytes(join(dir, 'proxy.sock'));
  console.log(JSON.stringify({ direct, proxied, mib: +(direct / 1048576).toFixed(2) }));
  assert.equal(proxied, direct, 'proxied plugin/list reply differs from the direct one');
  assert.ok(direct > 16 * 1024 * 1024, 'plugin/list is no longer over 16 MiB; this check no longer exercises the old cap');
  await done(0);
}

// Python's pty gives the TUI a real 120x40 terminal; output is collected for screen checks.
const pty = `
import os, pty, sys, select, struct, fcntl, termios, time
pid, fd = pty.fork()
if pid == 0: os.execvp(sys.argv[1], sys.argv[1:])
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 40, 120, 0, 0))
while True:
    if select.select([fd], [], [], 0.2)[0]:
        try: d = os.read(fd, 65536)
        except OSError: break
        if not d: break
        sys.stdout.buffer.write(d); sys.stdout.flush()
        if b'\\x1b[6n' in d: os.write(fd, b'\\x1b[1;1R')
    p, st = os.waitpid(pid, os.WNOHANG)
    if p: sys.exit(os.waitstatus_to_exitcode(st))
`;
const codex = existsSync(join(homedir(), '.local/bin/codex')) ? join(homedir(), '.local/bin/codex') : 'codex';
// A pending Codex update otherwise holds the TUI on its update prompt before it connects (per-run override only).
const tui = spawn('python3', ['-c', pty, codex, '-c', 'check_for_update_on_startup=false', '--remote', `unix://${join(dir, 'proxy.sock')}`, '-C', process.cwd()],
  { detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
let screen = '', exited = null; const tunnels = new Set();
tui.stdout.on('data', d => { screen += d.toString(); });
tui.on('exit', code => { exited = code; });
const end = Date.now() + 12_000;
let joined = [], refused = [];
while (Date.now() < end && exited === null) {
  for (const t of proxy.tunnels) tunnels.add(t);
  joined = store.endpoints().filter(e => e.joined && e.harness === 'codex'); refused = store.candidates();
  await sleep(50);
}
try { process.kill(-tui.pid, 'SIGHUP'); await sleep(500); process.kill(-tui.pid, 'SIGKILL'); } catch { /* already gone */ }
const plain = screen.replace(/\x1b\[[0-9;?<>=]*[a-zA-Z]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, '');
const result = { tunnels: tunnels.size, exitedEarly: exited, reconnecting: (plain.match(/Reconnecting\s*to\s*server/g) ?? []).length,
  unavailable: (plain.match(/conversation\s*is\s*(read-only\s*or\s*)?unavailable/g) ?? []).length, prompt: /Ask Codex/.test(plain),
  joined: joined.map(e => e.native), refused: refused.map(c => `${c.code}: ${c.reason}`) };
console.log(JSON.stringify(result));
assert.equal(result.exitedEarly, null, 'TUI exited before 12 s');
assert.equal(result.tunnels, 1, 'TUI reconnected through the proxy');
assert.equal(result.reconnecting + result.unavailable, 0, 'TUI showed reconnect/unavailable screens');
assert.ok(result.prompt, 'TUI never showed its prompt');
if (process.argv.includes('--joins')) {
  assert.deepEqual(result.refused, [], 'the TUI thread was refused');
  assert.equal(result.joined.length, 1, 'the TUI thread did not join');
}
await done(0);
