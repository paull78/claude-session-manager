// plugin/scripts/core/format-contract.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseTaskFile } = require('./tasks');

const SKILLS = path.join(__dirname, '..', '..', 'skills');
const TASK_TEMPLATE = path.join(SKILLS, 'breaking-down-tasks', 'references', 'task-template.md');
const PRD_TEMPLATE = path.join(SKILLS, 'authoring-a-prd', 'references', 'prd-template.md');

test('task template exists and is parseable by the counted-section parser', () => {
  const content = fs.readFileSync(TASK_TEMPLATE, 'utf8');
  const parsed = parseTaskFile(content);
  // 1 box under Acceptance Criteria + 2 under Steps = 3 counted; none done.
  assert.equal(parsed.total, 3);
  assert.equal(parsed.done, 0);
});

test('task template does NOT count Sanity / Quick Test Quality boxes as progress', () => {
  const content = fs.readFileSync(TASK_TEMPLATE, 'utf8');
  const parsed = parseTaskFile(content);
  const sections = new Set(parsed.items.map((it) => it.section));
  assert.deepEqual([...sections].sort(), ['Acceptance Criteria', 'Steps']);
  // The template has 4 non-counted boxes (2 Sanity + 2 Quick Test Quality);
  // if any were counted, total would exceed 3.
  assert.equal(parsed.total, 3);
});

test('PRD template carries the fixed section set in order', () => {
  const content = fs.readFileSync(PRD_TEMPLATE, 'utf8');
  const headings = [
    '## Problem Statement',
    '## Solution',
    '## Acceptance Criteria',
    '## Architecture Decisions',
    '## Interface Contracts',
    '## Testing Decisions',
    '## Risks & Open Questions',
    '## Out of Scope',
  ];
  let pos = 0;
  for (const heading of headings) {
    const found = content.indexOf(heading, pos);
    assert.ok(found !== -1, `PRD template must contain "${heading}" after position ${pos}`);
    pos = found + heading.length;
  }
});
