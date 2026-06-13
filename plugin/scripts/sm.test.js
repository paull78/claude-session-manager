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
