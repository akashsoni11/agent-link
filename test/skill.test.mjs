// Boundary owner: skills/agent-link/SKILL.md frontmatter must be valid YAML, because strict loaders (Codex)
// drop a skill whose frontmatter fails to parse. A plain (unquoted) scalar may not contain ": " or " #".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('agent-link skill: frontmatter is valid YAML with a name and a quoted-or-plain-safe description', () => {
  const text = readFileSync('skills/agent-link/SKILL.md', 'utf8');
  const m = /^---\n([\s\S]*?)\n---\n/.exec(text);
  assert.ok(m, 'frontmatter block');
  const fields = Object.fromEntries(m[1].split('\n').map(l => { const i = l.indexOf(': '); return [l.slice(0, i), l.slice(i + 2)]; }));
  assert.equal(fields.name, 'agent-link');
  for (const [k, v] of Object.entries(fields)) {
    const quoted = /^"(?:[^"\\]|\\.)*"$/.test(v) || /^'(?:[^']|'')*'$/.test(v);
    if (!quoted) assert.ok(!v.includes(': ') && !v.includes(' #') && !/^[\[{&*!|>%@`'"]/.test(v), `${k}: plain scalar is not valid YAML: ${v}`);
  }
  assert.match(fields.description, /^"Use when /);
});
