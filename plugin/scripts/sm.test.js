// plugin/scripts/sm.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SM = path.join(__dirname, 'sm.js');
function run(args, opts = {}) {
  return execFileSync('node', [SM, ...args], { encoding: 'utf8', ...opts });
}

test('parse-tasks emits aggregated JSON', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-cli-'));
  fs.writeFileSync(path.join(dir, 'task-01.md'), '## Steps\n- [x] a\n- [ ] b\n');
  const out = JSON.parse(run(['parse-tasks', dir]));
  assert.equal(out.done, 1);
  assert.equal(out.total, 2);
});

test('set-task flips a checkbox in place', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-cli-'));
  const file = path.join(dir, 'task-01.md');
  fs.writeFileSync(file, '## Steps\n- [ ] a\n- [ ] b\n');
  run(['set-task', '--file', file, '--index', '0', '--done', 'true']);
  assert.match(fs.readFileSync(file, 'utf8'), /- \[x\] a/);
});

function runFailing(args) {
  try {
    execFileSync('node', [SM, ...args], { encoding: 'utf8' });
    throw new Error('expected non-zero exit');
  } catch (err) {
    if (!err.status) throw err; // re-throw unexpected errors
    return err;
  }
}

test('set-task without flags exits non-zero with descriptive message', () => {
  const err = runFailing(['set-task']);
  assert.notEqual(err.status, 0);
  assert.match(err.stderr, /set-task requires --file, --index, and --done/);
});

test('checkpoint-write without flags exits non-zero with descriptive message', () => {
  const err = runFailing(['checkpoint-write']);
  assert.notEqual(err.status, 0);
  assert.match(err.stderr, /checkpoint-write requires --dir and --input-file/);
});

test('resume-context without --dir exits non-zero with descriptive message', () => {
  const err = runFailing(['resume-context']);
  assert.notEqual(err.status, 0);
  assert.match(err.stderr, /resume-context requires --dir/);
});

test('checkpoint-write then resume-context round-trips', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-cli-'));
  fs.writeFileSync(path.join(dir, 'task-01.md'), '## Steps\n- [x] a\n');
  const input = {
    branch: 'main', lastCommit: 'c', uncommittedChanges: false, checkpointed: '2026-06-13T10:00:00Z',
    prdFiles: ['prd.md'], context: 'ctx', currentState: 's', nextAction: 'n',
    keyFiles: '- f', decisions: [], blockers: [], notes: [],
  };
  const inputFile = path.join(dir, 'in.json');
  fs.writeFileSync(inputFile, JSON.stringify(input));
  run(['checkpoint-write', '--dir', dir, '--input-file', inputFile]);
  const bundle = JSON.parse(run(['resume-context', '--dir', dir, '--branch', 'main', '--now', '2026-06-13T11:00:00Z']));
  assert.equal(bundle.validity, 'fresh');
  assert.equal(bundle.progress.total, 1);
});

test('slugify subcommand prints the slug', () => {
  const out = run(['slugify', 'Add OAuth Login']).trim();
  assert.equal(out, 'add-oauth-login');
});

test('ensure-gitignore creates a marked block', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-cli-gi-'));
  const res = JSON.parse(run(['ensure-gitignore', '--repo-root', repo]));
  assert.equal(res.changed, true);
  assert.match(fs.readFileSync(path.join(repo, '.gitignore'), 'utf8'), /\.session-manager\//);
});

test('mirror subcommand snapshots into the central store', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-cli-mir-repo-'));
  const central = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-cli-mir-central-'));
  const dir = path.join(repo, '.session-manager', 'auth');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'prd.md'), '# PRD\n');
  fs.writeFileSync(path.join(dir, 'task-01.md'), '## Steps\n- [ ] a\n');
  const res = JSON.parse(run(['mirror', '--repo-root', repo, '--prd-slug', 'auth',
    '--repo-slug', 'repo-a', '--branch', 'main', '--central', central]));
  assert.equal(res.prdVersion, 1);
  assert.ok(fs.existsSync(path.join(central, 'repos', 'repo-a', 'prds', 'auth', 'branches', 'main', 'task-01.md')));
});

test('mirror without --prd-slug exits non-zero with a descriptive error', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-cli-mir-err-'));
  let status = 0; let stderr = '';
  try {
    run(['mirror', '--repo-root', repo, '--repo-slug', 'r', '--branch', 'main']);
  } catch (err) {
    status = err.status; stderr = String(err.stderr);
  }
  assert.notEqual(status, 0);
  assert.match(stderr, /mirror requires/);
});

test('list-prds emits a JSON array of slugs', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-cli-lp-'));
  const dir = path.join(repo, '.session-manager', 'auth');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'prd.md'), '# x\n');
  const out = JSON.parse(run(['list-prds', '--repo-root', repo]));
  assert.deepEqual(out, ['auth']);
});

test('list-prds without --repo-root errors descriptively', () => {
  let status = 0; let stderr = '';
  try { run(['list-prds']); } catch (err) { status = err.status; stderr = String(err.stderr); }
  assert.notEqual(status, 0);
  assert.match(stderr, /list-prds requires --repo-root/);
});

test('mirror CLI accepts enrichment flags and writes meta.json', () => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-cli-meta-repo-'));
  const central = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-cli-meta-central-'));
  const dir = path.join(repoRoot, '.session-manager', 'auth');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'prd.md'), '# Auth\n');
  fs.writeFileSync(path.join(dir, 'task-01-a.md'), '## Steps\n- [x] a\n- [ ] b\n');
  run(['mirror', '--repo-root', repoRoot, '--prd-slug', 'auth', '--repo-slug', 'repo-a',
    '--branch', 'main', '--central', central, '--title', 'Auth', '--status', 'active', '--now', 'T1']);
  const out = JSON.parse(run(['meta-read', '--repo-slug', 'repo-a', '--prd-slug', 'auth', '--central', central]));
  assert.equal(out.meta.title, 'Auth');
  assert.equal(out.meta.branchTasks.main.total, 2);
  assert.deepEqual(out.rollup, { done: 1, total: 2, branches: ['main'] });
});

test('meta-set transitions status to completed', () => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-cli-ms-repo-'));
  const central = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-cli-ms-central-'));
  const dir = path.join(repoRoot, '.session-manager', 'auth');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'prd.md'), '# Auth\n');
  run(['mirror', '--repo-root', repoRoot, '--prd-slug', 'auth', '--repo-slug', 'repo-a', '--branch', 'main', '--central', central, '--now', 'T1']);
  run(['meta-set', '--repo-slug', 'repo-a', '--prd-slug', 'auth', '--central', central, '--status', 'completed', '--completed-at', 'DONE', '--now', 'T2']);
  const out = JSON.parse(run(['meta-read', '--repo-slug', 'repo-a', '--prd-slug', 'auth', '--central', central]));
  assert.equal(out.meta.status, 'completed');
  assert.equal(out.meta.completedAt, 'DONE');
});

test('rebuild reconstructs meta from the central store', () => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-cli-rb-repo-'));
  const central = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-cli-rb-central-'));
  const dir = path.join(repoRoot, '.session-manager', 'auth');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'prd.md'), '# Auth\n');
  fs.writeFileSync(path.join(dir, 'task-01-a.md'), '## Steps\n- [x] a\n- [ ] b\n');
  run(['mirror', '--repo-root', repoRoot, '--prd-slug', 'auth', '--repo-slug', 'repo-a', '--branch', 'main', '--central', central, '--now', 'T1']);
  const centralPrd = path.join(central, 'repos', 'repo-a', 'prds', 'auth');
  fs.rmSync(path.join(centralPrd, 'meta.json'));
  const out = JSON.parse(run(['rebuild', '--repo-slug', 'repo-a', '--prd-slug', 'auth', '--central', central]));
  assert.equal(out.success, true);
  assert.equal(out.meta.branchTasks.main.total, 2);
  assert.equal(out.meta.title, 'Auth');
});

test('meta-read/meta-set/rebuild require --repo-slug and --prd-slug', () => {
  for (const cmd of ['meta-read', 'meta-set', 'rebuild']) {
    const err = runFailing([cmd, '--repo-slug', 'repo-a']);
    assert.notEqual(err.status, 0);
    assert.match(err.stderr, /requires --repo-slug and --prd-slug/);
  }
});

test('meta-set rejects a status outside active/completed', () => {
  const err = runFailing(['meta-set', '--repo-slug', 'repo-a', '--prd-slug', 'auth', '--status', 'done']);
  assert.notEqual(err.status, 0);
  assert.match(err.stderr, /must be 'active' or 'completed'/);
});

test('mirror without --status does not overwrite an existing completed status', () => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-cli-keep-repo-'));
  const central = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-cli-keep-central-'));
  const dir = path.join(repoRoot, '.session-manager', 'auth');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'prd.md'), '# Auth\n');
  fs.writeFileSync(path.join(dir, 'task-01-a.md'), '## Steps\n- [x] a\n');
  // track → close ordering: mirror, complete, then a later mirror must not clobber
  run(['mirror', '--repo-root', repoRoot, '--prd-slug', 'auth', '--repo-slug', 'repo-a', '--branch', 'main', '--central', central, '--title', 'Auth', '--status', 'active', '--now', 'T1']);
  run(['meta-set', '--repo-slug', 'repo-a', '--prd-slug', 'auth', '--central', central, '--status', 'completed', '--completed-at', 'DONE', '--now', 'T2']);
  run(['mirror', '--repo-root', repoRoot, '--prd-slug', 'auth', '--repo-slug', 'repo-a', '--branch', 'main', '--central', central, '--now', 'T3']);
  const out = JSON.parse(run(['meta-read', '--repo-slug', 'repo-a', '--prd-slug', 'auth', '--central', central]));
  assert.equal(out.meta.status, 'completed'); // not clobbered by the later mirror
  assert.equal(out.meta.completedAt, 'DONE');
  assert.equal(out.meta.updatedAt, 'T3'); // but updatedAt still advances
});

test('reminder prints the composed line for an active PRD on the branch', () => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-cli-rem-repo-'));
  const central = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-cli-rem-central-'));
  const dir = path.join(repoRoot, '.session-manager', 'auth');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'prd.md'), '# Auth\n');
  fs.writeFileSync(path.join(dir, 'task-01-a.md'), '## Steps\n- [x] a\n- [ ] b\n');
  run(['mirror', '--repo-root', repoRoot, '--prd-slug', 'auth', '--repo-slug', 'repo-a',
    '--branch', 'main', '--central', central, '--title', 'Auth', '--status', 'active', '--now', 'T1']);
  const out = run(['reminder', '--repo-root', repoRoot, '--branch', 'main', '--repo-slug', 'repo-a', '--central', central]);
  assert.match(out, /Tracking PRD "Auth" on main: 1\/2 done/);
});

test('reminder prints nothing when no active PRD matches the branch', () => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-cli-rem2-repo-'));
  const central = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-cli-rem2-central-'));
  const out = run(['reminder', '--repo-root', repoRoot, '--branch', 'main', '--repo-slug', 'repo-a', '--central', central]);
  assert.equal(out, '');
});

test('active-prds emits JSON of active PRDs on the branch', () => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-cli-ap-repo-'));
  const central = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-cli-ap-central-'));
  const dir = path.join(repoRoot, '.session-manager', 'auth');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'prd.md'), '# Auth\n');
  fs.writeFileSync(path.join(dir, 'task-01-a.md'), '## Steps\n- [x] a\n');
  run(['mirror', '--repo-root', repoRoot, '--prd-slug', 'auth', '--repo-slug', 'repo-a', '--branch', 'main', '--central', central, '--title', 'Auth', '--status', 'active', '--now', 'T1']);
  const out = JSON.parse(run(['active-prds', '--repo-root', repoRoot, '--branch', 'main', '--repo-slug', 'repo-a', '--central', central]));
  assert.equal(out.repoSlug, 'repo-a');
  assert.equal(out.prds.length, 1);
  assert.equal(out.prds[0].prdId, 'auth');
});

test('archive-session archives a transcript and records the session', () => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-cli-as-repo-'));
  const central = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-cli-as-central-'));
  const dir = path.join(repoRoot, '.session-manager', 'auth');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'prd.md'), '# Auth\n');
  fs.writeFileSync(path.join(dir, 'task-01-a.md'), '## Steps\n- [x] a\n');
  run(['mirror', '--repo-root', repoRoot, '--prd-slug', 'auth', '--repo-slug', 'repo-a', '--branch', 'main', '--central', central, '--title', 'Auth', '--status', 'active', '--now', 'T1']);
  const transcript = path.join(repoRoot, 't.jsonl');
  fs.writeFileSync(transcript, '{"x":1}\n');
  const res = JSON.parse(run(['archive-session', '--repo-slug', 'repo-a', '--prd-slug', 'auth',
    '--branch', 'main', '--session-id', 'sess-7', '--transcript', transcript, '--central', central, '--now', 'T2']));
  assert.equal(res.transcriptArchived, true);
  const meta = JSON.parse(run(['meta-read', '--repo-slug', 'repo-a', '--prd-slug', 'auth', '--central', central]));
  assert.deepEqual(meta.meta.sessionIds, ['sess-7']);
});

test('reminder/active-prds require --repo-root and --branch; archive-session requires its keys', () => {
  for (const cmd of ['reminder', 'active-prds']) {
    const err = runFailing([cmd, '--repo-root', '/x']);
    assert.notEqual(err.status, 0);
    assert.match(err.stderr, /requires --repo-root and --branch/);
  }
  const err = runFailing(['archive-session', '--repo-slug', 'r']);
  assert.notEqual(err.status, 0);
  assert.match(err.stderr, /archive-session requires/);
});

test('repo-slug falls back to a slugified basename when there is no git remote', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'My Cool App-'));
  // no git repo here → gitRemoteUrl returns '' → basename slugified
  const out = run(['repo-slug', '--repo-root', dir]);
  assert.match(out, /^my-cool-app/); // mkdtemp suffixes random chars after the slug
});

test('repo-slug without --repo-root errors descriptively', () => {
  const err = runFailing(['repo-slug']);
  assert.notEqual(err.status, 0);
  assert.match(err.stderr, /repo-slug requires --repo-root/);
});

test('set-task --done accepts truthy variants and rejects garbage', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-cli-done-'));
  const file = path.join(dir, 'task-01.md');
  fs.writeFileSync(file, '## Steps\n- [ ] a\n');
  run(['set-task', '--file', file, '--index', '0', '--done', '1']); // truthy variant
  assert.match(fs.readFileSync(file, 'utf8'), /- \[x\] a/);
  const err = runFailing(['set-task', '--file', file, '--index', '0', '--done', 'maybe']);
  assert.notEqual(err.status, 0);
  assert.match(err.stderr, /--done must be true or false/);
});
