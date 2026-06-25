# Working-Copy + Mirror Implementation Plan (Plan 2 of the PRD-tracking pivot)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the layer that manages a PRD's in-repo working copy (`<repo>/.session-manager/<prd-slug>/`), keeps it out of git, and mirrors it into the central durable store keyed by `(repoSlug, branch, prdId)` — versioning the PRD and snapshotting task files / checkpoint / session-log per branch.

**Architecture:** Pure-ish Node modules under `plugin/scripts/core/` that take explicit base directories (so they're unit-testable against temp dirs, never the real `~/.claude`), plus three new `sm.js` subcommands. Builds directly on Plan 1's `tasks` (`TASK_FILE_RE`, `parseTasksDir`) and `atomic` (`writeFileAtomic`).

**Tech Stack:** Node.js ≥18 built-ins only (`node:fs`, `node:path`, `node:os`, `node:test`, `node:assert`). No npm dependencies.

**Scope:** Implements spec §5.1 (in-repo layout + `.gitignore`), §5.2 (central mirror paths + versioned PRD snapshots), and the `mirror` CLI verb from §8. It does NOT build `meta.json`, per-branch aggregation, `rebuild`, the bundled skills, the commands, hooks, dashboard, or migration — those are later plans. The central session-log MERGE across branches is also deferred to Plan 5; here each branch keeps its own snapshot under `branches/<branch>/session-log.md`.

**Prerequisite:** Plan 1 is merged/committed on this branch. Verify before starting: `cd plugin && npm test` shows 36 passing.

---

## Identifiers (locked here)

- **prd-slug**: derived from the PRD title via `slugify`. This single value is BOTH the in-repo directory name AND the central `prdId`. There is no separate id.
- **repoSlug**: passed in explicitly by the caller (resolved by the command layer in Plan 4). The modules here never guess it.
- **central root**: defaults to `~/.claude/session-manager` in the CLI; always injectable as a parameter in the modules.

## Layout (locked here)

In-repo working copy:
```
<repoRoot>/.session-manager/<prd-slug>/
  prd.md
  task-01-<name>.md ...
  checkpoint.md
  session-log.md
```

Central mirror:
```
<centralRoot>/repos/<repoSlug>/prds/<prd-slug>/
  prd/v1.md, v2.md, ...                 # versioned, content-hash deduped
  branches/<branch>/task-01-<name>.md   # snapshot of the working task files
  branches/<branch>/checkpoint.md
  branches/<branch>/session-log.md
```

## Module / file map

- `plugin/scripts/core/slug.js` — `slugify(title)`.
- `plugin/scripts/core/workingcopy.js` — `prdDir`, `ensurePrdDir`, `listTaskFiles`, `WORKING_DIR`.
- `plugin/scripts/core/gitignore.js` — `ensureIgnored(repoRoot, entry)` (idempotent, marked block).
- `plugin/scripts/core/mirror.js` — `centralPrdDir`, `latestPrdVersion`, `snapshotPrd`, `mirror`.
- `plugin/scripts/core/index.js` — extend re-exports.
- `plugin/scripts/sm.js` — add `slugify`, `ensure-gitignore`, `mirror` subcommands.
- Colocated `*.test.js` for each module + `sm.test.js` additions.

Run the suite: `cd plugin && npm test`

---

## Task 1: `slugify`

**Files:**
- Create: `plugin/scripts/core/slug.js`
- Test: `plugin/scripts/core/slug.test.js`

- [ ] **Step 1: Write the failing test**

```javascript
// plugin/scripts/core/slug.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { slugify } = require('./slug');

test('slugify lowercases and hyphenates', () => {
  assert.equal(slugify('Add OAuth Login'), 'add-oauth-login');
});

test('slugify strips punctuation and collapses separators', () => {
  assert.equal(slugify('Foo / Bar!!  Baz'), 'foo-bar-baz');
});

test('slugify trims leading/trailing hyphens', () => {
  assert.equal(slugify('  --Hello--  '), 'hello');
});

test('slugify falls back to "untitled" for empty input', () => {
  assert.equal(slugify('   '), 'untitled');
  assert.equal(slugify('!!!'), 'untitled');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test plugin/scripts/core/slug.test.js`
Expected: FAIL — `Cannot find module './slug'`.

- [ ] **Step 3: Write minimal implementation**

```javascript
// plugin/scripts/core/slug.js
'use strict';

function slugify(title) {
  const slug = String(title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'untitled';
}

module.exports = { slugify };
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test plugin/scripts/core/slug.test.js`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add plugin/scripts/core/slug.js plugin/scripts/core/slug.test.js
git commit -m "feat(core): slugify for PRD identifiers"
```

---

## Task 2: working-copy path helpers

**Files:**
- Create: `plugin/scripts/core/workingcopy.js`
- Test: `plugin/scripts/core/workingcopy.test.js`

Reuses `TASK_FILE_RE` exported from `tasks.js` (Plan 1, Task 4) so the definition of "a task file" lives in one place.

- [ ] **Step 1: Write the failing test**

```javascript
// plugin/scripts/core/workingcopy.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { prdDir, ensurePrdDir, listTaskFiles, WORKING_DIR } = require('./workingcopy');

test('prdDir composes <repoRoot>/.session-manager/<slug>', () => {
  assert.equal(prdDir('/repo', 'my-prd'), path.join('/repo', WORKING_DIR, 'my-prd'));
});

test('ensurePrdDir creates the nested directory and returns it', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-wc-'));
  const dir = ensurePrdDir(repo, 'my-prd');
  assert.ok(fs.existsSync(dir));
  assert.equal(dir, prdDir(repo, 'my-prd'));
});

test('listTaskFiles returns only task-*.md, sorted', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-wc-'));
  const dir = ensurePrdDir(repo, 'p');
  fs.writeFileSync(path.join(dir, 'task-02-b.md'), 'x');
  fs.writeFileSync(path.join(dir, 'task-01-a.md'), 'x');
  fs.writeFileSync(path.join(dir, 'prd.md'), 'x');
  fs.writeFileSync(path.join(dir, 'checkpoint.md'), 'x');
  assert.deepEqual(listTaskFiles(dir), ['task-01-a.md', 'task-02-b.md']);
});

test('listTaskFiles returns [] for a missing directory', () => {
  assert.deepEqual(listTaskFiles('/no/such/dir'), []);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test plugin/scripts/core/workingcopy.test.js`
Expected: FAIL — `Cannot find module './workingcopy'`.

- [ ] **Step 3: Write minimal implementation**

```javascript
// plugin/scripts/core/workingcopy.js
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { TASK_FILE_RE } = require('./tasks');

const WORKING_DIR = '.session-manager';

function prdDir(repoRoot, prdSlug) {
  return path.join(repoRoot, WORKING_DIR, prdSlug);
}

function ensurePrdDir(repoRoot, prdSlug) {
  const dir = prdDir(repoRoot, prdSlug);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function listTaskFiles(dir) {
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  return names.filter((n) => TASK_FILE_RE.test(n)).sort();
}

module.exports = { prdDir, ensurePrdDir, listTaskFiles, WORKING_DIR };
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test plugin/scripts/core/workingcopy.test.js`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add plugin/scripts/core/workingcopy.js plugin/scripts/core/workingcopy.test.js
git commit -m "feat(core): in-repo working-copy path helpers"
```

---

## Task 3: idempotent `.gitignore` handling

**Files:**
- Create: `plugin/scripts/core/gitignore.js`
- Test: `plugin/scripts/core/gitignore.test.js`

`ensureIgnored(repoRoot, entry)` ensures `entry` is ignored, inside a clearly-marked block, and is idempotent (running twice makes no second change). It treats `entry` as already-handled if that exact line appears anywhere in `.gitignore` (so a user who manually ignored it isn't duplicated).

- [ ] **Step 1: Write the failing test**

```javascript
// plugin/scripts/core/gitignore.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ensureIgnored, BEGIN } = require('./gitignore');

function repo() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'sm-gi-'));
}

test('creates .gitignore with a marked block when none exists', () => {
  const r = repo();
  const res = ensureIgnored(r, '.session-manager/');
  assert.equal(res.changed, true);
  const content = fs.readFileSync(path.join(r, '.gitignore'), 'utf8');
  assert.ok(content.includes(BEGIN));
  assert.ok(content.includes('.session-manager/'));
});

test('appends to an existing .gitignore without clobbering it', () => {
  const r = repo();
  fs.writeFileSync(path.join(r, '.gitignore'), 'node_modules\n');
  ensureIgnored(r, '.session-manager/');
  const content = fs.readFileSync(path.join(r, '.gitignore'), 'utf8');
  assert.ok(content.startsWith('node_modules\n'));
  assert.ok(content.includes('.session-manager/'));
});

test('is idempotent — second call makes no change', () => {
  const r = repo();
  ensureIgnored(r, '.session-manager/');
  const res2 = ensureIgnored(r, '.session-manager/');
  assert.equal(res2.changed, false);
  const occurrences = fs.readFileSync(path.join(r, '.gitignore'), 'utf8')
    .split('\n').filter((l) => l === '.session-manager/').length;
  assert.equal(occurrences, 1);
});

test('treats a pre-existing manual ignore as satisfied', () => {
  const r = repo();
  fs.writeFileSync(path.join(r, '.gitignore'), '.session-manager/\n');
  const res = ensureIgnored(r, '.session-manager/');
  assert.equal(res.changed, false);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test plugin/scripts/core/gitignore.test.js`
Expected: FAIL — `Cannot find module './gitignore'`.

- [ ] **Step 3: Write minimal implementation**

```javascript
// plugin/scripts/core/gitignore.js
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const BEGIN = '# >>> claude-session-manager >>>';
const END = '# <<< claude-session-manager <<<';

function ensureIgnored(repoRoot, entry = '.session-manager/') {
  const file = path.join(repoRoot, '.gitignore');
  let content = '';
  try {
    content = fs.readFileSync(file, 'utf8');
  } catch {
    content = '';
  }
  // Already ignored (in our block or manually)? Nothing to do.
  if (content.split('\n').includes(entry)) {
    return { changed: false, file };
  }
  const block = [BEGIN, entry, END].join('\n');
  const base = content === '' ? '' : content.endsWith('\n') ? content : content + '\n';
  const spacer = base === '' ? '' : '\n';
  fs.writeFileSync(file, base + spacer + block + '\n', 'utf8');
  return { changed: true, file };
}

module.exports = { ensureIgnored, BEGIN, END };
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test plugin/scripts/core/gitignore.test.js`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add plugin/scripts/core/gitignore.js plugin/scripts/core/gitignore.test.js
git commit -m "feat(core): idempotent .gitignore block management"
```

---

## Task 4: versioned PRD snapshot (content-hash dedup)

**Files:**
- Create: `plugin/scripts/core/mirror.js`
- Test: `plugin/scripts/core/mirror-snapshot.test.js`

`centralPrdDir`, `latestPrdVersion`, and `snapshotPrd` — write `prd/vN.md`, but only bump the version when the content actually differs from the latest snapshot.

- [ ] **Step 1: Write the failing test**

```javascript
// plugin/scripts/core/mirror-snapshot.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { centralPrdDir, latestPrdVersion, snapshotPrd } = require('./mirror');

test('centralPrdDir composes the keyed central path', () => {
  assert.equal(
    centralPrdDir('/central', 'repo-a', 'my-prd'),
    path.join('/central', 'repos', 'repo-a', 'prds', 'my-prd'),
  );
});

test('snapshotPrd writes v1 on first call', () => {
  const cp = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-snap-'));
  const res = snapshotPrd(cp, '# PRD\nbody\n');
  assert.equal(res.version, 1);
  assert.equal(res.changed, true);
  assert.equal(fs.readFileSync(path.join(cp, 'prd', 'v1.md'), 'utf8'), '# PRD\nbody\n');
});

test('snapshotPrd does not bump version when content is unchanged', () => {
  const cp = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-snap-'));
  snapshotPrd(cp, 'same\n');
  const res = snapshotPrd(cp, 'same\n');
  assert.equal(res.version, 1);
  assert.equal(res.changed, false);
  assert.equal(latestPrdVersion(path.join(cp, 'prd')), 1);
});

test('snapshotPrd bumps to v2 when content changes', () => {
  const cp = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-snap-'));
  snapshotPrd(cp, 'one\n');
  const res = snapshotPrd(cp, 'two\n');
  assert.equal(res.version, 2);
  assert.equal(res.changed, true);
  assert.equal(fs.readFileSync(path.join(cp, 'prd', 'v2.md'), 'utf8'), 'two\n');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test plugin/scripts/core/mirror-snapshot.test.js`
Expected: FAIL — `Cannot find module './mirror'`.

- [ ] **Step 3: Write minimal implementation**

```javascript
// plugin/scripts/core/mirror.js
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { writeFileAtomic } = require('./atomic');
const { prdDir, listTaskFiles } = require('./workingcopy');

function centralPrdDir(centralRoot, repoSlug, prdId) {
  return path.join(centralRoot, 'repos', repoSlug, 'prds', prdId);
}

function latestPrdVersion(snapDir) {
  let names;
  try {
    names = fs.readdirSync(snapDir);
  } catch {
    return 0;
  }
  let max = 0;
  for (const n of names) {
    const m = n.match(/^v(\d+)\.md$/);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return max;
}

function snapshotPrd(centralPrd, content) {
  const snapDir = path.join(centralPrd, 'prd');
  fs.mkdirSync(snapDir, { recursive: true });
  const latest = latestPrdVersion(snapDir);
  if (latest > 0) {
    const prev = fs.readFileSync(path.join(snapDir, `v${latest}.md`), 'utf8');
    if (prev === content) {
      return { version: latest, file: path.join(snapDir, `v${latest}.md`), changed: false };
    }
  }
  const version = latest + 1;
  const file = path.join(snapDir, `v${version}.md`);
  writeFileAtomic(file, content);
  return { version, file, changed: true };
}

module.exports = { centralPrdDir, latestPrdVersion, snapshotPrd };
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test plugin/scripts/core/mirror-snapshot.test.js`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add plugin/scripts/core/mirror.js plugin/scripts/core/mirror-snapshot.test.js
git commit -m "feat(core): versioned PRD snapshot with content dedup"
```

---

## Task 5: `mirror` orchestration (working copy → central, per branch)

**Files:**
- Modify: `plugin/scripts/core/mirror.js`
- Test: `plugin/scripts/core/mirror.test.js`

`mirror({ repoRoot, prdSlug, centralRoot, repoSlug, branch })` snapshots `prd.md` (versioned) and copies the current task files + `checkpoint.md` + `session-log.md` into `branches/<branch>/`. Stale task snapshots from a previous mirror are cleared first, so a removed task file disappears from the central branch snapshot.

- [ ] **Step 1: Write the failing test**

```javascript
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test plugin/scripts/core/mirror.test.js`
Expected: FAIL — `mirror is not a function`.

- [ ] **Step 3: Write minimal implementation (append to mirror.js; extend exports)**

```javascript
function mirror({ repoRoot, prdSlug, centralRoot, repoSlug, branch }) {
  const workDir = prdDir(repoRoot, prdSlug);
  const centralPrd = centralPrdDir(centralRoot, repoSlug, prdSlug);

  // 1. PRD versioned snapshot (only if prd.md exists).
  let prdResult = null;
  const prdPath = path.join(workDir, 'prd.md');
  if (fs.existsSync(prdPath)) {
    prdResult = snapshotPrd(centralPrd, fs.readFileSync(prdPath, 'utf8'));
  }

  // 2. Per-branch snapshot. Clear stale task files first so removals propagate.
  const branchDir = path.join(centralPrd, 'branches', branch);
  fs.mkdirSync(branchDir, { recursive: true });
  for (const stale of listTaskFiles(branchDir)) {
    fs.rmSync(path.join(branchDir, stale));
  }

  const taskFiles = listTaskFiles(workDir);
  for (const name of taskFiles) {
    writeFileAtomic(path.join(branchDir, name), fs.readFileSync(path.join(workDir, name), 'utf8'));
  }
  for (const name of ['checkpoint.md', 'session-log.md']) {
    const src = path.join(workDir, name);
    if (fs.existsSync(src)) {
      writeFileAtomic(path.join(branchDir, name), fs.readFileSync(src, 'utf8'));
    }
  }

  return {
    prdVersion: prdResult ? prdResult.version : null,
    prdChanged: prdResult ? prdResult.changed : false,
    taskFiles,
    branch,
    centralPrd,
  };
}

module.exports = { centralPrdDir, latestPrdVersion, snapshotPrd, mirror };
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test plugin/scripts/core/mirror.test.js`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add plugin/scripts/core/mirror.js plugin/scripts/core/mirror.test.js
git commit -m "feat(core): mirror working copy to central store per branch"
```

---

## Task 6: extend the public index

**Files:**
- Modify: `plugin/scripts/core/index.js`
- Test: `plugin/scripts/core/index.test.js`

Add the new modules to the barrel and extend the existing export test.

- [ ] **Step 1: Extend the failing test**

Replace the single assertion list in `plugin/scripts/core/index.test.js` with the extended set (add the new names):

```javascript
// plugin/scripts/core/index.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const core = require('./index');

test('index re-exports the public core functions', () => {
  for (const name of ['parseTaskFile', 'setTaskInContent', 'parseTasksDir',
    'composeCheckpoint', 'parseCheckpoint', 'writeCheckpoint',
    'computeValidity', 'readResumeContext', 'writeFileAtomic',
    'nextSessionNumber', 'appendSessionEntry',
    'slugify', 'prdDir', 'ensurePrdDir', 'listTaskFiles',
    'ensureIgnored', 'centralPrdDir', 'snapshotPrd', 'mirror']) {
    assert.equal(typeof core[name], 'function', `${name} should be exported`);
  }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test plugin/scripts/core/index.test.js`
Expected: FAIL — `slugify should be exported` (or first missing name).

- [ ] **Step 3: Update implementation**

```javascript
// plugin/scripts/core/index.js
'use strict';

module.exports = {
  ...require('./tasks'),
  ...require('./checkpoint'),
  ...require('./session-log'),
  ...require('./resume'),
  ...require('./atomic'),
  ...require('./frontmatter'),
  ...require('./slug'),
  ...require('./workingcopy'),
  ...require('./gitignore'),
  ...require('./mirror'),
};
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test plugin/scripts/core/index.test.js`
Expected: PASS (1 test).

- [ ] **Step 5: Commit**

```bash
git add plugin/scripts/core/index.js plugin/scripts/core/index.test.js
git commit -m "feat(core): export working-copy, gitignore, and mirror helpers"
```

---

## Task 7: `sm.js` subcommands — `slugify`, `ensure-gitignore`, `mirror`

**Files:**
- Modify: `plugin/scripts/sm.js`
- Test: `plugin/scripts/sm.test.js`

Add three subcommands. `mirror`'s central root defaults to `~/.claude/session-manager` but accepts `--central` for tests. Each validates required flags with a descriptive error (matching the Plan 1 convention).

- [ ] **Step 1: Write the failing test (append to sm.test.js)**

```javascript
const os = require('node:os'); // add near the other requires if not already present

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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test plugin/scripts/sm.test.js`
Expected: FAIL — `unknown command: slugify` (the first new test).

- [ ] **Step 3: Update implementation**

Ensure these requires are at the top of `plugin/scripts/sm.js` (add `node:os` and `node:path` if missing):

```javascript
const os = require('node:os');
const path = require('node:path');
```

Add these `case` blocks inside the `switch (cmd)` in `main`, before `default:`:

```javascript
    case 'slugify': {
      const title = positional.join(' ');
      if (!title) throw new Error('slugify requires a title argument');
      process.stdout.write(core.slugify(title));
      return;
    }
    case 'ensure-gitignore': {
      if (!flags['repo-root']) throw new Error('ensure-gitignore requires --repo-root');
      const res = core.ensureIgnored(flags['repo-root'], flags.entry || '.session-manager/');
      process.stdout.write(JSON.stringify(res));
      return;
    }
    case 'mirror': {
      if (!flags['repo-root'] || !flags['prd-slug'] || !flags['repo-slug'] || !flags.branch) {
        throw new Error('mirror requires --repo-root, --prd-slug, --repo-slug, and --branch');
      }
      const centralRoot = flags.central || path.join(os.homedir(), '.claude', 'session-manager');
      const res = core.mirror({
        repoRoot: flags['repo-root'],
        prdSlug: flags['prd-slug'],
        centralRoot,
        repoSlug: flags['repo-slug'],
        branch: flags.branch,
      });
      process.stdout.write(JSON.stringify(res));
      return;
    }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test plugin/scripts/sm.test.js`
Expected: PASS (all sm.js tests, including the 4 new ones).

- [ ] **Step 5: Commit**

```bash
git add plugin/scripts/sm.js plugin/scripts/sm.test.js
git commit -m "feat(cli): slugify, ensure-gitignore, and mirror subcommands"
```

---

## Task 8: Full-suite green

**Files:** none (verification + safety-net commit if needed)

- [ ] **Step 1: Run the full suite**

Run: `cd plugin && npm test`
Expected: PASS — Plan 1's tests plus the new ones (slug, workingcopy, gitignore, mirror-snapshot, mirror, plus the index and sm.js additions). Confirm `# fail 0`.

- [ ] **Step 2: If green, nothing to commit**

All work was committed per task. If `npm test` surfaced a discovery gap (a new `*.test.js` not being picked up), confirm the `package.json` test glob from Plan 1 still matches `scripts/core/*.test.js` and fix only if needed, then:

```bash
git add plugin/package.json
git commit -m "chore(core): ensure new test files are discovered by npm test"
```

---

## Self-Review

**Spec coverage (§5.1 working copy + §5.2 central mirror + §8 `mirror`):**
- `.session-manager/<slug>/` layout → Task 2 (`prdDir`, `ensurePrdDir`). ✓
- `.gitignore` handling → Task 3. ✓
- prd-slug = prdId identifier → Task 1, used as the central dir name throughout. ✓
- Central keyed path `repos/<repoSlug>/prds/<prdId>/` → Task 4 (`centralPrdDir`). ✓
- Versioned PRD snapshots `prd/vN.md` with dedup → Task 4. ✓
- Per-branch task/checkpoint/session-log snapshots `branches/<branch>/` → Task 5. ✓
- `mirror` CLI verb → Task 7. ✓
- `meta.json`, per-branch aggregation, `rebuild`, central session-log MERGE → **deferred to Plan 5** (explicit, noted up top). ✓ (intentional gap)

**Placeholder scan:** No TBD/TODO; every code step has complete code; every run step has the exact command and expected result. ✓

**Type/name consistency:** New names — `slugify`, `prdDir`, `ensurePrdDir`, `listTaskFiles`, `WORKING_DIR`, `ensureIgnored`, `BEGIN`, `END`, `centralPrdDir`, `latestPrdVersion`, `snapshotPrd`, `mirror` — are each defined once and re-exported in Task 6; Task 7's CLI calls `core.slugify`, `core.ensureIgnored`, `core.mirror` by those exact names. `mirror`'s parameter object keys (`repoRoot`, `prdSlug`, `centralRoot`, `repoSlug`, `branch`) are identical between the Task 5 definition and the Task 7 CLI call. Reuses Plan 1's `TASK_FILE_RE` (tasks.js) and `writeFileAtomic` (atomic.js) — both confirmed exported in Plan 1. ✓
