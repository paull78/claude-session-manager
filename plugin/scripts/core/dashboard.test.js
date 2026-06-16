// plugin/scripts/core/dashboard.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { listAllPrds, readPrdDetail } = require('./dashboard');
const { writeMeta, defaultMeta, applyBranchUpdate, applyFields } = require('./meta');

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'sm-dash-'));
}

function seed(centralRoot, repoSlug, prdId, { status = 'active', title, branches = {}, updatedAt, prdMd, checkpoints = {} }) {
  const centralPrd = path.join(centralRoot, 'repos', repoSlug, 'prds', prdId);
  let m = { ...defaultMeta(), title: title || prdId, status };
  for (const [branch, bt] of Object.entries(branches)) {
    m = applyBranchUpdate(m, { branch, tasks: bt.tasks, done: bt.done, total: bt.total, updatedAt: bt.updatedAt || 'T' });
  }
  m = applyFields(m, { updatedAt: updatedAt || 'T', sessionId: 's1' });
  writeMeta(centralPrd, m);
  if (prdMd) {
    fs.mkdirSync(path.join(centralPrd, 'prd'), { recursive: true });
    fs.writeFileSync(path.join(centralPrd, 'prd', 'v1.md'), prdMd);
  }
  for (const [branch, cp] of Object.entries(checkpoints)) {
    const bdir = path.join(centralPrd, 'branches', branch);
    fs.mkdirSync(bdir, { recursive: true });
    fs.writeFileSync(path.join(bdir, 'checkpoint.md'), cp);
  }
  return centralPrd;
}

test('listAllPrds summarizes every tracked PRD across repos, newest first', () => {
  const central = tmp();
  seed(central, 'repo-a', 'auth', {
    title: 'Auth', updatedAt: '2026-06-10T00:00:00Z',
    branches: { main: { tasks: [{ text: 'a', done: true }, { text: 'b', done: false }], done: 1, total: 2 } },
  });
  seed(central, 'repo-a', 'billing', {
    title: 'Billing', status: 'completed', updatedAt: '2026-06-14T00:00:00Z',
    branches: { main: { tasks: [], done: 5, total: 5 } },
  });
  const prds = listAllPrds(central);
  assert.equal(prds.length, 2);
  assert.equal(prds[0].prdId, 'billing'); // newer updatedAt first
  assert.equal(prds[0].status, 'completed');
  assert.equal(prds[1].prdId, 'auth');
  assert.equal(prds[1].done, 1);
  assert.equal(prds[1].total, 2);
  assert.deepEqual(prds[1].branches, ['main']);
});

test('listAllPrds ignores prd dirs without a meta.json and repos without prds', () => {
  const central = tmp();
  seed(central, 'repo-a', 'auth', { title: 'Auth', branches: { main: { tasks: [], done: 0, total: 1 } } });
  fs.mkdirSync(path.join(central, 'repos', 'repo-a', 'prds', 'orphan'), { recursive: true }); // no meta.json
  fs.mkdirSync(path.join(central, 'repos', 'empty-repo'), { recursive: true });
  assert.deepEqual(listAllPrds(central).map((p) => p.prdId), ['auth']);
});

test('readPrdDetail returns per-branch checklists, prd markdown, and deduped decisions', () => {
  const central = tmp();
  const cp = (decs) => `branch: main\n\n<context>\nx\n</context>\n\n<decisions>\n${decs.map((d) => `- ${d}`).join('\n')}\n</decisions>\n`;
  seed(central, 'repo-a', 'auth', {
    title: 'Auth System',
    prdMd: '# Auth System\n\n## Problem Statement\n\nNeed login.\n',
    branches: {
      main: { tasks: [{ text: 'handler', done: true }, { text: 'tests', done: false }], done: 1, total: 2, updatedAt: '2026-06-12T00:00:00Z' },
      'feature/x': { tasks: [{ text: 'spike', done: true }], done: 1, total: 1 },
    },
    checkpoints: {
      main: cp(['JWT over sessions', 'shared decision']),
      'feature/x': cp(['shared decision', 'feature-only call']),
    },
  });
  const d = readPrdDetail(central, 'repo-a', 'auth');
  assert.equal(d.title, 'Auth System');
  assert.equal(d.status, 'active');
  assert.deepEqual(d.rollup, { done: 1, total: 2, branches: ['feature/x', 'main'] });
  assert.match(d.prdMarkdown, /## Problem Statement/);
  assert.equal(d.branches.length, 2);
  const main = d.branches.find((b) => b.branch === 'main');
  assert.deepEqual(main.tasks, [{ text: 'handler', done: true }, { text: 'tests', done: false }]);
  assert.equal(main.done, 1);
  assert.equal(main.total, 2);
  // decisions aggregated across branches, deduped, order preserved (branches sorted: feature/x then main)
  assert.deepEqual(d.decisions, ['shared decision', 'feature-only call', 'JWT over sessions']);
});

test('readPrdDetail returns null for an unknown PRD', () => {
  assert.equal(readPrdDetail(tmp(), 'repo-a', 'ghost'), null);
});
