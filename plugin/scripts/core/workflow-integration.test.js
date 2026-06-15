// plugin/scripts/core/workflow-integration.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const core = require('./index');

test('full track/save workflow lands correct state in the central store', () => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-wf-repo-'));
  const centralRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-wf-central-'));
  const slug = 'auth';
  const branch = 'main';
  const repoSlug = 'repo-a';

  // 1. authoring produces the working copy (simulated)
  const dir = core.ensurePrdDir(repoRoot, slug);
  fs.writeFileSync(path.join(dir, 'prd.md'), '# Auth\n\n## Problem Statement\n\nx\n');
  fs.writeFileSync(path.join(dir, 'task-01-login.md'),
    '## Acceptance Criteria\n- [ ] login works\n\n## Steps\n- [ ] add handler\n- [ ] add test\n');

  // 2. track: mirror to central
  let res = core.mirror({ repoRoot, prdSlug: slug, centralRoot, repoSlug, branch });
  assert.equal(res.prdVersion, 1);

  // 3. save: complete a step, then checkpoint
  const taskPath = path.join(dir, 'task-01-login.md');
  fs.writeFileSync(taskPath, core.setTaskInContent(fs.readFileSync(taskPath, 'utf8'), 1, true)); // "add handler"
  const agg = core.parseTasksDir(dir);
  assert.equal(agg.done, 1);
  assert.equal(agg.total, 3);

  core.writeCheckpoint(dir, {
    branch, lastCommit: 'wip', uncommittedChanges: true,
    prdFiles: ['prd.md', 'task-01-login.md'],
    context: 'building auth', currentState: 'handler done', nextAction: 'add test',
    keyFiles: '- src/auth.js', decisions: ['JWT over sessions'], blockers: [], notes: [],
  });

  // 4. save: mirror again
  core.mirror({ repoRoot, prdSlug: slug, centralRoot, repoSlug, branch });
  const branchDir = path.join(core.centralPrdDir(centralRoot, repoSlug, slug), 'branches', branch);
  assert.ok(fs.existsSync(path.join(branchDir, 'checkpoint.md')));
  assert.ok(fs.existsSync(path.join(branchDir, 'task-01-login.md')));

  // 5. resume: read context back
  const bundle = core.readResumeContext(dir, { currentBranch: branch, now: new Date() });
  assert.equal(bundle.progress.done, 1);
  assert.equal(bundle.progress.total, 3);
  assert.equal(bundle.checkpoint.nextAction, 'add test');
  assert.deepEqual(bundle.checkpoint.decisions, ['JWT over sessions']);
  assert.equal(bundle.validity, 'fresh');

  // 6. meta.json is live after the flow
  const centralPrd = core.centralPrdDir(centralRoot, repoSlug, slug);
  const meta = core.readMeta(centralPrd);
  assert.ok(meta.branchTasks[branch], 'branch is tracked in meta');
  assert.equal(meta.branchTasks[branch].done, 1);
  assert.equal(meta.branchTasks[branch].total, 3);
  const r = core.rollup(meta);
  assert.equal(r.done, 1);
  assert.equal(r.total, 3);

  // 7. rebuild reproduces the same per-branch totals from the central store
  const rebuilt = core.rebuildMeta(centralPrd, { repoSlug });
  assert.equal(rebuilt.branchTasks[branch].total, meta.branchTasks[branch].total);
  assert.equal(rebuilt.branchTasks[branch].done, meta.branchTasks[branch].done);
});
