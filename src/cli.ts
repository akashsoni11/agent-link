#!/usr/bin/env node
import { call, privateDirectory } from './ipc.js';
import { stateDir, toolSocket } from './paths.js';
import { spawn } from 'node:child_process';
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
const [command = 'help', id] = process.argv.slice(2);
async function ensure() {
  let status;
  try { status = await call(toolSocket(), { method: 'status' }); }
  catch (error) {
    if (!['ENOENT', 'ECONNREFUSED'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
    await privateDirectory(stateDir());
    const log = await open(join(stateDir(), 'daemon.log'), 'a', 0o600);
    const daemon = spawn(process.execPath, [fileURLToPath(new URL('./daemon.js', import.meta.url))], {
      detached: true, stdio: ['ignore', log.fd, log.fd], env: process.env,
    });
    daemon.on('error', error => console.error(String(error))); daemon.unref(); await log.close();
    for (let i = 0; i < 100; i++) {
      try { status = await call(toolSocket(), { method: 'status' }, 500); break; }
      catch { await sleep(100); }
    }
  }
  if (!status?.proxy) throw new Error(`Codex proxy unavailable; inspect ${join(stateDir(), 'daemon.log')}`);
  console.log(status.proxy);
}
try {
  if (command === 'help' || command === '--help') console.log(`agent-link\n  status | list | pause | resume | trace [message_id] | ensure\nState directory: AGENT_LINK_STATE (default ~/.local/state/agent-link).\nStart: node dist/daemon.js\nOffline demo: npm run demo\nCodex TUIs must use the native proxy printed by ensure, not the upstream daemon.\nConfiguration: <state>/config.json; set codex, peers or grok to false to disable discovery.`);
  else if (command === 'ensure') await ensure();
  else if (['status', 'list', 'pause', 'resume', 'trace'].includes(command))
    console.log(JSON.stringify(await call(toolSocket(), { method: command, id }), null, 2));
  else throw new Error(`unknown command: ${command}`);
} catch (error) { console.error(String(error)); process.exitCode = 1; }
