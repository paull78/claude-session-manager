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
