# Preservation Hooks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the two preservation-only hooks — a SessionStart reminder that surfaces the tracked PRD for this repo+branch, and a SessionEnd lossless backstop that archives the transcript and records the session even if the user never ran `/save`.

**Architecture:** All real logic lives in a new tested core module `central.js` (slug derivation, active-PRD discovery, reminder text, transcript+log archival). The CLI exposes `reminder`, `active-prds`, `archive-session`. The hooks are thin glue: SessionStart stays bash (fast startup, ~50ms budget) and calls `sm.js reminder`; SessionEnd is a new async JS hook reading stdin and calling core. The old Stop hook (continuous extraction) is removed; the old session-JSON/marker/briefing system is unwired (its scripts are left on disk for the Plan 9 cleanup slice).

**Tech Stack:** Pure Node.js (built-ins only), `node:test`, POSIX bash. Zero external dependencies.

---

## Context for the implementer

This plugin tracks PRDs across parallel copies of the same repo. A central store at `~/.claude/session-manager/repos/{repoSlug}/prds/{prdId}/` holds, per PRD: `prd/v{n}.md`, `branches/{branch}/...`, `transcripts/{sessionId}.jsonl`, a PRD-root append-only `session-log.md`, and `meta.json`.

**`meta.json` shape** (owned by `core/meta.js`): `{ schemaVersion, title, status:'active'|'completed', primaryRepo, prdArtifact, branchTasks:{ "<branch>": {tasks,done,total,updatedAt} }, sessionIds:[], decisionCount, createdAt, updatedAt, completedAt }`.

**Existing core you will reuse (read before using):**
- `core/slug.js` → `slugify(text)` (lowercase, hyphenate, fallback `'untitled'`).
- `core/atomic.js` → `writeFileAtomic(path, content)`.
- `core/meta.js` → `readMeta(centralPrd)`, `writeMeta(centralPrd, meta)`, `applyFields(meta, fields)`, `centralPrdDir` is in `core/mirror.js`.
- `core/session-log.js` → `appendSessionEntry(existingLog, entry)` where `entry = { date, context, decisions, blockers, notes }`; it numbers `## Session N — <date>` entries.
- `core/index.js` is the barrel; `sm.js` does `const core = require('./core')` and dispatches subcommands. It already has `defaultCentral()` and a `parseFlags` that maps `--repo-slug` → `flags['repo-slug']`.
- `sm.test.js` defines `run(args)` (returns stdout string) and `runFailing(args)` (returns thrown error with `.status`/`.stderr`); temp dirs are inline `fs.mkdtempSync(...)`.

**The repo slug must be copy-stable and match the commands.** `track.md`/`save.md`/`close.md` derive it as: the git remote `origin` URL's last path segment without `.git`, else the repo dir basename, then `slugify`. The hooks MUST produce the same slug or they will not find the PRD. This plan centralizes that rule in `repoSlugFromRemote`.

**Run tests from `plugin/`:** `node --test scripts/core/*.test.js scripts/sm.test.js`. For git, return to repo root `/Users/paolo/code/personal/claude-session-manager`. The shell prints a harmless "zoxide" warning on cd; ignore it.

**Branch:** continue on `prd-task-tracking-pivot`. Do NOT branch or touch main.

**Hook input/output facts (verified against the existing hooks):**
- SessionStart context is emitted as JSON via `emit_context` in `hooks/lib.sh` — it prints `{}` for empty, else `{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"..."}}` (or the Cursor variant). Reuse it; do not reinvent.
- The SessionEnd hook receives a JSON object on **stdin** with at least `session_id`, `transcript_path`, and `cwd`.
- Hooks must NEVER crash or block — wrap everything in try/catch and exit 0.

---

## File Structure

- **Create:** `plugin/scripts/core/central.js` — `repoSlugFromRemote`, `findActivePrds`, `composeReminder`, `archiveSession`.
- **Create:** `plugin/scripts/core/central.test.js` — fixture tests.
- **Modify:** `plugin/scripts/core/index.js` — re-export `central.js`.
- **Modify:** `plugin/scripts/sm.js` — `reminder`, `active-prds`, `archive-session` subcommands + a `gitRemoteUrl` helper.
- **Modify:** `plugin/scripts/sm.test.js` — CLI tests.
- **Rewrite:** `plugin/hooks/session-start` — thin reminder wrapper.
- **Create:** `plugin/scripts/session-backstop-hook.js` — async SessionEnd backstop.
- **Modify:** `plugin/hooks/hooks.json` — remove the Stop hook, repoint SessionEnd to the backstop.

(Left untouched for the Plan 9 cleanup slice: `scripts/stop-hook.js`, `scripts/session-end-hook.js`, the now-unused functions in `hooks/lib.sh` and `scripts/utils.js`.)

---

## Task 1: central.js — slug derivation, active-PRD discovery, reminder text

**Files:**
- Create: `plugin/scripts/core/central.js`
- Test: `plugin/scripts/core/central.test.js`

- [ ] **Step 1: Write the failing test**

Create `plugin/scripts/core/central.test.js`:

```js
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
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd /Users/paolo/code/personal/claude-session-manager/plugin && node --test scripts/core/central.test.js`
Expected: FAIL — `Cannot find module './central'`.

- [ ] **Step 3: Write the implementation**

Create `plugin/scripts/core/central.js`:

```js
// plugin/scripts/core/central.js
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { slugify } = require('./slug');
const { writeFileAtomic } = require('./atomic');
const { readMeta, writeMeta, applyFields } = require('./meta');
const { appendSessionEntry } = require('./session-log');

// Copy-stable repo slug: prefer the remote's last path segment (without .git),
// fall back to the repo directory's basename. Matches the command derivation.
function repoSlugFromRemote(remoteUrl, repoRoot) {
  let name = '';
  const url = (remoteUrl || '').trim();
  if (url) {
    const cleaned = url.replace(/\/+$/, '');
    const seg = cleaned.split(/[/:]/).pop() || '';
    name = seg.replace(/\.git$/, '');
  }
  if (!name) name = path.basename(repoRoot || '');
  return slugify(name);
}

function prdsRoot(centralRoot, repoSlug) {
  return path.join(centralRoot, 'repos', repoSlug, 'prds');
}

// Active PRDs for this repo that carry a checklist on the given branch.
function findActivePrds(centralRoot, repoSlug, branch) {
  const base = prdsRoot(centralRoot, repoSlug);
  let entries;
  try {
    entries = fs.readdirSync(base, { withFileTypes: true });
  } catch {
    return [];
  }
  const out = [];
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const meta = readMeta(path.join(base, e.name));
    if (meta.status !== 'active') continue;
    const bt = meta.branchTasks[branch];
    if (!bt) continue;
    out.push({ prdId: e.name, title: meta.title || e.name, done: bt.done || 0, total: bt.total || 0 });
  }
  out.sort((a, b) => (a.prdId < b.prdId ? -1 : a.prdId > b.prdId ? 1 : 0));
  return out;
}

function composeReminder(prds, branch) {
  if (!prds || !prds.length) return '';
  if (prds.length === 1) {
    const p = prds[0];
    return `[session-manager] Tracking PRD "${p.title}" on ${branch}: ${p.done}/${p.total} done. `
      + 'Run /session-manager:save to checkpoint, /session-manager:close to finish.';
  }
  const list = prds.map((p) => `"${p.title}" ${p.done}/${p.total}`).join(', ');
  return `[session-manager] ${prds.length} tracked PRDs on ${branch}: ${list}. `
    + 'Run /session-manager:save to checkpoint.';
}

module.exports = { repoSlugFromRemote, findActivePrds, composeReminder };
```

Note: the `writeFileAtomic`, `writeMeta`, `applyFields`, `appendSessionEntry` imports are unused in Task 1 — they are used by `archiveSession` added in Task 2. You may add them now (as shown) or in Task 2; if a linter flags unused imports, add them in Task 2 instead. Either is fine.

- [ ] **Step 4: Run to verify it passes**

Run: `cd /Users/paolo/code/personal/claude-session-manager/plugin && node --test scripts/core/central.test.js`
Expected: PASS — all tests green.

- [ ] **Step 5: Commit**

```bash
cd /Users/paolo/code/personal/claude-session-manager
git add plugin/scripts/core/central.js plugin/scripts/core/central.test.js
git commit -m "feat(core): central — repo slug, active-PRD discovery, reminder text"
```

---

## Task 2: central.js — archiveSession (lossless backstop)

Archive the raw transcript into the central store, append a backstop entry to the PRD-root append-only `session-log.md`, and record the session id in `meta.json`. Only acts on tracked PRDs (those with a `meta.json`). The PRD-root `session-log.md` is DISTINCT from the per-branch `branches/{branch}/session-log.md` that `mirror` snapshots, so there is no clobber.

**Files:**
- Modify: `plugin/scripts/core/central.js`
- Test: `plugin/scripts/core/central.test.js`

- [ ] **Step 1: Append the failing test**

Append to `plugin/scripts/core/central.test.js`:

```js
const { archiveSession } = require('./central');
const { readMeta } = require('./meta');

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
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd /Users/paolo/code/personal/claude-session-manager/plugin && node --test scripts/core/central.test.js`
Expected: FAIL — `archiveSession` is not exported.

- [ ] **Step 3: Implement**

In `plugin/scripts/core/central.js`, ensure the imports include `writeFileAtomic`, `writeMeta`, `applyFields`, `appendSessionEntry` (they are listed in Task 1). Add this function above `module.exports`:

```js
function archiveSession({ centralRoot, repoSlug, prdId, branch, sessionId, transcriptPath, now }) {
  for (const [key, value] of Object.entries({ repoSlug, prdId, sessionId })) {
    const v = String(value);
    if (v.includes('/') || v.includes('\\') || v === '..' || v === '.') {
      throw new Error(`${key} must be a single path-safe segment`);
    }
  }
  const centralPrd = path.join(centralRoot, 'repos', repoSlug, 'prds', prdId);
  if (!fs.existsSync(path.join(centralPrd, 'meta.json'))) {
    return { skipped: true, reason: 'untracked' };
  }

  const stamp = now || new Date().toISOString();
  const result = { centralPrd, transcriptArchived: false, sessionId };

  // 1. Archive the raw transcript (lossless backstop).
  if (transcriptPath) {
    let raw = null;
    try {
      raw = fs.readFileSync(transcriptPath, 'utf8');
    } catch {
      raw = null;
    }
    if (raw != null) {
      const tdir = path.join(centralPrd, 'transcripts');
      fs.mkdirSync(tdir, { recursive: true });
      writeFileAtomic(path.join(tdir, `${sessionId}.jsonl`), raw);
      result.transcriptArchived = true;
    }
  }

  // 2. Append a backstop entry to the PRD-root merged session-log (append-only).
  const logPath = path.join(centralPrd, 'session-log.md');
  const existingLog = fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : '';
  const entry = {
    date: stamp,
    context: `Auto-captured at session end on branch ${branch}.`
      + (result.transcriptArchived ? ` Transcript archived as ${sessionId}.jsonl.` : ''),
    decisions: [],
    blockers: [],
    notes: [],
  };
  writeFileAtomic(logPath, appendSessionEntry(existingLog, entry));

  // 3. Record the session id + bump updatedAt in meta.
  let meta = readMeta(centralPrd);
  meta = applyFields(meta, { sessionId, updatedAt: stamp });
  writeMeta(centralPrd, meta);

  return result;
}
```

Update `module.exports` to include it:

```js
module.exports = { repoSlugFromRemote, findActivePrds, composeReminder, archiveSession };
```

- [ ] **Step 4: Run to verify it passes**

Run: `cd /Users/paolo/code/personal/claude-session-manager/plugin && node --test scripts/core/central.test.js`
Then the full suite: `node --test scripts/core/*.test.js scripts/sm.test.js`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
cd /Users/paolo/code/personal/claude-session-manager
git add plugin/scripts/core/central.js plugin/scripts/core/central.test.js
git commit -m "feat(core): archiveSession — lossless transcript + session-log backstop"
```

---

## Task 3: CLI — reminder, active-prds, archive-session

**Files:**
- Modify: `plugin/scripts/core/index.js`
- Modify: `plugin/scripts/sm.js`
- Test: `plugin/scripts/sm.test.js`

- [ ] **Step 1: Export central from the barrel**

In `plugin/scripts/core/index.js`, add inside `module.exports` (e.g. after the `./meta` line):

```js
  ...require('./central'),
```

- [ ] **Step 2: Add the failing tests**

Append to `plugin/scripts/sm.test.js`:

```js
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
```

- [ ] **Step 3: Run to verify it fails**

Run: `cd /Users/paolo/code/personal/claude-session-manager/plugin && node --test scripts/sm.test.js`
Expected: FAIL — `unknown command: reminder` etc.

- [ ] **Step 4: Implement the CLI**

In `plugin/scripts/sm.js`:

(a) Add `execFileSync` to the `node:child_process` import area and a `gitRemoteUrl` helper near `defaultCentral()`:

```js
const { execFileSync } = require('node:child_process');

function gitRemoteUrl(repoRoot) {
  try {
    return execFileSync('git', ['-C', repoRoot, 'remote', 'get-url', 'origin'], { encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}
```

(If `child_process` is not yet required at the top of the file, add the `const { execFileSync } = require('node:child_process');` line with the other requires.)

(b) Add three cases before `default:`:

```js
    case 'reminder': {
      if (!flags['repo-root'] || !flags.branch) {
        throw new Error('reminder requires --repo-root and --branch');
      }
      const centralRoot = flags.central || defaultCentral();
      const repoSlug = flags['repo-slug'] || core.repoSlugFromRemote(gitRemoteUrl(flags['repo-root']), flags['repo-root']);
      const prds = core.findActivePrds(centralRoot, repoSlug, flags.branch);
      process.stdout.write(core.composeReminder(prds, flags.branch));
      return;
    }
    case 'active-prds': {
      if (!flags['repo-root'] || !flags.branch) {
        throw new Error('active-prds requires --repo-root and --branch');
      }
      const centralRoot = flags.central || defaultCentral();
      const repoSlug = flags['repo-slug'] || core.repoSlugFromRemote(gitRemoteUrl(flags['repo-root']), flags['repo-root']);
      const prds = core.findActivePrds(centralRoot, repoSlug, flags.branch);
      process.stdout.write(JSON.stringify({ repoSlug, branch: flags.branch, prds }));
      return;
    }
    case 'archive-session': {
      for (const f of ['repo-slug', 'prd-slug', 'branch', 'session-id']) {
        if (!flags[f]) {
          throw new Error('archive-session requires --repo-slug, --prd-slug, --branch, and --session-id');
        }
      }
      const centralRoot = flags.central || defaultCentral();
      const res = core.archiveSession({
        centralRoot,
        repoSlug: flags['repo-slug'],
        prdId: flags['prd-slug'],
        branch: flags.branch,
        sessionId: flags['session-id'],
        transcriptPath: flags.transcript,
        now: flags.now,
      });
      process.stdout.write(JSON.stringify(res));
      return;
    }
```

- [ ] **Step 5: Run to verify it passes + full suite**

Run: `cd /Users/paolo/code/personal/claude-session-manager/plugin && node --test scripts/sm.test.js` → PASS.
Then: `node --test scripts/core/*.test.js scripts/sm.test.js` → ALL PASS.

- [ ] **Step 6: Commit**

```bash
cd /Users/paolo/code/personal/claude-session-manager
git add plugin/scripts/sm.js plugin/scripts/core/index.js plugin/scripts/sm.test.js
git commit -m "feat(cli): reminder, active-prds, archive-session subcommands"
```

---

## Task 4: Hooks — SessionStart reminder, SessionEnd backstop, hooks.json

The hooks are thin glue over the tested CLI/core. They must never crash or block. For testability without polluting the real `~/.claude/session-manager`, both honor an `SM_CENTRAL` override env var.

**Files:**
- Rewrite: `plugin/hooks/session-start`
- Create: `plugin/scripts/session-backstop-hook.js`
- Modify: `plugin/hooks/hooks.json`

- [ ] **Step 1: Rewrite the SessionStart hook**

Replace the ENTIRE contents of `plugin/hooks/session-start` with:

```bash
#!/usr/bin/env bash
# SessionStart hook for session-manager.
# Thin wrapper: inject a one-line reminder about the PRD tracked on this repo+branch.
# Must be fast (~50ms budget) and must never block. All logic lives in the tested CLI.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PLUGIN_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

# shellcheck source=lib.sh
source "${SCRIPT_DIR}/lib.sh"   # for emit_context (platform-aware JSON)

CWD="$(pwd)"

# Not a git repo → nothing to do.
if ! git -C "$CWD" rev-parse --git-dir >/dev/null 2>&1; then
  printf '{}\n'
  exit 0
fi

ROOT="$(git -C "$CWD" rev-parse --show-toplevel 2>/dev/null)" || { printf '{}\n'; exit 0; }
BRANCH="$(git -C "$CWD" rev-parse --abbrev-ref HEAD 2>/dev/null)" || BRANCH="unknown"

# Optional test override for the central store location.
CENTRAL_ARG=()
if [ -n "${SM_CENTRAL:-}" ]; then
  CENTRAL_ARG=(--central "$SM_CENTRAL")
fi

# One tested CLI call; tolerate any failure (never block the session).
LINE="$(node "${PLUGIN_ROOT}/scripts/sm.js" reminder --repo-root "$ROOT" --branch "$BRANCH" "${CENTRAL_ARG[@]}" 2>/dev/null || true)"

emit_context "$LINE"
exit 0
```

- [ ] **Step 2: Create the SessionEnd backstop hook**

Create `plugin/scripts/session-backstop-hook.js`:

```js
#!/usr/bin/env node
/**
 * SessionEnd backstop hook for session-manager.
 * Async, runs once on session close. Lossless preservation: for every active PRD
 * tracked on this repo+branch, archive the raw transcript and record the session,
 * even if the user never ran /save. Never crashes, never blocks.
 */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const core = require('./core');

function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

function git(root, args) {
  try {
    return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

function main() {
  let input = {};
  try {
    input = JSON.parse(readStdin());
  } catch {
    input = {};
  }
  const cwd = input.cwd || process.cwd();
  const sessionId = input.session_id || '';
  const transcriptPath = input.transcript_path || '';
  if (!sessionId) return;

  const root = git(cwd, ['rev-parse', '--show-toplevel']) || cwd;
  if (!git(root, ['rev-parse', '--git-dir'])) return; // not a git repo
  const branch = git(root, ['rev-parse', '--abbrev-ref', 'HEAD']) || 'unknown';
  const repoSlug = core.repoSlugFromRemote(git(root, ['remote', 'get-url', 'origin']), root);

  const central = process.env.SM_CENTRAL || path.join(os.homedir(), '.claude', 'session-manager');
  for (const p of core.findActivePrds(central, repoSlug, branch)) {
    try {
      core.archiveSession({
        centralRoot: central,
        repoSlug,
        prdId: p.prdId,
        branch,
        sessionId,
        transcriptPath,
      });
    } catch {
      // never crash the session over one PRD
    }
  }
}

try {
  main();
} catch {
  // Never crash, never block.
}
```

- [ ] **Step 3: Update hooks.json — remove Stop, repoint SessionEnd**

Replace the ENTIRE contents of `plugin/hooks/hooks.json` with:

```json
{
  "hooks": {
    "SessionStart": [
      {
        "matcher": "startup|clear|compact",
        "hooks": [
          {
            "type": "command",
            "command": "\"${CLAUDE_PLUGIN_ROOT}/hooks/run-hook.cmd\" session-start",
            "async": false
          }
        ]
      }
    ],
    "SessionEnd": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node \"${CLAUDE_PLUGIN_ROOT}/scripts/session-backstop-hook.js\"",
            "async": true
          }
        ]
      }
    ]
  }
}
```

- [ ] **Step 4: Smoke-test the hook plumbing against a temp central store (no real-store pollution)**

The hooks' real logic is the core/CLI calls (already unit-tested). These smoke tests confirm the glue: the bash hook parses and emits valid JSON, and the backstop hook runs without crashing. Both honor `SM_CENTRAL` so nothing touches the real store. Run from `plugin/`:

```bash
cd /Users/paolo/code/personal/claude-session-manager/plugin

# (a) Seed a temp central store with one tracked PRD on branch "main".
SMC="$(mktemp -d)"
REPO="$(mktemp -d)"
mkdir -p "$REPO/.session-manager/auth"
printf '# Auth\n' > "$REPO/.session-manager/auth/prd.md"
printf '## Steps\n- [x] a\n- [ ] b\n' > "$REPO/.session-manager/auth/task-01-a.md"
node scripts/sm.js mirror --repo-root "$REPO" --prd-slug auth --repo-slug repo-a --branch main --central "$SMC" --title 'Auth' --status active --now T1 >/dev/null

# (b) The reminder line the SessionStart hook would emit (its single CLI call):
echo "REMINDER: $(node scripts/sm.js reminder --repo-root "$REPO" --branch main --repo-slug repo-a --central "$SMC")"

# (c) The backstop core path (the hook's identical core call), end to end:
printf '{"x":1}\n' > "$REPO/transcript.jsonl"
node scripts/sm.js archive-session --repo-slug repo-a --prd-slug auth --branch main \
  --session-id smoke-1 --transcript "$REPO/transcript.jsonl" --central "$SMC" --now T2 >/dev/null
test -f "$SMC/repos/repo-a/prds/auth/transcripts/smoke-1.jsonl" && echo "BACKSTOP OK" || echo "BACKSTOP FAIL"

# (d) The backstop HOOK itself must not crash on a SessionEnd-style stdin payload.
# ($REPO is not a git repo, so the hook resolves no slug and exits 0 cleanly — we assert exit 0.)
echo '{"session_id":"smoke-2","transcript_path":"'"$REPO/transcript.jsonl"'","cwd":"'"$REPO"'"}' \
  | SM_CENTRAL="$SMC" node scripts/session-backstop-hook.js
echo "BACKSTOP HOOK EXIT: $?"

rm -rf "$SMC" "$REPO"
```

Expected: a `REMINDER:` line containing `Tracking PRD "Auth" on main: 1/2 done`, then `BACKSTOP OK`, then `BACKSTOP HOOK EXIT: 0`.

Also confirm the SessionStart bash hook parses and emits `{}` when not in a git repo:

```bash
cd "$(mktemp -d)" && bash /Users/paolo/code/personal/claude-session-manager/plugin/hooks/session-start; echo " <- expect {}"
```

- [ ] **Step 5: Run the full test suite (nothing regressed)**

Run: `cd /Users/paolo/code/personal/claude-session-manager/plugin && node --test scripts/core/*.test.js scripts/sm.test.js`
Expected: all pass.

- [ ] **Step 6: Commit**

```bash
cd /Users/paolo/code/personal/claude-session-manager
git add plugin/hooks/session-start plugin/scripts/session-backstop-hook.js plugin/hooks/hooks.json
git commit -m "feat(hooks): SessionStart PRD reminder + SessionEnd lossless backstop; remove Stop hook"
```

---

## Final verification

After all tasks:

- [ ] Full suite green: `cd /Users/paolo/code/personal/claude-session-manager/plugin && node --test scripts/core/*.test.js scripts/sm.test.js`.
- [ ] `hooks/hooks.json` has no `Stop` key and SessionEnd points at `session-backstop-hook.js`.
- [ ] The SessionStart smoke test emits the reminder line for a tracked PRD and `{}` otherwise.
- [ ] Dispatch the final code reviewer for the whole Plan 7 diff (focus: hook crash-safety, slug parity with the commands, the PRD-root vs per-branch session-log distinction, stdin parsing), then report to the user.
