// plugin/scripts/core/tasks-dir.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseTasksDir } = require('./tasks');

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'sm-tasks-'));
}

test('parseTasksDir aggregates across task files in filename order', () => {
  const dir = tmpDir();
  fs.writeFileSync(path.join(dir, 'task-02-b.md'), '## Steps\n- [ ] b1\n- [x] b2\n');
  fs.writeFileSync(path.join(dir, 'task-01-a.md'), '## Steps\n- [x] a1\n');
  fs.writeFileSync(path.join(dir, 'prd.md'), '# not a task file\n- [ ] ignored\n');
  const result = parseTasksDir(dir);
  assert.equal(result.total, 3);
  assert.equal(result.done, 2);
  assert.equal(result.files.length, 2);
  assert.equal(result.files[0].file, 'task-01-a.md'); // sorted
  assert.equal(result.files[1].file, 'task-02-b.md');
});

test('parseTasksDir returns empty aggregate for a dir with no task files', () => {
  const dir = tmpDir();
  fs.writeFileSync(path.join(dir, 'prd.md'), '# prd\n');
  assert.deepEqual(parseTasksDir(dir), { files: [], done: 0, total: 0 });
});
