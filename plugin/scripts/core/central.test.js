// plugin/scripts/core/central.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { repoSlugFromRemote, findActivePrds, composeReminder, archiveSession } = require('./central');
const { writeMeta, defaultMeta, applyBranchUpdate, readMeta } = require('./meta');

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

test('archiveSession copies the transcript, appends a root session-log, and records the session id', () => {
  const central = tmp();
  seedPrd(central, 'repo-a', 'auth', { title: 'Auth', branch: 'main', done: 1, total: 3 });
  const transcript = path.join(tmp(), 't.jsonl');
  fs.writeFileSync(transcript, '{"type":"user"}\n{"type":"assistant"}\n');

  const res = archiveSession({
    centralRoot: central, repoSlug: 'repo-a', prdId: 'auth', branch: 'main',
    sessionId: 'sess-9', transcriptPath: transcript, now: '2026-06-15T12:00:00Z',
  });
  assert.equal(res.transcriptArchived, true);

  const centralPrd = path.join(central, 'repos', 'repo-a', 'prds', 'auth');
  assert.ok(fs.existsSync(path.join(centralPrd, 'transcripts', 'sess-9.jsonl')));
  const log = fs.readFileSync(path.join(centralPrd, 'session-log.md'), 'utf8');
  assert.match(log, /## Session 1 — 2026-06-15T12:00:00Z/);
  assert.match(log, /sess-9\.jsonl/);
  const meta = readMeta(centralPrd);
  assert.deepEqual(meta.sessionIds, ['sess-9']);
  assert.equal(meta.updatedAt, '2026-06-15T12:00:00Z');
});

test('archiveSession is a no-op for an untracked PRD (no meta.json)', () => {
  const central = tmp();
  const res = archiveSession({
    centralRoot: central, repoSlug: 'repo-a', prdId: 'ghost', branch: 'main',
    sessionId: 'sess-1', transcriptPath: null, now: 'T',
  });
  assert.equal(res.skipped, true);
  assert.ok(!fs.existsSync(path.join(central, 'repos', 'repo-a', 'prds', 'ghost')));
});

test('archiveSession still logs when the transcript is missing/unreadable', () => {
  const central = tmp();
  seedPrd(central, 'repo-a', 'auth', { title: 'Auth', branch: 'main', done: 0, total: 2 });
  const res = archiveSession({
    centralRoot: central, repoSlug: 'repo-a', prdId: 'auth', branch: 'main',
    sessionId: 'sess-2', transcriptPath: '/no/such/file.jsonl', now: 'T2',
  });
  assert.equal(res.transcriptArchived, false);
  const centralPrd = path.join(central, 'repos', 'repo-a', 'prds', 'auth');
  assert.match(fs.readFileSync(path.join(centralPrd, 'session-log.md'), 'utf8'), /## Session 1 — T2/);
  assert.deepEqual(readMeta(centralPrd).sessionIds, ['sess-2']);
});

test('archiveSession rejects a path-unsafe sessionId', () => {
  const central = tmp();
  seedPrd(central, 'repo-a', 'auth', { title: 'Auth', branch: 'main' });
  assert.throws(
    () => archiveSession({ centralRoot: central, repoSlug: 'repo-a', prdId: 'auth', branch: 'main', sessionId: '../evil', transcriptPath: null }),
    /path-safe segment/,
  );
});

test('archiveSession rejects an empty sessionId', () => {
  const central = tmp();
  seedPrd(central, 'repo-a', 'auth', { title: 'Auth', branch: 'main' });
  assert.throws(
    () => archiveSession({ centralRoot: central, repoSlug: 'repo-a', prdId: 'auth', branch: 'main', sessionId: '', transcriptPath: null }),
    /non-empty path-safe segment/,
  );
});

test('findActivePrds skips a PRD dir with corrupt meta.json', () => {
  const central = tmp();
  seedPrd(central, 'repo-a', 'good', { title: 'Good', branch: 'main', done: 1, total: 2 });
  const badPrd = path.join(central, 'repos', 'repo-a', 'prds', 'bad');
  fs.mkdirSync(badPrd, { recursive: true });
  fs.writeFileSync(path.join(badPrd, 'meta.json'), '{not json');
  assert.deepEqual(findActivePrds(central, 'repo-a', 'main').map((p) => p.prdId), ['good']);
});

test('composeReminder strips newlines from a title to keep one line', () => {
  const line = composeReminder([{ prdId: 'a', title: 'Multi\nLine', done: 1, total: 2 }], 'main');
  assert.ok(!line.includes('\n'));
  assert.match(line, /Tracking PRD "Multi Line" on main/);
});
