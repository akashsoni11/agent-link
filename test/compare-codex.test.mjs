// Boundary owner: scripts/compare-codex.mjs's verdict on union definitions where agent-link uses one variant
// (UserInput text sent, ThreadItem agentMessage read), on synthetic saved surfaces (no Codex binary).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve, join } from 'node:path';

const relied = ['Thread', 'ThreadStatus', 'ThreadSource', 'ThreadStartResponse', 'ThreadResumeResponse', 'ThreadForkResponse',
  'ThreadReadParams', 'TurnStartParams', 'TurnStartResponse', 'Turn', 'TurnStatus', 'TurnStartedNotification',
  'TurnCompletedNotification', 'ThreadStatusChangedNotification', 'ItemCompletedNotification', 'MessagePhase',
  'ThreadUnsubscribeParams', 'TurnSteerParams', 'TurnSteerResponse', 'TurnInterruptParams'];
const variant = (type, props) => ({ type: 'object', title: type, required: ['type', ...Object.keys(props)],
  properties: { type: { type: 'string', enum: [type] }, ...props } });
const str = { type: 'string' };
const base = () => ({
  UserInput: { oneOf: [variant('text', { text: str }), variant('audio', { url: str }), variant('image', { url: str })] },
  ThreadItem: { oneOf: [variant('agentMessage', { text: str }), variant('imageGeneration', { url: str })] },
});
const methods = ms => ({ oneOf: ms.map(m => ({ properties: { method: { enum: [m] } } })) });

async function surface(root, version, unions) {
  const dir = join(root, version); await mkdir(dir, { recursive: true });
  const v2 = { ...unions, ThreadReadResponse: { properties: { thread: { $ref: '#/definitions/Thread' } }, required: ['thread'] } };
  for (const k of relied) v2[k] = { type: 'object', properties: { id: str } };
  await writeFile(join(dir, 'codex_app_server_protocol.v2.schemas.json'), JSON.stringify({ definitions: v2 }));
  await writeFile(join(dir, 'codex_app_server_protocol.schemas.json'), JSON.stringify({ definitions: { InitializeParams: {}, InitializeResponse: {} } }));
  await writeFile(join(dir, 'ClientRequest.json'), JSON.stringify(methods(['initialize', 'thread/start', 'thread/resume', 'thread/fork',
    'thread/read', 'thread/unsubscribe', 'turn/start', 'turn/steer', 'turn/interrupt'])));
  await writeFile(join(dir, 'ServerNotification.json'), JSON.stringify(methods(['turn/started', 'turn/completed', 'thread/status/changed', 'item/completed'])));
  await writeFile(join(dir, 'ServerRequest.json'), JSON.stringify(methods(['item/tool/requestUserInput'])));
  await writeFile(join(dir, 'help.txt'), 'Usage: codex\n\nCommands:\n  resume  Resume\n  fork    Fork\n\nOptions:\n');
  await writeFile(join(dir, 'version.txt'), `codex-cli ${version}`);
}

async function compare(t, change, both = () => {}) {
  await mkdir('.build/runtime', { recursive: true, mode: 0o700 });
  const dir = await mkdtemp(resolve('.build/runtime/cmp-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const before = base(); both(before); const after = base(); both(after); change(after);
  await surface(dir, '9.0.0', before); await surface(dir, '9.1.0', after);
  try {
    const out = execFileSync(process.execPath, [resolve('scripts/compare-codex.mjs'), '9.0.0', '9.1.0'], { cwd: dir, encoding: 'utf8',
      env: { ...process.env, AGENT_LINK_SURFACES: dir, CODEX_PACKAGES: join(dir, 'none') } });
    return { code: 0, out };
  } catch (e) { return { code: e.status, out: String(e.stdout) }; }
}

test('compare-codex: an unchanged surface passes', async t => {
  const r = await compare(t, () => {});
  assert.equal(r.code, 0, r.out); assert.match(r.out, /RESULT: relied-upon surface unchanged/);
});

test('compare-codex: a changed UserInput variant agent-link never sends is compatible (Codex 0.167 audio fileId)', async t => {
  const r = await compare(t, u => { u.UserInput.oneOf[1] = { ...variant('audio', {}), required: ['type'],
    anyOf: [{ properties: { url: str }, required: ['url'] }, { properties: { fileId: str }, required: ['fileId'] }] }; });
  assert.equal(r.code, 0, r.out); assert.match(r.out, /UserInput: unused variants audio/);
});

test('compare-codex: a changed UserInput text variant differs', async t => {
  const r = await compare(t, u => { u.UserInput.oneOf[0] = variant('text', { text: str, required_new: str }); });
  assert.equal(r.code, 1, r.out); assert.match(r.out, /FAIL UserInput text variant changed/);
});

test('compare-codex: a removed UserInput variant differs', async t => {
  const r = await compare(t, u => { u.UserInput.oneOf.pop(); });
  assert.equal(r.code, 1, r.out); assert.match(r.out, /FAIL UserInput variant image removed/);
});

test('compare-codex: ThreadItem keeps its rule (agentMessage relied upon, others compatible)', async t => {
  let r = await compare(t, u => { u.ThreadItem.oneOf[1] = variant('imageGeneration', { url: str, fileId: str }); });
  assert.equal(r.code, 0, r.out); assert.match(r.out, /ThreadItem: unused variants imageGeneration/);
  r = await compare(t, u => { u.ThreadItem.oneOf[0] = variant('agentMessage', { content: str }); });
  assert.equal(r.code, 1, r.out); assert.match(r.out, /FAIL ThreadItem agentMessage variant changed/);
});

// Goal steering reads ThreadGoal.status === 'active'; a release that changes the goal surface must not be admitted silently.
const goals = u => { u.ThreadGoalStatus = { type: 'string', enum: ['active', 'paused', 'complete'] };
  u.ThreadGoal = { type: 'object', properties: { status: { $ref: '#/definitions/ThreadGoalStatus' }, threadId: str } }; };
test('compare-codex: an unchanged goal surface passes; a changed goal status differs', async t => {
  const same = await compare(t, () => {}, goals);
  assert.equal(same.code, 0, same.out);
  const changed = await compare(t, u => { u.ThreadGoalStatus = { type: 'string', enum: ['running', 'paused', 'complete'] }; }, goals);
  assert.equal(changed.code, 1, changed.out); assert.match(changed.out, /FAIL ThreadGoalStatus changed or removed/);
  const removed = await compare(t, u => { delete u.ThreadGoal; }, goals);
  assert.equal(removed.code, 1, removed.out); assert.match(removed.out, /FAIL ThreadGoal changed or removed/);
});
