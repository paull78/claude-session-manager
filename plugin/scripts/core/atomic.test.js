// plugin/scripts/core/atomic.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { writeFileAtomic } = require('./atomic');

test('writeFileAtomic writes content and leaves no temp file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-atomic-'));
  const target = path.join(dir, 'out.md');
  writeFileAtomic(target, 'hello\n');
  assert.equal(fs.readFileSync(target, 'utf8'), 'hello\n');
  const leftovers = fs.readdirSync(dir).filter((n) => n !== 'out.md');
  assert.deepEqual(leftovers, []);
});

test('writeFileAtomic overwrites an existing file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-atomic-'));
  const target = path.join(dir, 'out.md');
  writeFileAtomic(target, 'first\n');
  writeFileAtomic(target, 'second\n');
  assert.equal(fs.readFileSync(target, 'utf8'), 'second\n');
});
