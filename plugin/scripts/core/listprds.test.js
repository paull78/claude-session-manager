// plugin/scripts/core/listprds.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { listPrds, ensurePrdDir } = require('./workingcopy');

test('listPrds returns sorted slugs of dirs containing prd.md', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-lp-'));
  const b = ensurePrdDir(repo, 'b-prd');
  fs.writeFileSync(path.join(b, 'prd.md'), '# b\n');
  const a = ensurePrdDir(repo, 'a-prd');
  fs.writeFileSync(path.join(a, 'prd.md'), '# a\n');
  ensurePrdDir(repo, 'scratch'); // no prd.md -> excluded
  assert.deepEqual(listPrds(repo), ['a-prd', 'b-prd']);
});

test('listPrds returns [] when .session-manager is absent', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-lp-'));
  assert.deepEqual(listPrds(repo), []);
});
