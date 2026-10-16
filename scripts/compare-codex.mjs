// Evidence for widening the Codex version gate: compares two installed Codex releases on exactly the
// app-server protocol surface and launcher subcommands agent-link relies on. Additive protocol changes are
// reported but allowed; any change to a relied-upon definition or method fails.
// Usage: node scripts/compare-codex.mjs <old-version> <new-version>
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { codexPassthrough } from '../dist/install.js';

const [before, after] = process.argv.slice(2);
if (!before || !after) { console.error('usage: compare-codex.mjs <old-version> <new-version>'); process.exit(2); }
const bin = v => join(homedir(), '.codex/packages/standalone/releases', `${v}-${process.arch === 'arm64' ? 'aarch64' : 'x86_64'}-apple-darwin/bin/codex`);
const out = resolve('.build/schema-cmp');
let failed = false;
const fail = message => { failed = true; console.log(`FAIL ${message}`); };

function schemas(v) {
  const dir = join(out, v); rmSync(dir, { recursive: true, force: true });
  execFileSync(bin(v), ['app-server', 'generate-json-schema', '--experimental', '--out', dir], { stdio: 'ignore' });
  const read = f => JSON.parse(readFileSync(join(dir, f), 'utf8'));
  const methods = s => (s.oneOf ?? s.anyOf).map(x => x.properties.method.enum[0]);
  return { v2: read('codex_app_server_protocol.v2.schemas.json').definitions, all: read('codex_app_server_protocol.schemas.json').definitions,
    client: methods(read('ClientRequest.json')), notifications: methods(read('ServerNotification.json')), requests: methods(read('ServerRequest.json')) };
}
const a = schemas(before), b = schemas(after);
console.log(`Codex ${execFileSync(bin(before), ['--version'], { encoding: 'utf8' }).trim()} vs ${execFileSync(bin(after), ['--version'], { encoding: 'utf8' }).trim()}`);

// src/codex.ts: thread.{id,cwd,cliVersion,ephemeral,threadSource,status.type,name}; start/resume/fork results;
// thread/read; turn/start; turn/started|completed; thread/status/changed; item/completed agentMessage final_answer;
// TUI-originated thread/unsubscribe and turn/start|steer|interrupt (threadId).
const relied = ['Thread', 'ThreadStatus', 'ThreadSource', 'ThreadStartResponse', 'ThreadResumeResponse', 'ThreadForkResponse',
  'ThreadReadParams', 'TurnStartParams', 'TurnStartResponse', 'UserInput', 'Turn', 'TurnStatus', 'TurnStartedNotification',
  'TurnCompletedNotification', 'ThreadStatusChangedNotification', 'ItemCompletedNotification', 'ThreadItem', 'MessagePhase',
  'ThreadUnsubscribeParams', 'TurnSteerParams', 'TurnInterruptParams'];
for (const k of relied) {
  if (!a.v2[k]) fail(`${k} absent in ${before}`);
  else if (JSON.stringify(a.v2[k]) !== JSON.stringify(b.v2[k])) fail(`${k} changed`);
}
for (const k of ['InitializeParams', 'InitializeResponse'])
  if (JSON.stringify(a.all[k]) !== JSON.stringify(b.all[k])) fail(`${k} changed`);
// thread/read: only result.thread is read. Additional optional siblings are harmless.
for (const [x, y] of [[a.v2.ThreadReadResponse, b.v2.ThreadReadResponse]]) {
  if (JSON.stringify(x.properties.thread) !== JSON.stringify(y.properties.thread) || JSON.stringify(x.required) !== JSON.stringify(y.required))
    fail('ThreadReadResponse.thread or its required set changed');
}
for (const m of ['initialize', 'thread/start', 'thread/resume', 'thread/fork', 'thread/read', 'thread/unsubscribe', 'turn/start', 'turn/steer', 'turn/interrupt'])
  if (!b.client.includes(m)) fail(`client request ${m} missing`);
for (const m of ['turn/started', 'turn/completed', 'thread/status/changed', 'item/completed'])
  if (!b.notifications.includes(m)) fail(`notification ${m} missing`);
// Attention detection matches requestApproval|requestUserInput|elicitation on server-request method names.
if (JSON.stringify(a.requests) !== JSON.stringify(b.requests)) fail(`server requests changed: ${a.requests} -> ${b.requests}`);
const diffList = (x, y) => ({ added: y.filter(m => !x.includes(m)), removed: x.filter(m => !y.includes(m)) });
const defs = { added: Object.keys(b.v2).filter(k => !a.v2[k]), removed: Object.keys(a.v2).filter(k => !b.v2[k]),
  changed: Object.keys(a.v2).filter(k => b.v2[k] && JSON.stringify(a.v2[k]) !== JSON.stringify(b.v2[k])) };
console.log('definitions', JSON.stringify(defs));
console.log('client requests', JSON.stringify(diffList(a.client, b.client)));
console.log('notifications', JSON.stringify(diffList(a.notifications, b.notifications)));
console.log('server requests', JSON.stringify(diffList(a.requests, b.requests)));
if (defs.removed.length) fail(`definitions removed: ${defs.removed}`);

// Launcher: every subcommand of the new release must be classified exactly as before.
function subcommands(v) {
  const help = execFileSync(bin(v), ['--help'], { encoding: 'utf8' });
  const block = help.split(/\nCommands:\n/)[1].split(/\n\n/)[0];
  return block.split('\n').map(l => /^  (\S+)/.exec(l)?.[1]).filter(Boolean); // wrapped descriptions are indented further
}
const sa = subcommands(before), sb = subcommands(after);
console.log('subcommands', JSON.stringify(diffList(sa, sb)));
if (JSON.stringify(sa) !== JSON.stringify(sb)) fail('documented subcommands changed');
const tui = ['resume', 'fork'];
for (const c of sb) if (!tui.includes(c) && !codexPassthrough.includes(c)) fail(`subcommand ${c} is neither TUI nor passthrough`);
for (const c of ['responses-api-proxy', 'stdio-to-uds', 'execpolicy']) {
  try { execFileSync(bin(after), [c, '--help'], { stdio: 'ignore' }); } catch { fail(`hidden subcommand ${c} gone`); }
}
console.log(failed ? 'RESULT: differs' : 'RESULT: relied-upon surface unchanged');
process.exit(failed ? 1 : 0);
