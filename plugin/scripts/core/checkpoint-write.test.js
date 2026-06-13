// plugin/scripts/core/checkpoint-write.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { writeCheckpoint } = require('./checkpoint');

const BASE = {
  branch: 'main', lastCommit: 'c1', uncommittedChanges: false,
  prdFiles: ['prd.md'], context: 'ctx', currentState: 'state',
  nextAction: 'next', keyFiles: '- f', decisions: ['d1'], blockers: [], notes: [],
};

test('writeCheckpoint writes checkpoint.md', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-cp-'));
  const res = writeCheckpoint(dir, { ...BASE, checkpointed: '2026-06-13T10:00:00Z' });
  assert.equal(res.success, true);
  assert.ok(fs.existsSync(path.join(dir, 'checkpoint.md')));
  assert.ok(!fs.existsSync(path.join(dir, 'session-log.md'))); // no prior checkpoint to rotate
});

test('writeCheckpoint rotates a prior checkpoint into session-log.md', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-cp-'));
  writeCheckpoint(dir, { ...BASE, context: 'first', checkpointed: '2026-06-13T10:00:00Z' });
  writeCheckpoint(dir, { ...BASE, context: 'second', checkpointed: '2026-06-13T11:00:00Z' });
  const log = fs.readFileSync(path.join(dir, 'session-log.md'), 'utf8');
  assert.match(log, /## Session 1/);
  assert.match(log, /first/);          // the first checkpoint's context was logged
  const current = fs.readFileSync(path.join(dir, 'checkpoint.md'), 'utf8');
  assert.match(current, /second/);     // checkpoint.md now holds the latest
});
