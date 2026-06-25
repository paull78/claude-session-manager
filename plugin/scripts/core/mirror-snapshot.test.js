// plugin/scripts/core/mirror-snapshot.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { centralPrdDir, latestPrdVersion, snapshotPrd } = require('./mirror');

test('centralPrdDir composes the keyed central path', () => {
  assert.equal(
    centralPrdDir('/central', 'repo-a', 'my-prd'),
    path.join('/central', 'repos', 'repo-a', 'prds', 'my-prd'),
  );
});

test('snapshotPrd writes v1 on first call', () => {
  const cp = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-snap-'));
  const res = snapshotPrd(cp, '# PRD\nbody\n');
  assert.equal(res.version, 1);
  assert.equal(res.changed, true);
  assert.equal(fs.readFileSync(path.join(cp, 'prd', 'v1.md'), 'utf8'), '# PRD\nbody\n');
});

test('snapshotPrd does not bump version when content is unchanged', () => {
  const cp = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-snap-'));
  snapshotPrd(cp, 'same\n');
  const res = snapshotPrd(cp, 'same\n');
  assert.equal(res.version, 1);
  assert.equal(res.changed, false);
  assert.equal(latestPrdVersion(path.join(cp, 'prd')), 1);
});

test('snapshotPrd bumps to v2 when content changes', () => {
  const cp = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-snap-'));
  snapshotPrd(cp, 'one\n');
  const res = snapshotPrd(cp, 'two\n');
  assert.equal(res.version, 2);
  assert.equal(res.changed, true);
  assert.equal(fs.readFileSync(path.join(cp, 'prd', 'v2.md'), 'utf8'), 'two\n');
});
