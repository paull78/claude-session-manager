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
