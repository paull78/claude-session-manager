// plugin/scripts/core/mirror.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { mirror, centralPrdDir } = require('./mirror');
const { ensurePrdDir } = require('./workingcopy');

function setup() {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-mir-repo-'));
  const centralRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-mir-central-'));
  const dir = ensurePrdDir(repoRoot, 'auth');
  fs.writeFileSync(path.join(dir, 'prd.md'), '# PRD\n');
  fs.writeFileSync(path.join(dir, 'task-01-a.md'), '## Steps\n- [x] a\n');
  fs.writeFileSync(path.join(dir, 'task-02-b.md'), '## Steps\n- [ ] b\n');
  fs.writeFileSync(path.join(dir, 'checkpoint.md'), 'cp\n');
  return { repoRoot, centralRoot, dir };
}

test('mirror snapshots PRD and copies task files + checkpoint into the branch dir', () => {
  const { repoRoot, centralRoot } = setup();
  const res = mirror({ repoRoot, prdSlug: 'auth', centralRoot, repoSlug: 'repo-a', branch: 'main' });
  assert.equal(res.prdVersion, 1);
  assert.deepEqual(res.taskFiles, ['task-01-a.md', 'task-02-b.md']);
  const branchDir = path.join(centralPrdDir(centralRoot, 'repo-a', 'auth'), 'branches', 'main');
  assert.ok(fs.existsSync(path.join(branchDir, 'task-01-a.md')));
  assert.ok(fs.existsSync(path.join(branchDir, 'checkpoint.md')));
  assert.ok(fs.existsSync(path.join(centralPrdDir(centralRoot, 'repo-a', 'auth'), 'prd', 'v1.md')));
});

test('mirror keeps separate branch snapshots', () => {
  const { repoRoot, centralRoot } = setup();
  mirror({ repoRoot, prdSlug: 'auth', centralRoot, repoSlug: 'repo-a', branch: 'main' });
  mirror({ repoRoot, prdSlug: 'auth', centralRoot, repoSlug: 'repo-a', branch: 'feature/x' });
  const base = centralPrdDir(centralRoot, 'repo-a', 'auth');
  assert.ok(fs.existsSync(path.join(base, 'branches', 'main', 'task-01-a.md')));
  assert.ok(fs.existsSync(path.join(base, 'branches', 'feature/x', 'task-01-a.md')));
});

test('mirror clears a task file that was removed from the working copy', () => {
  const { repoRoot, centralRoot, dir } = setup();
  mirror({ repoRoot, prdSlug: 'auth', centralRoot, repoSlug: 'repo-a', branch: 'main' });
  fs.rmSync(path.join(dir, 'task-02-b.md'));
  mirror({ repoRoot, prdSlug: 'auth', centralRoot, repoSlug: 'repo-a', branch: 'main' });
  const branchDir = path.join(centralPrdDir(centralRoot, 'repo-a', 'auth'), 'branches', 'main');
  assert.ok(!fs.existsSync(path.join(branchDir, 'task-02-b.md')));
  assert.ok(fs.existsSync(path.join(branchDir, 'task-01-a.md')));
});

test('mirror rejects a branch containing ".." path segments', () => {
  const { repoRoot, centralRoot } = setup();
  assert.throws(
    () => mirror({ repoRoot, prdSlug: 'auth', centralRoot, repoSlug: 'repo-a', branch: '../evil' }),
    /must not contain/,
  );
});
