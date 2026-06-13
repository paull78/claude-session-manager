// plugin/scripts/core/resume.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { computeValidity, readResumeContext } = require('./resume');
const { writeCheckpoint } = require('./checkpoint');

test('computeValidity returns drifted on branch mismatch', () => {
  const v = computeValidity({ branch: 'feature/x', checkpointed: '2026-06-13T10:00:00Z' },
    { currentBranch: 'main', now: new Date('2026-06-13T11:00:00Z') });
  assert.equal(v, 'drifted');
});

test('computeValidity returns stale when old but same branch', () => {
  const v = computeValidity({ branch: 'main', checkpointed: '2026-06-01T00:00:00Z' },
    { currentBranch: 'main', now: new Date('2026-06-13T00:00:00Z'), staleDays: 3 });
  assert.equal(v, 'stale');
});

test('computeValidity returns fresh when recent and same branch', () => {
  const v = computeValidity({ branch: 'main', checkpointed: '2026-06-13T09:00:00Z' },
    { currentBranch: 'main', now: new Date('2026-06-13T11:00:00Z'), staleDays: 3 });
  assert.equal(v, 'fresh');
});

test('computeValidity returns fresh when checkpoint has no timestamp', () => {
  // A checkpoint with no `checkpointed` field has unknown age and must not be flagged stale.
  const v = computeValidity({ branch: 'main' }, { currentBranch: 'main', now: new Date() });
  assert.equal(v, 'fresh');
});

test('readResumeContext throws when checkpoint.md is missing', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-resume-'));
  assert.throws(
    () => readResumeContext(dir, { currentBranch: 'main', now: new Date() }),
    /No checkpoint\.md found/
  );
});

test('readResumeContext bundles progress, checkpoint sections, and validity', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-resume-'));
  fs.writeFileSync(path.join(dir, 'task-01.md'), '## Steps\n- [x] a\n- [ ] b\n');
  writeCheckpoint(dir, {
    branch: 'main', lastCommit: 'c', uncommittedChanges: false, checkpointed: '2026-06-13T10:00:00Z',
    prdFiles: ['prd.md'], context: 'ctx', currentState: 's', nextAction: 'do next',
    keyFiles: '- f', decisions: ['d1'], blockers: [], notes: [],
  });
  const bundle = readResumeContext(dir, { currentBranch: 'main', now: new Date('2026-06-13T11:00:00Z') });
  assert.equal(bundle.progress.done, 1);
  assert.equal(bundle.progress.total, 2);
  assert.equal(bundle.checkpoint.nextAction, 'do next');
  assert.equal(bundle.validity, 'fresh');
  assert.equal(bundle.validityDetails.checkpointBranch, 'main');
});
