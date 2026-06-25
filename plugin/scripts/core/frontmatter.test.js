// plugin/scripts/core/frontmatter.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseFrontmatter, serializeFrontmatter } = require('./frontmatter');

test('parseFrontmatter splits frontmatter and body', () => {
  const input = '---\nbranch: feature/x\nuncommitted_changes: true\n---\n\nbody line\n';
  const { data, body } = parseFrontmatter(input);
  assert.equal(data.branch, 'feature/x');
  assert.equal(data.uncommitted_changes, true);
  assert.equal(body, 'body line\n');
});

test('parseFrontmatter returns empty data when no frontmatter', () => {
  const { data, body } = parseFrontmatter('no frontmatter here\n');
  assert.deepEqual(data, {});
  assert.equal(body, 'no frontmatter here\n');
});

test('serializeFrontmatter round-trips known keys', () => {
  const text = serializeFrontmatter({ branch: 'main', uncommitted_changes: false });
  const { data } = parseFrontmatter(text + '\nbody\n');
  assert.equal(data.branch, 'main');
  assert.equal(data.uncommitted_changes, false);
});

test('parseFrontmatter round-trips a value containing a colon (e.g. commit message)', () => {
  // The first-colon split must preserve colons in values such as "feat: add auth".
  const text = serializeFrontmatter({ last_commit: 'feat: add auth' });
  const { data } = parseFrontmatter(text + '\nbody\n');
  assert.equal(data.last_commit, 'feat: add auth');
});
