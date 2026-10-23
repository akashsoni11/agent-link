// Boundary owner: the watcher's decisions (what to qualify, when to admit, retry, wait for the owner, notify),
// with the real-binary checks replaced by scripted steps. scripts/watch-e2e.mjs runs the real steps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile, symlink, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { watchOnce, readStatus, baselineFor, NOTIFY_AFTER } from '../dist/codex-watch.js';
import { readAdmitted } from '../dist/admitted.js';

async function fixture(t, { daemon = '0.165.0', standalone = '0.164.0' } = {}) {
  await mkdir('.build/runtime', { recursive: true, mode: 0o700 });
  const dir = await mkdtemp(resolve('.build/runtime/cw-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const packages = join(dir, 'packages'), state = join(dir, 'state');
  const install = async (kind, version) => {
    const release = join(packages, kind, 'releases', `${version}-aarch64-apple-darwin`);
    await mkdir(join(release, 'bin'), { recursive: true }); await writeFile(join(release, 'bin', 'codex'), '');
    await rm(join(packages, kind, 'current'), { force: true }); await symlink(release, join(packages, kind, 'current'));
  };
  await install('app-server-daemon', daemon); await install('standalone', standalone);
  const f = { dir, packages, state, install, notes: [], ran: [], live: 'fail', compare: 'pass' };
  const steps = [
    { name: 'compare', run: async c => { f.ran.push(['compare', c.version]); return f.compare === 'differs' ? { ok: false, differs: true, detail: 'differs from 0.164.0:\nFAIL Thread changed' } : { ok: true, detail: 'unchanged' }; } },
    { name: 'lifecycle', run: async c => { f.ran.push(['lifecycle', c.version]); if (f.slow) await sleep(f.slow); return f.live === 'pass' ? { ok: true, detail: 'live passed' } : { ok: false, detail: 'superset unavailable' }; } },
  ];
  f.once = (extra = {}) => watchOnce({ state, packages, root: process.cwd(), steps, settleMs: 0, notify: (title, body) => { f.notes.push(title); }, ...extra });
  return f;
}

test('watcher: transient failures retry, notify once on the 3rd, then a passing run admits', async t => {
  const f = await fixture(t);
  for (let n = 1; n <= NOTIFY_AFTER + 1; n++) {
    await f.once();
    const s = readStatus(f.state)['0.165.0'];
    assert.equal(s.state, 'retrying'); assert.equal(s.failures, n); assert.match(s.reason, /^lifecycle: superset unavailable/);
    assert.deepEqual(readAdmitted(join(f.state, 'codex-admitted.json')), []);
    assert.deepEqual(f.notes, n < NOTIFY_AFTER ? [] : ['Codex 0.165.0 checks keep failing'], `after run ${n}`);
  }
  // The standalone 0.164.0 is admitted by the built-in range and is never qualified.
  assert.ok(f.ran.every(([, v]) => v === '0.165.0'));
  f.live = 'pass'; await f.once();
  const s = readStatus(f.state)['0.165.0'];
  assert.equal(s.state, 'admitted'); assert.equal(s.attempts, NOTIFY_AFTER + 2);
  const admitted = readAdmitted(join(f.state, 'codex-admitted.json'));
  assert.deepEqual(admitted.map(a => a.version), ['0.165.0']); assert.ok(existsSync(admitted[0].evidence));
  assert.deepEqual(f.notes, ['Codex 0.165.0 checks keep failing', 'Codex 0.165.0 admitted']);
  // Unchanged install: a no-op run.
  const ran = f.ran.length; await f.once();
  assert.equal(f.ran.length, ran); assert.equal(f.notes.length, 2);
});

test('watcher: a protocol difference waits for the owner, notifies once, and is not re-run until reset', async t => {
  const f = await fixture(t); f.compare = 'differs';
  await f.once();
  const s = readStatus(f.state)['0.165.0'];
  assert.equal(s.state, 'needs-owner'); assert.match(s.reason, /FAIL Thread changed/);
  assert.deepEqual(f.ran, [['compare', '0.165.0']], 'live checks never run after a difference');
  assert.deepEqual(f.notes, ['Codex 0.165.0 needs your review']);
  await f.once(); await f.once({ force: '0.165.0' });
  assert.deepEqual(f.ran, [['compare', '0.165.0']]); assert.equal(f.notes.length, 1);
  assert.deepEqual(readAdmitted(join(f.state, 'codex-admitted.json')), []);
  // A newer release is qualified independently.
  await f.install('app-server-daemon', '0.165.1'); f.compare = 'pass'; f.live = 'pass';
  await f.once();
  assert.deepEqual(readAdmitted(join(f.state, 'codex-admitted.json')).map(a => a.version), ['0.165.1']);
  assert.equal(readStatus(f.state)['0.165.0'].state, 'needs-owner');
});

test('watcher: runs never overlap, and a lock left by a dead process is taken over', async t => {
  const f = await fixture(t); f.live = 'pass'; f.slow = 300;
  await Promise.all([f.once(), f.once()]);
  assert.deepEqual(f.ran.filter(([s]) => s === 'compare').length, 1);
  assert.equal(existsSync(join(f.state, 'codex-watch.lock')), false);
  await f.install('app-server-daemon', '0.166.0');
  await writeFile(join(f.state, 'codex-watch.lock'), '999999'); f.slow = 0;
  await f.once();
  assert.equal(readStatus(f.state)['0.166.0'].state, 'admitted');
});

test('watcher: a missing binary is retried, not admitted', async t => {
  const f = await fixture(t); f.live = 'pass';
  await rm(join(f.packages, 'app-server-daemon', 'releases', '0.165.0-aarch64-apple-darwin', 'bin', 'codex'));
  await f.once();
  assert.equal(readStatus(f.state)['0.165.0'].state, 'retrying'); assert.deepEqual(f.ran, []);
});

test('watcher: the baseline is the newest admitted release below the candidate', () => {
  assert.equal(baselineFor('0.165.0', ['0.154.0', '0.163.0', '0.164.0', '0.165.0'], []), '0.164.0');
  assert.equal(baselineFor('0.166.0', ['0.164.0', '0.165.0'], [{ version: '0.165.0' }]), '0.165.0');
  assert.equal(baselineFor('0.166.0', ['0.164.0', '0.165.0'], []), '0.164.0', 'an unadmitted release is never a baseline');
  assert.equal(baselineFor('0.154.0', ['0.154.0', '0.163.0', '0.164.0'], []), '0.164.0', 'older candidate: newest admitted');
  assert.equal(baselineFor('0.165.0', ['0.161.0'], []), undefined);
});
