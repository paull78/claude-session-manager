// plugin/scripts/core/meta.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  defaultMeta, readMeta, writeMeta, applyBranchUpdate, applyFields, rollup, metaFilePath,
} = require('./meta');

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'sm-meta-'));
}

test('defaultMeta has the documented shape', () => {
  const m = defaultMeta();
  assert.equal(m.schemaVersion, 1);
  assert.equal(m.status, 'active');
  assert.deepEqual(m.branchTasks, {});
  assert.deepEqual(m.sessionIds, []);
  assert.equal(m.decisionCount, 0);
  assert.equal(m.title, null);
  assert.equal(m.createdAt, null);
});

test('readMeta returns a default when the file is absent', () => {
  const dir = tmp();
  assert.deepEqual(readMeta(dir), defaultMeta());
});

test('readMeta returns a default when the file is corrupt', () => {
  const dir = tmp();
  fs.writeFileSync(metaFilePath(dir), 'not json {{{{');
  assert.deepEqual(readMeta(dir), defaultMeta());
});

test('writeMeta then readMeta round-trips and creates the dir', () => {
  const dir = path.join(tmp(), 'nested', 'prd');
  const m = { ...defaultMeta(), title: 'Auth' };
  const p = writeMeta(dir, m);
  assert.equal(p, metaFilePath(dir));
  assert.ok(fs.existsSync(p));
  assert.equal(readMeta(dir).title, 'Auth');
});

test('readMeta backfills missing keys from defaults', () => {
  const dir = tmp();
  fs.writeFileSync(metaFilePath(dir), JSON.stringify({ title: 'X' }));
  const m = readMeta(dir);
  assert.equal(m.title, 'X');
  assert.equal(m.status, 'active');
  assert.deepEqual(m.sessionIds, []);
});

test('applyBranchUpdate sets a branch entry without mutating the input', () => {
  const m = defaultMeta();
  const next = applyBranchUpdate(m, {
    branch: 'main', tasks: [{ text: 'a', done: true }], done: 1, total: 2, updatedAt: '2026-06-15T00:00:00Z',
  });
  assert.deepEqual(m.branchTasks, {}); // original untouched
  assert.deepEqual(next.branchTasks.main, {
    tasks: [{ text: 'a', done: true }], done: 1, total: 2, updatedAt: '2026-06-15T00:00:00Z',
  });
});

test('applyFields sets scalars, appends a new sessionId, and sets createdAt only once', () => {
  let m = defaultMeta();
  m = applyFields(m, { title: 'Auth', status: 'active', primaryRepo: 'repo-a', createdAt: 'T1', updatedAt: 'T1', sessionId: 's1' });
  assert.equal(m.title, 'Auth');
  assert.equal(m.createdAt, 'T1');
  assert.deepEqual(m.sessionIds, ['s1']);
  m = applyFields(m, { createdAt: 'T2', updatedAt: 'T2', sessionId: 's1' }); // dup id, later createdAt
  assert.equal(m.createdAt, 'T1'); // unchanged
  assert.equal(m.updatedAt, 'T2');
  assert.deepEqual(m.sessionIds, ['s1']); // no duplicate
  m = applyFields(m, { sessionId: 's2', completedAt: 'T3', status: 'completed' });
  assert.deepEqual(m.sessionIds, ['s1', 's2']);
  assert.equal(m.completedAt, 'T3');
  assert.equal(m.status, 'completed');
});

test('applyFields sets decisionCount including zero', () => {
  let m = applyFields(defaultMeta(), { decisionCount: 5 });
  assert.equal(m.decisionCount, 5);
  m = applyFields(m, { decisionCount: 0 });
  assert.equal(m.decisionCount, 0);
});

test('rollup takes the max done/total across branches and lists them sorted', () => {
  let m = defaultMeta();
  m = applyBranchUpdate(m, { branch: 'main', tasks: [], done: 3, total: 12, updatedAt: 'T' });
  m = applyBranchUpdate(m, { branch: 'feature/x', tasks: [], done: 5, total: 12, updatedAt: 'T' });
  assert.deepEqual(rollup(m), { done: 5, total: 12, branches: ['feature/x', 'main'] });
});

const { countDecisions, rebuildMeta, findBranchDirs } = require('./meta');

function seedCentral() {
  const centralPrd = tmp();
  // prd snapshot
  fs.mkdirSync(path.join(centralPrd, 'prd'), { recursive: true });
  fs.writeFileSync(path.join(centralPrd, 'prd', 'v1.md'), '# Auth System\n\nbody\n');
  fs.writeFileSync(path.join(centralPrd, 'prd', 'v2.md'), '# Auth System\n\nmore\n');
  // main branch: 1/2 done, a session log with 2 decisions, a checkpoint with 1 decision
  const main = path.join(centralPrd, 'branches', 'main');
  fs.mkdirSync(main, { recursive: true });
  fs.writeFileSync(path.join(main, 'task-01-a.md'), '## Steps\n- [x] a\n- [ ] b\n');
  fs.writeFileSync(path.join(main, 'session-log.md'),
    '## Session 1 — 2026-06-10T00:00:00Z\n\n<decisions>\n- chose X\n- chose Y\n</decisions>\n\n---\n');
  fs.writeFileSync(path.join(main, 'checkpoint.md'),
    'checkpointed: 2026-06-12T00:00:00Z\n\n<decisions>\n- chose Z\n</decisions>\n');
  // nested branch: feature/x with 2/2 done
  const feat = path.join(centralPrd, 'branches', 'feature', 'x');
  fs.mkdirSync(feat, { recursive: true });
  fs.writeFileSync(path.join(feat, 'task-01-a.md'), '## Steps\n- [x] a\n- [x] b\n');
  fs.writeFileSync(path.join(feat, 'checkpoint.md'), 'checkpointed: 2026-06-14T00:00:00Z\n');
  // transcripts → sessionIds
  fs.mkdirSync(path.join(centralPrd, 'transcripts'), { recursive: true });
  fs.writeFileSync(path.join(centralPrd, 'transcripts', 'sess-1.jsonl'), '{}\n');
  return centralPrd;
}

test('findBranchDirs discovers leaf branch dirs including nested names', () => {
  const centralPrd = seedCentral();
  assert.deepEqual(
    findBranchDirs(path.join(centralPrd, 'branches')),
    ['feature/x', 'main'],
  );
});

test('findBranchDirs records a leaf branch that is also a parent of a nested branch', () => {
  const root = tmp();
  fs.mkdirSync(path.join(root, 'feature', 'x'), { recursive: true });
  fs.writeFileSync(path.join(root, 'feature', 'checkpoint.md'), 'checkpointed: T\n');
  fs.writeFileSync(path.join(root, 'feature', 'x', 'checkpoint.md'), 'checkpointed: T\n');
  assert.deepEqual(findBranchDirs(root), ['feature', 'feature/x']);
});

test('countDecisions sums decision bullets across checkpoint + session logs', () => {
  const centralPrd = seedCentral();
  assert.equal(countDecisions(centralPrd), 3); // 2 in log + 1 in checkpoint
});

test('rebuildMeta reconstructs branchTasks, title, counts, sessionIds, and dates', () => {
  const centralPrd = seedCentral();
  const m = rebuildMeta(centralPrd, { repoSlug: 'repo-a' });
  assert.equal(m.title, 'Auth System');
  assert.equal(m.primaryRepo, 'repo-a');
  assert.equal(m.decisionCount, 3);
  assert.deepEqual(m.sessionIds, ['sess-1']);
  assert.equal(m.branchTasks.main.done, 1);
  assert.equal(m.branchTasks.main.total, 2);
  assert.deepEqual(m.branchTasks.main.tasks, [{ text: 'a', done: true }, { text: 'b', done: false }]);
  assert.equal(m.branchTasks['feature/x'].done, 2);
  assert.equal(m.branchTasks.main.updatedAt, '2026-06-12T00:00:00Z'); // checkpoint date (no later log)
  assert.equal(m.createdAt, '2026-06-10T00:00:00Z'); // earliest date seen
  assert.equal(m.updatedAt, '2026-06-14T00:00:00Z'); // latest date seen
});

test('rebuildMeta preserves status and completedAt from an existing meta', () => {
  const centralPrd = seedCentral();
  writeMeta(centralPrd, { ...defaultMeta(), status: 'completed', completedAt: 'DONE' });
  const m = rebuildMeta(centralPrd, { repoSlug: 'repo-a' });
  assert.equal(m.status, 'completed');
  assert.equal(m.completedAt, 'DONE');
});
