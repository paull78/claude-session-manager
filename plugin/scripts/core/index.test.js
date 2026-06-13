// plugin/scripts/core/index.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const core = require('./index');

test('index re-exports the public core functions', () => {
  for (const name of ['parseTaskFile', 'setTaskInContent', 'parseTasksDir',
    'composeCheckpoint', 'parseCheckpoint', 'writeCheckpoint',
    'computeValidity', 'readResumeContext', 'writeFileAtomic',
    'nextSessionNumber', 'appendSessionEntry',
    'slugify', 'prdDir', 'ensurePrdDir', 'listTaskFiles', 'listPrds',
    'ensureIgnored', 'centralPrdDir', 'snapshotPrd', 'mirror']) {
    assert.equal(typeof core[name], 'function', `${name} should be exported`);
  }
});
