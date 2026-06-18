// plugin/scripts/core/gitignore.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ensureIgnored, BEGIN } = require('./gitignore');

function repo() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'sm-gi-'));
}

test('creates .gitignore with a marked block when none exists', () => {
  const r = repo();
  const res = ensureIgnored(r, '.session-manager/');
  assert.equal(res.changed, true);
  const content = fs.readFileSync(path.join(r, '.gitignore'), 'utf8');
  assert.ok(content.includes(BEGIN));
  assert.ok(content.includes('.session-manager/'));
});

test('appends to an existing .gitignore without clobbering it', () => {
  const r = repo();
  fs.writeFileSync(path.join(r, '.gitignore'), 'node_modules\n');
  ensureIgnored(r, '.session-manager/');
  const content = fs.readFileSync(path.join(r, '.gitignore'), 'utf8');
  assert.ok(content.startsWith('node_modules\n'));
  assert.ok(content.includes('.session-manager/'));
});

test('is idempotent — second call makes no change', () => {
  const r = repo();
  ensureIgnored(r, '.session-manager/');
  const res2 = ensureIgnored(r, '.session-manager/');
  assert.equal(res2.changed, false);
  const occurrences = fs.readFileSync(path.join(r, '.gitignore'), 'utf8')
    .split('\n').filter((l) => l === '.session-manager/').length;
  assert.equal(occurrences, 1);
});

test('treats a pre-existing manual ignore as satisfied', () => {
  const r = repo();
  fs.writeFileSync(path.join(r, '.gitignore'), '.session-manager/\n');
  const res = ensureIgnored(r, '.session-manager/');
  assert.equal(res.changed, false);
});

test('ensureIgnored treats existing variant forms as already-ignored (no duplicate block)', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-gi-var-'));
  fs.writeFileSync(path.join(repo, '.gitignore'), 'node_modules\n/.session-manager\n');
  const res = ensureIgnored(repo, '.session-manager/');
  assert.equal(res.changed, false);
  assert.ok(!fs.readFileSync(path.join(repo, '.gitignore'), 'utf8').includes('>>> session-manager'));
});
