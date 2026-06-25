// plugin/scripts/core/workingcopy.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { prdDir, ensurePrdDir, listTaskFiles, WORKING_DIR } = require('./workingcopy');

test('prdDir composes <repoRoot>/.session-manager/<slug>', () => {
  assert.equal(prdDir('/repo', 'my-prd'), path.join('/repo', WORKING_DIR, 'my-prd'));
});

test('ensurePrdDir creates the nested directory and returns it', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-wc-'));
  const dir = ensurePrdDir(repo, 'my-prd');
  assert.ok(fs.existsSync(dir));
  assert.equal(dir, prdDir(repo, 'my-prd'));
});

test('listTaskFiles returns only task-*.md, sorted', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-wc-'));
  const dir = ensurePrdDir(repo, 'p');
  fs.writeFileSync(path.join(dir, 'task-02-b.md'), 'x');
  fs.writeFileSync(path.join(dir, 'task-01-a.md'), 'x');
  fs.writeFileSync(path.join(dir, 'prd.md'), 'x');
  fs.writeFileSync(path.join(dir, 'checkpoint.md'), 'x');
  assert.deepEqual(listTaskFiles(dir), ['task-01-a.md', 'task-02-b.md']);
});

test('listTaskFiles returns [] for a missing directory', () => {
  assert.deepEqual(listTaskFiles('/no/such/dir'), []);
});
