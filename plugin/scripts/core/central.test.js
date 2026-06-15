// plugin/scripts/core/central.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { repoSlugFromRemote, findActivePrds, composeReminder } = require('./central');
const { writeMeta, defaultMeta, applyBranchUpdate } = require('./meta');

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'sm-central-'));
}

function seedPrd(centralRoot, repoSlug, prdId, { status = 'active', title, branch, done = 0, total = 0 }) {
  const centralPrd = path.join(centralRoot, 'repos', repoSlug, 'prds', prdId);
  let m = { ...defaultMeta(), title: title || prdId, status };
  if (branch) m = applyBranchUpdate(m, { branch, tasks: [], done, total, updatedAt: 'T' });
  writeMeta(centralPrd, m);
}

test('repoSlugFromRemote: https, ssh, trailing slash, .git, and basename fallback', () => {
  assert.equal(repoSlugFromRemote('https://github.com/acme/Cool-Repo.git', '/x'), 'cool-repo');
  assert.equal(repoSlugFromRemote('git@github.com:acme/Cool-Repo.git', '/x'), 'cool-repo');
  assert.equal(repoSlugFromRemote('https://example.com/acme/repo/', '/x'), 'repo');
  assert.equal(repoSlugFromRemote('', '/home/me/My Project'), 'my-project');
  assert.equal(repoSlugFromRemote(null, '/home/me/proj'), 'proj');
});

test('findActivePrds returns only active PRDs that have a checklist on the branch', () => {
  const central = tmp();
  seedPrd(central, 'repo-a', 'auth', { title: 'Auth', branch: 'main', done: 3, total: 12 });
  seedPrd(central, 'repo-a', 'billing', { title: 'Billing', branch: 'main', status: 'completed', done: 8, total: 8 });
  seedPrd(central, 'repo-a', 'search', { title: 'Search', branch: 'feature/x', done: 1, total: 4 }); // other branch
  const prds = findActivePrds(central, 'repo-a', 'main');
  assert.deepEqual(prds, [{ prdId: 'auth', title: 'Auth', done: 3, total: 12 }]);
});

test('findActivePrds returns [] when the repo has no central store', () => {
  assert.deepEqual(findActivePrds(tmp(), 'nope', 'main'), []);
});

test('composeReminder: empty, single, and multiple', () => {
  assert.equal(composeReminder([], 'main'), '');
  assert.match(
    composeReminder([{ prdId: 'auth', title: 'Auth', done: 3, total: 12 }], 'main'),
    /Tracking PRD "Auth" on main: 3\/12 done\..*\/session-manager:save.*\/session-manager:close/,
  );
  const multi = composeReminder(
    [{ prdId: 'a', title: 'A', done: 1, total: 2 }, { prdId: 'b', title: 'B', done: 0, total: 5 }],
    'main',
  );
  assert.match(multi, /2 tracked PRDs on main: "A" 1\/2, "B" 0\/5\./);
});
