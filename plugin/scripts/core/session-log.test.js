// plugin/scripts/core/session-log.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { nextSessionNumber, appendSessionEntry } = require('./session-log');

test('nextSessionNumber is 1 for an empty log', () => {
  assert.equal(nextSessionNumber(''), 1);
});

test('nextSessionNumber increments past the highest existing session', () => {
  const log = '## Session 1 — 2026-06-01T00:00:00Z\n\n---\n## Session 2 — 2026-06-02T00:00:00Z\n\n---\n';
  assert.equal(nextSessionNumber(log), 3);
});

test('appendSessionEntry adds a numbered block with sections', () => {
  const out = appendSessionEntry('', {
    date: '2026-06-13T10:00:00Z',
    context: 'Did work.',
    decisions: ['chose X'],
    blockers: [],
    notes: ['watch Y'],
  });
  assert.match(out, /## Session 1 — 2026-06-13T10:00:00Z/);
  assert.match(out, /<context>\nDid work\.\n<\/context>/);
  assert.match(out, /- chose X/);
  assert.match(out, /- watch Y/);
  assert.ok(!out.includes('<blockers>')); // empty section omitted
});
