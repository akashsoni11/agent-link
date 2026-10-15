#!/usr/bin/env node
import { call } from './ipc.js';
import { toolSocket } from './paths.js';
const [command = 'help', id] = process.argv.slice(2);
try {
  if (command === 'help' || command === '--help') console.log(`agent-link (routing-core preview)\n  status | list | pause | resume | trace [message_id]\nState directory: AGENT_LINK_STATE (default ~/.local/state/agent-link).\nStart: node dist/daemon.js\nOffline demo: npm run demo\nNative adapters and install templates are not enabled in this slice.`);
  else if (['status', 'list', 'pause', 'resume', 'trace'].includes(command))
    console.log(JSON.stringify(await call(toolSocket(), { method: command, id }), null, 2));
  else throw new Error(`unknown command: ${command}`);
} catch (error) { console.error(String(error)); process.exitCode = 1; }
