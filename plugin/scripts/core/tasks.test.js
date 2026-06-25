// plugin/scripts/core/tasks.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseTaskFile, setTaskInContent } = require('./tasks');

const SAMPLE = [
  '# Task 01: Example',
  '',
  '## Acceptance Criteria',
  '- [ ] criterion one',
  '- [x] criterion two',
  '',
  '## Steps',
  '- [ ] step one',
  '- [X] step two',
  '',
  '## Sanity Checks',
  '- [ ] not counted',
  '',
].join('\n');

test('parseTaskFile counts only Acceptance Criteria + Steps boxes', () => {
  const result = parseTaskFile(SAMPLE);
  assert.equal(result.total, 4);
  assert.equal(result.done, 2);
});

test('parseTaskFile records section, text, done, and line for each item', () => {
  const result = parseTaskFile(SAMPLE);
  assert.deepEqual(result.items[0], { section: 'Acceptance Criteria', text: 'criterion one', done: false, line: 4 });
  assert.equal(result.items[1].done, true);
  assert.equal(result.items[3].section, 'Steps');
  assert.equal(result.items[3].done, true); // "[X]" upper-case counts as done
});

test('parseTaskFile returns zero totals when no counted sections', () => {
  const result = parseTaskFile('# Title\n\njust prose, no checkboxes\n');
  assert.deepEqual(result, { items: [], done: 0, total: 0 });
});

test('setTaskInContent marks a step done without touching other lines', () => {
  const updated = setTaskInContent(SAMPLE, 2, true); // 3rd counted box = "step one"
  const reparsed = parseTaskFile(updated);
  assert.equal(reparsed.items[2].done, true);
  assert.equal(reparsed.done, 3);
  assert.ok(updated.includes('- [x] step one'));
  assert.ok(updated.includes('- [ ] not counted')); // untouched
});

test('setTaskInContent can clear a checkbox', () => {
  const updated = setTaskInContent(SAMPLE, 1, false); // "criterion two" x -> space
  assert.equal(parseTaskFile(updated).items[1].done, false);
});

test('setTaskInContent throws on out-of-range index', () => {
  assert.throws(() => setTaskInContent(SAMPLE, 99, true), /index 99 out of range/);
});
