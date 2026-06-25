// plugin/scripts/core/slug.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { slugify } = require('./slug');

test('slugify lowercases and hyphenates', () => {
  assert.equal(slugify('Add OAuth Login'), 'add-oauth-login');
});

test('slugify strips punctuation and collapses separators', () => {
  assert.equal(slugify('Foo / Bar!!  Baz'), 'foo-bar-baz');
});

test('slugify trims leading/trailing hyphens', () => {
  assert.equal(slugify('  --Hello--  '), 'hello');
});

test('slugify falls back to "untitled" for empty input', () => {
  assert.equal(slugify('   '), 'untitled');
  assert.equal(slugify('!!!'), 'untitled');
});
