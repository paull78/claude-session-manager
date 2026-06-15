# Per-branch meta.json + rebuild Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a central `meta.json` per PRD that aggregates per-branch task progress, kept live by `mirror` on every save, with a `rebuild` recovery path and CLI/command wiring.

**Architecture:** A new `plugin/scripts/core/meta.js` owns `meta.json` (read/write/update/rollup + `rebuildMeta` reconstruction from the central store). `mirror()` calls into it so every checkpoint refreshes `branchTasks`. The CLI (`sm.js`) gains `rebuild`, `meta-read`, `meta-set`, and enrichment flags on `mirror`. The `track` and `close` commands populate `title`/`status`, retiring the interim `.status` marker.

**Tech Stack:** Pure Node.js (built-ins only), `node:test` runner, POSIX bash command prompts. Zero external dependencies.

---

## Context for the implementer

This plugin tracks PRDs and task progress across parallel copies of the same repo. The reliability mechanism is a **tested CLI core** (`plugin/scripts/core/`) that is the *sole writer/parser* of structured files. The LLM never hand-edits tracked files.

**Existing core modules you will use (do not modify their behavior):**
- `tasks.js` — `parseTasksDir(dir)` returns `{ files: [{ file, items: [{ section, text, done, line }], done, total }], done, total }`; exports `TASK_FILE_RE` (`/^task-.*\.md$/`).
- `atomic.js` — `writeFileAtomic(path, content)` (temp + rename).
- `mirror.js` — `centralPrdDir(centralRoot, repoSlug, prdId)` returns the central PRD directory; `mirror({ repoRoot, prdSlug, centralRoot, repoSlug, branch })` copies the working copy into `branches/{branch}/` and snapshots `prd/v{n}.md`. **You will extend `mirror()` in Task 3.**
- `index.js` — the barrel that re-exports every module. **You will add `meta.js` to it in Task 4.**

**Central store layout** (`centralPrd` = `centralPrdDir(...)`):
```
<centralPrd>/
  prd/v{n}.md                      # versioned PRD snapshots (# Title on first heading)
  branches/{branch}/task-NN-*.md   # per-branch task files (branch may contain "/")
  branches/{branch}/checkpoint.md  # frontmatter incl. "checkpointed: <ISO>" + <decisions> block
  branches/{branch}/session-log.md # "## Session N — <ISO>" entries, each with <decisions> blocks
  transcripts/{sessionId}.jsonl    # archived transcripts (sessionId = basename)
  meta.json                        # THIS PLAN builds it
```

**Run tests with** (from `plugin/`): `node --test scripts/core/*.test.js scripts/sm.test.js`. Use `cd /Users/paolo/code/personal/claude-session-manager/plugin` for npm/test, then return to the repo root for git.

**Branch:** work continues on `prd-task-tracking-pivot`. Do NOT branch or touch main.

---

## File Structure

- **Create:** `plugin/scripts/core/meta.js` — owns `meta.json`: shape, read/write, per-branch + scalar updates, rollup, decision counting, and `rebuildMeta` reconstruction.
- **Create:** `plugin/scripts/core/meta.test.js` — fixture tests for all of the above.
- **Modify:** `plugin/scripts/core/mirror.js` — after copying branch files, refresh `meta.json`.
- **Modify:** `plugin/scripts/core/mirror.test.js` — assert mirror writes meta (add tests, keep existing).
- **Modify:** `plugin/scripts/core/index.js` — re-export `meta.js`.
- **Modify:** `plugin/scripts/sm.js` — `rebuild`, `meta-read`, `meta-set` subcommands + enrichment flags on `mirror`; a shared `defaultCentral()` helper.
- **Modify:** `plugin/scripts/sm.test.js` — CLI tests for the new subcommands.
- **Modify:** `plugin/commands/track.md` — pass `--title`/`--status active` when registering.
- **Modify:** `plugin/commands/close.md` — set `status: completed` via `meta-set`, replacing the `.status` marker.
- **Modify:** `plugin/scripts/core/workflow-integration.test.js` — assert meta is live across the flow.

---

## Task 1: meta.js — shape, read/write, updates, rollup

**Files:**
- Create: `plugin/scripts/core/meta.js`
- Test: `plugin/scripts/core/meta.test.js`

- [ ] **Step 1: Write the failing test**

Create `plugin/scripts/core/meta.test.js`:

```js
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

test('rollup takes the max done/total across branches and lists them sorted', () => {
  let m = defaultMeta();
  m = applyBranchUpdate(m, { branch: 'main', tasks: [], done: 3, total: 12, updatedAt: 'T' });
  m = applyBranchUpdate(m, { branch: 'feature/x', tasks: [], done: 5, total: 12, updatedAt: 'T' });
  assert.deepEqual(rollup(m), { done: 5, total: 12, branches: ['feature/x', 'main'] });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd /Users/paolo/code/personal/claude-session-manager/plugin && node --test scripts/core/meta.test.js`
Expected: FAIL — `Cannot find module './meta'`.

- [ ] **Step 3: Write the minimal implementation**

Create `plugin/scripts/core/meta.js`:

```js
// plugin/scripts/core/meta.js
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { writeFileAtomic } = require('./atomic');

const META_SCHEMA_VERSION = 1;

function metaFilePath(centralPrd) {
  return path.join(centralPrd, 'meta.json');
}

function defaultMeta() {
  return {
    schemaVersion: META_SCHEMA_VERSION,
    title: null,
    status: 'active',
    primaryRepo: null,
    prdArtifact: null,
    branchTasks: {},
    sessionIds: [],
    decisionCount: 0,
    createdAt: null,
    updatedAt: null,
    completedAt: null,
  };
}

function readMeta(centralPrd) {
  try {
    const parsed = JSON.parse(fs.readFileSync(metaFilePath(centralPrd), 'utf8'));
    return { ...defaultMeta(), ...parsed };
  } catch {
    return defaultMeta();
  }
}

function writeMeta(centralPrd, meta) {
  fs.mkdirSync(centralPrd, { recursive: true });
  writeFileAtomic(metaFilePath(centralPrd), JSON.stringify(meta, null, 2) + '\n');
  return metaFilePath(centralPrd);
}

function applyBranchUpdate(meta, { branch, tasks, done, total, updatedAt }) {
  return {
    ...meta,
    branchTasks: {
      ...meta.branchTasks,
      [branch]: { tasks, done, total, updatedAt },
    },
  };
}

function applyFields(meta, fields = {}) {
  const next = { ...meta, sessionIds: [...meta.sessionIds] };
  for (const k of ['title', 'status', 'primaryRepo', 'prdArtifact']) {
    if (fields[k] != null) next[k] = fields[k];
  }
  if (fields.createdAt && !next.createdAt) next.createdAt = fields.createdAt;
  if (fields.updatedAt) next.updatedAt = fields.updatedAt;
  if (fields.completedAt) next.completedAt = fields.completedAt;
  if (fields.sessionId && !next.sessionIds.includes(fields.sessionId)) {
    next.sessionIds.push(fields.sessionId);
  }
  if (typeof fields.decisionCount === 'number') next.decisionCount = fields.decisionCount;
  return next;
}

function rollup(meta) {
  const branches = Object.keys(meta.branchTasks).sort();
  let done = 0;
  let total = 0;
  for (const b of branches) {
    const bt = meta.branchTasks[b];
    if (bt.done > done) done = bt.done;
    if (bt.total > total) total = bt.total;
  }
  return { done, total, branches };
}

module.exports = {
  META_SCHEMA_VERSION,
  metaFilePath,
  defaultMeta,
  readMeta,
  writeMeta,
  applyBranchUpdate,
  applyFields,
  rollup,
};
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd /Users/paolo/code/personal/claude-session-manager/plugin && node --test scripts/core/meta.test.js`
Expected: PASS — all tests green.

- [ ] **Step 5: Commit**

```bash
cd /Users/paolo/code/personal/claude-session-manager
git add plugin/scripts/core/meta.js plugin/scripts/core/meta.test.js
git commit -m "feat(core): meta.json shape, read/write, per-branch + scalar updates, rollup"
```

---

## Task 2: meta.js — countDecisions + rebuildMeta (recovery path)

Reconstruct `meta.json` from the central store on disk. Branch names may contain `/`, so branch directories must be discovered by walking to leaf directories that contain task/checkpoint/log files.

**Files:**
- Modify: `plugin/scripts/core/meta.js`
- Test: `plugin/scripts/core/meta.test.js`

- [ ] **Step 1: Write the failing test**

Append to `plugin/scripts/core/meta.test.js`:

```js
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
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd /Users/paolo/code/personal/claude-session-manager/plugin && node --test scripts/core/meta.test.js`
Expected: FAIL — `countDecisions`/`rebuildMeta`/`findBranchDirs` are not exported.

- [ ] **Step 3: Write the minimal implementation**

In `plugin/scripts/core/meta.js`, add `parseTasksDir` and `TASK_FILE_RE` to the requires at the top:

```js
const { parseTasksDir, TASK_FILE_RE } = require('./tasks');
```

Add these functions above `module.exports`:

```js
// Walk branches/ to leaf directories (those holding task/checkpoint/log files),
// returning each branch's name as the path relative to branches/ ("feature/x").
function findBranchDirs(branchesRoot) {
  const result = [];
  function walk(absDir, rel) {
    let entries;
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true });
    } catch {
      return;
    }
    const files = entries.filter((e) => e.isFile()).map((e) => e.name);
    const isLeaf =
      files.includes('checkpoint.md') ||
      files.includes('session-log.md') ||
      files.some((n) => TASK_FILE_RE.test(n));
    if (isLeaf) {
      if (rel) result.push(rel);
      return;
    }
    for (const e of entries) {
      if (e.isDirectory()) walk(path.join(absDir, e.name), rel ? `${rel}/${e.name}` : e.name);
    }
  }
  walk(branchesRoot, '');
  return result.sort();
}

function readSafe(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function decisionsInText(text) {
  let n = 0;
  for (const m of text.matchAll(/<decisions>\n([\s\S]*?)\n<\/decisions>/g)) {
    for (const line of m[1].split('\n')) {
      if (/^-\s+\S/.test(line)) n++;
    }
  }
  return n;
}

function countDecisions(centralPrd) {
  const branchesRoot = path.join(centralPrd, 'branches');
  let total = 0;
  for (const branch of findBranchDirs(branchesRoot)) {
    const bdir = path.join(branchesRoot, branch);
    for (const fname of ['checkpoint.md', 'session-log.md']) {
      const text = readSafe(path.join(bdir, fname));
      if (text) total += decisionsInText(text);
    }
  }
  return total;
}

function sessionDates(bdir) {
  const text = readSafe(path.join(bdir, 'session-log.md'));
  if (!text) return [];
  const out = [];
  for (const m of text.matchAll(/^## Session \d+ — (.+)$/gm)) out.push(m[1].trim());
  return out;
}

function checkpointDate(bdir) {
  const text = readSafe(path.join(bdir, 'checkpoint.md'));
  if (!text) return null;
  const m = text.match(/^checkpointed:\s*(.+)$/m);
  return m ? m[1].trim() : null;
}

function latestPrdContent(centralPrd) {
  const snapDir = path.join(centralPrd, 'prd');
  let names;
  try {
    names = fs.readdirSync(snapDir);
  } catch {
    return null;
  }
  let max = 0;
  let file = null;
  for (const n of names) {
    const m = n.match(/^v(\d+)\.md$/);
    if (m && Number(m[1]) > max) {
      max = Number(m[1]);
      file = n;
    }
  }
  return file ? readSafe(path.join(snapDir, file)) : null;
}

function titleFromPrd(content) {
  if (!content) return null;
  for (const line of content.split('\n')) {
    const m = line.match(/^#\s+(.*\S)\s*$/);
    if (m) return m[1];
  }
  return null;
}

function sessionIdsFromTranscripts(centralPrd) {
  try {
    return fs
      .readdirSync(path.join(centralPrd, 'transcripts'))
      .filter((n) => n.endsWith('.jsonl'))
      .map((n) => n.replace(/\.jsonl$/, ''))
      .sort();
  } catch {
    return [];
  }
}

// Reconstruct meta.json from the central store. Derived fields (branchTasks,
// decisionCount, sessionIds, dates, title) come from disk; status/completedAt/
// prdArtifact are preserved from any existing meta since they are authored.
function rebuildMeta(centralPrd, { repoSlug } = {}) {
  const existing = readMeta(centralPrd);
  const branchesRoot = path.join(centralPrd, 'branches');
  const branchTasks = {};
  const allDates = [];
  for (const branch of findBranchDirs(branchesRoot)) {
    const bdir = path.join(branchesRoot, branch);
    const parsed = parseTasksDir(bdir);
    const tasks = parsed.files.flatMap((f) => f.items.map((it) => ({ text: it.text, done: it.done })));
    const dates = sessionDates(bdir);
    const cpDate = checkpointDate(bdir);
    if (cpDate) dates.push(cpDate);
    for (const d of dates) allDates.push(d);
    const updatedAt = dates.length ? dates.slice().sort().at(-1) : null;
    branchTasks[branch] = { tasks, done: parsed.done, total: parsed.total, updatedAt };
  }
  const sorted = allDates.slice().sort();
  return {
    ...defaultMeta(),
    title: titleFromPrd(latestPrdContent(centralPrd)) || existing.title,
    status: existing.status || 'active',
    primaryRepo: repoSlug || existing.primaryRepo,
    prdArtifact: existing.prdArtifact,
    branchTasks,
    sessionIds: sessionIdsFromTranscripts(centralPrd),
    decisionCount: countDecisions(centralPrd),
    createdAt: sorted.length ? sorted[0] : existing.createdAt,
    updatedAt: sorted.length ? sorted.at(-1) : existing.updatedAt,
    completedAt: existing.completedAt,
  };
}
```

Add the new names to `module.exports`:

```js
module.exports = {
  META_SCHEMA_VERSION,
  metaFilePath,
  defaultMeta,
  readMeta,
  writeMeta,
  applyBranchUpdate,
  applyFields,
  rollup,
  findBranchDirs,
  countDecisions,
  rebuildMeta,
};
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd /Users/paolo/code/personal/claude-session-manager/plugin && node --test scripts/core/meta.test.js`
Expected: PASS — all tests green.

- [ ] **Step 5: Commit**

```bash
cd /Users/paolo/code/personal/claude-session-manager
git add plugin/scripts/core/meta.js plugin/scripts/core/meta.test.js
git commit -m "feat(core): countDecisions + rebuildMeta reconstruction from central store"
```

---

## Task 3: Wire mirror() to keep meta.json live

After `mirror()` copies the working copy into the branch dir, refresh `meta.json`: update this branch's task aggregate and merge optional enrichment (`title`, `status`, `sessionId`, `prdArtifact`). `primaryRepo` is the `repoSlug`. `decisionCount` is derived via `countDecisions`.

**Files:**
- Modify: `plugin/scripts/core/mirror.js`
- Test: `plugin/scripts/core/mirror.test.js`

- [ ] **Step 1: Write the failing test**

Append to `plugin/scripts/core/mirror.test.js`:

```js
const { readMeta } = require('./meta');

test('mirror writes meta.json with this branch task aggregate and updatedAt', () => {
  const { repoRoot, centralRoot } = setup();
  mirror({
    repoRoot, prdSlug: 'auth', centralRoot, repoSlug: 'repo-a', branch: 'main',
    title: 'Auth', status: 'active', now: '2026-06-15T00:00:00Z',
  });
  const meta = readMeta(centralPrdDir(centralRoot, 'repo-a', 'auth'));
  assert.equal(meta.title, 'Auth');
  assert.equal(meta.status, 'active');
  assert.equal(meta.primaryRepo, 'repo-a');
  assert.equal(meta.branchTasks.main.done, 1); // task-01 has [x], task-02 has [ ]
  assert.equal(meta.branchTasks.main.total, 2);
  assert.equal(meta.branchTasks.main.updatedAt, '2026-06-15T00:00:00Z');
  assert.equal(meta.createdAt, '2026-06-15T00:00:00Z');
});

test('mirror preserves an existing title when none is passed and tracks two branches', () => {
  const { repoRoot, centralRoot } = setup();
  mirror({ repoRoot, prdSlug: 'auth', centralRoot, repoSlug: 'repo-a', branch: 'main', title: 'Auth', now: 'T1' });
  mirror({ repoRoot, prdSlug: 'auth', centralRoot, repoSlug: 'repo-a', branch: 'feature/x', now: 'T2' });
  const meta = readMeta(centralPrdDir(centralRoot, 'repo-a', 'auth'));
  assert.equal(meta.title, 'Auth'); // preserved from first call
  assert.equal(meta.createdAt, 'T1'); // set once
  assert.equal(meta.updatedAt, 'T2');
  assert.deepEqual(Object.keys(meta.branchTasks).sort(), ['feature/x', 'main']);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd /Users/paolo/code/personal/claude-session-manager/plugin && node --test scripts/core/mirror.test.js`
Expected: FAIL — `meta.title` is `undefined`/`null` (mirror does not write meta yet).

- [ ] **Step 3: Write the implementation**

In `plugin/scripts/core/mirror.js`, extend the top requires:

```js
const { prdDir, listTaskFiles } = require('./workingcopy');
const { parseTasksDir } = require('./tasks');
const meta = require('./meta');
```

Change the `mirror` signature to capture the enrichment fields and a `now` override:

```js
function mirror({ repoRoot, prdSlug, centralRoot, repoSlug, branch, title, status, prdArtifact, sessionId, now }) {
```

Then, immediately before the final `return { ... }`, add the meta refresh:

```js
  // 3. Refresh central meta.json for this PRD (per-branch aggregate + enrichment).
  const stamp = now || new Date().toISOString();
  const parsed = parseTasksDir(workDir);
  const tasks = parsed.files.flatMap((f) => f.items.map((it) => ({ text: it.text, done: it.done })));
  let m = meta.readMeta(centralPrd);
  m = meta.applyBranchUpdate(m, { branch, tasks, done: parsed.done, total: parsed.total, updatedAt: stamp });
  m = meta.applyFields(m, {
    title,
    status,
    primaryRepo: repoSlug,
    prdArtifact,
    sessionId,
    createdAt: stamp, // applyFields only sets this if currently absent
    updatedAt: stamp,
    decisionCount: meta.countDecisions(centralPrd),
  });
  meta.writeMeta(centralPrd, m);
```

Add `metaUpdated: true` to the returned object so callers can observe it:

```js
  return {
    prdVersion: prdResult ? prdResult.version : null,
    prdChanged: prdResult ? prdResult.changed : false,
    taskFiles,
    branch,
    centralPrd,
    metaUpdated: true,
  };
```

- [ ] **Step 4: Run the full core suite to verify nothing regressed**

Run: `cd /Users/paolo/code/personal/claude-session-manager/plugin && node --test scripts/core/*.test.js scripts/sm.test.js`
Expected: PASS — existing mirror tests still green (they ignore meta), new meta tests pass.

- [ ] **Step 5: Commit**

```bash
cd /Users/paolo/code/personal/claude-session-manager
git add plugin/scripts/core/mirror.js plugin/scripts/core/mirror.test.js
git commit -m "feat(core): mirror keeps central meta.json live on every snapshot"
```

---

## Task 4: CLI — rebuild, meta-read, meta-set + mirror enrichment flags

**Files:**
- Modify: `plugin/scripts/core/index.js`
- Modify: `plugin/scripts/sm.js`
- Test: `plugin/scripts/sm.test.js`

- [ ] **Step 1: Export meta from the barrel**

In `plugin/scripts/core/index.js`, add a line inside `module.exports`:

```js
  ...require('./mirror'),
  ...require('./meta'),
};
```

- [ ] **Step 2: Write the failing test**

Append to `plugin/scripts/sm.test.js`. This file already defines `run(args)` (returns the stdout **string**) and `runFailing(args)` (returns the thrown error with `.status`/`.stderr`); reuse them. Temp dirs are created inline with `fs.mkdtempSync(path.join(os.tmpdir(), 'sm-cli-...'))` — follow that pattern (there is no `tmp()` helper).

```js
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
  // delete meta.json, then rebuild it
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
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `cd /Users/paolo/code/personal/claude-session-manager/plugin && node --test scripts/sm.test.js`
Expected: FAIL — `unknown command: meta-read` (and friends).

- [ ] **Step 4: Implement the CLI changes**

In `plugin/scripts/sm.js`, add a helper near the top of the file (after the requires):

```js
function defaultCentral() {
  return path.join(os.homedir(), '.claude', 'session-manager');
}
```

Replace the `mirror` case's `centralRoot` line and `core.mirror(...)` call to thread the new flags and use the helper:

```js
    case 'mirror': {
      if (!flags['repo-root'] || !flags['prd-slug'] || !flags['repo-slug'] || !flags.branch) {
        throw new Error('mirror requires --repo-root, --prd-slug, --repo-slug, and --branch');
      }
      const centralRoot = flags.central || defaultCentral();
      const res = core.mirror({
        repoRoot: flags['repo-root'],
        prdSlug: flags['prd-slug'],
        centralRoot,
        repoSlug: flags['repo-slug'],
        branch: flags.branch,
        title: flags.title,
        status: flags.status,
        prdArtifact: flags['prd-artifact'],
        sessionId: flags['session-id'],
        now: flags.now,
      });
      process.stdout.write(JSON.stringify(res));
      return;
    }
```

Add three new cases before `default:`:

```js
    case 'meta-read': {
      if (!flags['repo-slug'] || !flags['prd-slug']) {
        throw new Error('meta-read requires --repo-slug and --prd-slug');
      }
      const centralRoot = flags.central || defaultCentral();
      const centralPrd = core.centralPrdDir(centralRoot, flags['repo-slug'], flags['prd-slug']);
      const meta = core.readMeta(centralPrd);
      process.stdout.write(JSON.stringify({ meta, rollup: core.rollup(meta) }));
      return;
    }
    case 'meta-set': {
      if (!flags['repo-slug'] || !flags['prd-slug']) {
        throw new Error('meta-set requires --repo-slug and --prd-slug');
      }
      const centralRoot = flags.central || defaultCentral();
      const centralPrd = core.centralPrdDir(centralRoot, flags['repo-slug'], flags['prd-slug']);
      const now = flags.now || new Date().toISOString();
      let meta = core.readMeta(centralPrd);
      meta = core.applyFields(meta, {
        title: flags.title,
        status: flags.status,
        completedAt: flags['completed-at'],
        updatedAt: now,
      });
      core.writeMeta(centralPrd, meta);
      process.stdout.write(JSON.stringify({ success: true, status: meta.status }));
      return;
    }
    case 'rebuild': {
      if (!flags['repo-slug'] || !flags['prd-slug']) {
        throw new Error('rebuild requires --repo-slug and --prd-slug');
      }
      const centralRoot = flags.central || defaultCentral();
      const centralPrd = core.centralPrdDir(centralRoot, flags['repo-slug'], flags['prd-slug']);
      const meta = core.rebuildMeta(centralPrd, { repoSlug: flags['repo-slug'] });
      core.writeMeta(centralPrd, meta);
      process.stdout.write(JSON.stringify({ success: true, meta, rollup: core.rollup(meta) }));
      return;
    }
```

Also update the existing `mirror` case if it currently inlines `path.join(os.homedir(), ...)` — replace that with `defaultCentral()` for consistency (shown above).

- [ ] **Step 5: Run the test to verify it passes**

Run: `cd /Users/paolo/code/personal/claude-session-manager/plugin && node --test scripts/sm.test.js`
Expected: PASS.

- [ ] **Step 6: Run the full suite**

Run: `cd /Users/paolo/code/personal/claude-session-manager/plugin && node --test scripts/core/*.test.js scripts/sm.test.js`
Expected: PASS — everything green.

- [ ] **Step 7: Commit**

```bash
cd /Users/paolo/code/personal/claude-session-manager
git add plugin/scripts/sm.js plugin/scripts/core/index.js plugin/scripts/sm.test.js
git commit -m "feat(cli): rebuild, meta-read, meta-set subcommands + mirror enrichment flags"
```

---

## Task 5: Command wiring — track sets title/status, close sets completed

Migrate the commands so meta carries a human title and a real status. Retire the interim `.status` marker from `close`.

**Files:**
- Modify: `plugin/commands/track.md`
- Modify: `plugin/commands/close.md`
- Modify: `plugin/scripts/core/workflow-integration.test.js`

- [ ] **Step 1: Update track.md to pass title + status on register**

In `plugin/commands/track.md`, the `## Register` section currently is:

```bash
node "$SM" mirror --repo-root "$ROOT" --prd-slug "$PRD_SLUG" --repo-slug "$REPO_SLUG" --branch "$BRANCH"
```

Replace it with (note the new flags; `<PRD title>` is the human title you authored/adopted):

````markdown
## Register

```bash
node "$SM" mirror --repo-root "$ROOT" --prd-slug "$PRD_SLUG" --repo-slug "$REPO_SLUG" --branch "$BRANCH" --title "<PRD title>" --status active
```

This first snapshot also creates the PRD's `meta.json` in the central store, with the title, `status: active`, and this branch's task counts (all unchecked at registration).
````

- [ ] **Step 2: Update close.md to set completed status via meta-set**

In `plugin/commands/close.md`, the `## Index, mark complete, mirror` section currently has three numbered items where item 2 writes a `.status` file. Replace the entire numbered list with:

````markdown
## Index, mark complete, mirror

1. Add an entry to `~/.claude/session-manager/knowledge-index.json` (an object `{ "schemaVersion": 1, "entries": [...] }`; create it if absent). Each entry: `{ "project": "<$PRD_SLUG>", "repo": "<$REPO_SLUG>", "completedAt": "<ISO>", "summary": "<one line>", "tags": [...], "takeawayPath": "<$PRD_DIR/takeaway.md>" }`. Extract 5–15 tags from the takeaway.
2. Mirror the final state: `node "$SM" mirror --repo-root "$ROOT" --prd-slug "$PRD_SLUG" --repo-slug "$REPO_SLUG" --branch "$BRANCH"`.
3. Mark the PRD complete in the durable store:
   ```bash
   node "$SM" meta-set --repo-slug "$REPO_SLUG" --prd-slug "$PRD_SLUG" --status completed --completed-at "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
   ```
````

(Run `meta-set` *after* `mirror`, since `mirror` does not pass `--status` and therefore will not overwrite the completed status.)

- [ ] **Step 3: Add a meta assertion to the workflow integration test**

Open `plugin/scripts/core/workflow-integration.test.js`. It already drives the track → save → resume flow through the core functions / CLI. Find the point after a `mirror` call where the central store exists, and add an assertion block. Adapt variable names to those already in the test (e.g. the existing `centralRoot`/`repoSlug`/`prdSlug`/`branch`). Insert near the end of the main end-to-end test:

```js
// meta.json is live after the flow
const { readMeta, rollup, rebuildMeta } = require('./meta');
const centralPrd = require('./mirror').centralPrdDir(centralRoot, repoSlug, prdSlug);
const meta = readMeta(centralPrd);
assert.ok(meta.branchTasks[branch], 'branch is tracked in meta');
assert.equal(typeof meta.branchTasks[branch].total, 'number');
const r = rollup(meta);
assert.ok(r.total >= 0);
// rebuild reproduces the same per-branch totals
const rebuilt = rebuildMeta(centralPrd, { repoSlug });
assert.equal(rebuilt.branchTasks[branch].total, meta.branchTasks[branch].total);
assert.equal(rebuilt.branchTasks[branch].done, meta.branchTasks[branch].done);
```

If `require('./meta')` / `require('./mirror')` are already imported at the top of the file, reuse those imports instead of re-requiring inline.

- [ ] **Step 4: Run the full suite**

Run: `cd /Users/paolo/code/personal/claude-session-manager/plugin && node --test scripts/core/*.test.js scripts/sm.test.js`
Expected: PASS — every test green.

- [ ] **Step 5: Commit**

```bash
cd /Users/paolo/code/personal/claude-session-manager
git add plugin/commands/track.md plugin/commands/close.md plugin/scripts/core/workflow-integration.test.js
git commit -m "feat(commands): track sets title/status, close sets completed via meta-set"
```

---

## Final verification

After all tasks:

- [ ] Run the full suite once more: `cd /Users/paolo/code/personal/claude-session-manager/plugin && node --test scripts/core/*.test.js scripts/sm.test.js` — all green.
- [ ] `grep -rn '\.status' plugin/commands/` returns no remaining writes of the interim marker in `close.md`.
- [ ] Dispatch the final code reviewer for the whole Plan 5 diff, then use superpowers:finishing-a-development-branch.
