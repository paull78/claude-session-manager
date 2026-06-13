// plugin/scripts/core/checkpoint.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { composeCheckpoint, parseCheckpoint } = require('./checkpoint');

const INPUT = {
  branch: 'feature/auth',
  lastCommit: 'Add JWT signing',
  uncommittedChanges: false,
  checkpointed: '2026-06-13T14:30:00Z',
  prdFiles: ['prd.md', 'task-01-tokens.md'],
  context: 'Building auth.',
  currentState: 'JWT signing done.',
  nextAction: 'Add refresh rotation.',
  keyFiles: '- src/auth/token.js',
  decisions: ['RS256 over HS256'],
  blockers: ['Redis pool not configured'],
  notes: [],
};

test('composeCheckpoint round-trips through parseCheckpoint', () => {
  const md = composeCheckpoint(INPUT);
  const { data, sections, prdFiles } = parseCheckpoint(md);
  assert.equal(data.branch, 'feature/auth');
  assert.equal(data.uncommitted_changes, false);
  assert.equal(data.checkpointed, '2026-06-13T14:30:00Z');
  assert.deepEqual(prdFiles, ['prd.md', 'task-01-tokens.md']);
  assert.equal(sections.context, 'Building auth.');
  assert.equal(sections.nextAction, 'Add refresh rotation.');
  assert.deepEqual(sections.decisions, ['RS256 over HS256']);
  assert.deepEqual(sections.notes, []);
});

test('composeCheckpoint defaults checkpointed when omitted', () => {
  const md = composeCheckpoint({ ...INPUT, checkpointed: undefined });
  const { data } = parseCheckpoint(md);
  assert.match(data.checkpointed, /^\d{4}-\d{2}-\d{2}T/);
});

test('parseCheckpoint does not extract keyFiles ordered list as prdFiles', () => {
  // keyFiles prose contains an ordered list that must NOT be treated as PRD files.
  const input = {
    ...INPUT,
    prdFiles: ['prd.md'],
    keyFiles: '1. src/a.js\n2. src/b.js',
  };
  const md = composeCheckpoint(input);
  const { prdFiles } = parseCheckpoint(md);
  assert.deepEqual(prdFiles, ['prd.md']);
});

test('composeCheckpoint strips leading "- " from list items to avoid double-bullets', () => {
  const md = composeCheckpoint({ ...INPUT, decisions: ['- foo'] });
  const { sections } = parseCheckpoint(md);
  assert.deepEqual(sections.decisions, ['foo']);
});
