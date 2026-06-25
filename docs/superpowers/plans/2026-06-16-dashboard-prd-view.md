# Dashboard PRD View Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a PRD view to the dashboard that lists every tracked PRD and, on expand, shows each branch's task checklist with completed steps visibly marked, the PRD document, and the captured decisions.

**Architecture:** A tested core data layer (`core/dashboard.js`) reads the central store and returns plain summaries + detail objects. The zero-dep web server exposes them as `/api/prds` and `/api/prds/:repoSlug/:prdId`. The front-end repurposes the existing Projects tab into a PRDs view that reuses the dashboard's existing table/badge/expand-row styling. The headline checklist is rendered from the per-branch `meta.branchTasks` we already maintain.

**Tech Stack:** Pure Node.js (built-ins only), `node:test`, vanilla HTML/CSS/JS (no framework). Zero external dependencies.

---

## Context for the implementer

This plugin tracks PRDs across parallel copies of the same repo. The central store lives at `~/.claude/session-manager/repos/{repoSlug}/prds/{prdId}/` and per PRD contains:
- `meta.json` — `{ schemaVersion, title, status:'active'|'completed', primaryRepo, prdArtifact, branchTasks:{ "<branch>": { tasks:[{text,done}], done, total, updatedAt } }, sessionIds:[], decisionCount, createdAt, updatedAt, completedAt }`.
- `prd/v{n}.md` — versioned PRD document snapshots (first heading is the title).
- `branches/{branch}/checkpoint.md` — a checkpoint with a `<decisions>` block.
- `branches/{branch}/task-NN-*.md`, `session-log.md`, etc.

**Existing tested core (reuse, do not modify):**
- `core/meta.js` → `readMeta(centralPrd)` (returns defaults if absent/corrupt), `rollup(meta)` → `{ done, total, branches }` (max done/total across branches).
- `core/checkpoint.js` → `parseCheckpoint(content)` → `{ data, sections:{ context, currentState, nextAction, keyFiles, decisions:[], blockers:[], notes:[] }, prdFiles }`.
- `core/index.js` is the barrel.

**The web dashboard** (`plugin/web/`):
- `server.js` (zero-dep Node http). Pattern: helper `sendJSON(res, code, data)`, per-route handler functions, a `handleRequest` router matching `method`+`pathname` (exact strings and regexes). `DATA_DIR = path.join(os.homedir(), '.claude', 'session-manager')` at the top. `repoDisplayName(slug)` resolves a friendly repo name. It does NOT currently require the core modules.
- `index.html` (vanilla). Tabs are `<button class="nav-tab" data-tab="X">` + `<section id="tab-X" class="tab-content">`. `switchTab(name)` toggles `active` and lazy-loads per-tab data guarded by `xLoaded` flags. Helpers: `esc(str)` (HTML-escape), `apiFetch(url)` (fetch→json, throws on !ok), `formatDate(iso)`, `timeAgo(iso)`, `truncate(str,len)`. Existing reusable CSS classes: `filter-bar`, `table-wrap`, `table`, `th.sortable`, `badge repo`, `badge branch`, `status-badge active|completed`, `tr.expandable`, `tr.expand-row`, `detail-label`, `detail-text`, `empty-msg`, `error-msg`, `section-title`.

**Run tests from `plugin/`:** `node --test scripts/core/*.test.js scripts/sm.test.js`. For git, return to repo root `/Users/paolo/code/personal/claude-session-manager`. The shell prints a harmless "zoxide" warning on cd; ignore it.

**Branch:** continue on `prd-task-tracking-pivot`. Do NOT branch or touch main.

---

## File Structure

- **Create:** `plugin/scripts/core/dashboard.js` — `listAllPrds(centralRoot)`, `readPrdDetail(centralRoot, repoSlug, prdId)`.
- **Create:** `plugin/scripts/core/dashboard.test.js` — fixture tests.
- **Modify:** `plugin/scripts/core/index.js` — re-export `dashboard.js`.
- **Modify:** `plugin/web/server.js` — `SM_CENTRAL` override for `DATA_DIR`, require core, `/api/prds` + `/api/prds/:repoSlug/:prdId` routes.
- **Modify:** `plugin/web/index.html` — repurpose the Projects tab into a PRDs view (nav label, section id, switchTab wiring, `loadPrds`/`renderPrds`, detail rendering, CSS).

---

## Task 1: core/dashboard.js — PRD list + detail data layer

**Files:**
- Create: `plugin/scripts/core/dashboard.js`
- Test: `plugin/scripts/core/dashboard.test.js`

- [ ] **Step 1: Write the failing test**

Create `plugin/scripts/core/dashboard.test.js`:

```js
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
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd /Users/paolo/code/personal/claude-session-manager/plugin && node --test scripts/core/dashboard.test.js`
Expected: FAIL — `Cannot find module './dashboard'`.

- [ ] **Step 3: Write the implementation**

Create `plugin/scripts/core/dashboard.js`:

```js
// plugin/scripts/core/dashboard.js
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { readMeta, rollup } = require('./meta');
const { parseCheckpoint } = require('./checkpoint');

function reposRoot(centralRoot) {
  return path.join(centralRoot, 'repos');
}

function listDirs(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
  } catch {
    return [];
  }
}

function trackedPrdIds(centralRoot, repoSlug) {
  const base = path.join(reposRoot(centralRoot), repoSlug, 'prds');
  return listDirs(base).filter((id) => fs.existsSync(path.join(base, id, 'meta.json')));
}

function centralPrdDir(centralRoot, repoSlug, prdId) {
  return path.join(reposRoot(centralRoot), repoSlug, 'prds', prdId);
}

// Summary of every tracked PRD across all repos, newest (updatedAt) first.
function listAllPrds(centralRoot) {
  const out = [];
  for (const repoSlug of listDirs(reposRoot(centralRoot))) {
    for (const prdId of trackedPrdIds(centralRoot, repoSlug)) {
      const meta = readMeta(centralPrdDir(centralRoot, repoSlug, prdId));
      const r = rollup(meta);
      out.push({
        repoSlug,
        prdId,
        title: meta.title || prdId,
        status: meta.status,
        done: r.done,
        total: r.total,
        branches: r.branches,
        sessionCount: meta.sessionIds.length,
        decisionCount: meta.decisionCount || 0,
        createdAt: meta.createdAt,
        updatedAt: meta.updatedAt,
        completedAt: meta.completedAt,
      });
    }
  }
  out.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  return out;
}

function latestPrdMarkdown(centralPrd) {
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
  if (!file) return null;
  try {
    return fs.readFileSync(path.join(snapDir, file), 'utf8');
  } catch {
    return null;
  }
}

// Decisions captured across all branch checkpoints, deduped, first-seen order.
function aggregateDecisions(centralPrd, branches) {
  const seen = new Set();
  const decisions = [];
  for (const branch of branches) {
    let content;
    try {
      content = fs.readFileSync(path.join(centralPrd, 'branches', branch, 'checkpoint.md'), 'utf8');
    } catch {
      continue;
    }
    let parsed;
    try {
      parsed = parseCheckpoint(content);
    } catch {
      continue;
    }
    for (const d of parsed.sections.decisions || []) {
      if (!seen.has(d)) {
        seen.add(d);
        decisions.push(d);
      }
    }
  }
  return decisions;
}

// Full detail for one PRD: per-branch checklists, PRD markdown, decisions. null if untracked.
function readPrdDetail(centralRoot, repoSlug, prdId) {
  const centralPrd = centralPrdDir(centralRoot, repoSlug, prdId);
  if (!fs.existsSync(path.join(centralPrd, 'meta.json'))) return null;
  const meta = readMeta(centralPrd);
  const branchNames = Object.keys(meta.branchTasks).sort();
  const branches = branchNames.map((branch) => {
    const bt = meta.branchTasks[branch];
    return {
      branch,
      tasks: bt.tasks || [],
      done: bt.done || 0,
      total: bt.total || 0,
      updatedAt: bt.updatedAt || null,
    };
  });
  return {
    repoSlug,
    prdId,
    title: meta.title || prdId,
    status: meta.status,
    rollup: rollup(meta),
    prdMarkdown: latestPrdMarkdown(centralPrd),
    branches,
    decisions: aggregateDecisions(centralPrd, branchNames),
    sessionCount: meta.sessionIds.length,
    createdAt: meta.createdAt,
    updatedAt: meta.updatedAt,
    completedAt: meta.completedAt,
  };
}

module.exports = { listAllPrds, readPrdDetail };
```

- [ ] **Step 4: Run to verify it passes**

Run: `cd /Users/paolo/code/personal/claude-session-manager/plugin && node --test scripts/core/dashboard.test.js`
Then full suite: `node --test scripts/core/*.test.js scripts/sm.test.js`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
cd /Users/paolo/code/personal/claude-session-manager
git add plugin/scripts/core/dashboard.js plugin/scripts/core/dashboard.test.js
git commit -m "feat(core): dashboard data layer — listAllPrds + readPrdDetail"
```

---

## Task 2: Server — /api/prds list + detail routes

**Files:**
- Modify: `plugin/scripts/core/index.js`
- Modify: `plugin/web/server.js`

- [ ] **Step 1: Export dashboard from the barrel**

In `plugin/scripts/core/index.js`, add inside `module.exports` (after the `./central` line):

```js
  ...require('./dashboard'),
```

- [ ] **Step 2: Wire the routes into server.js**

In `plugin/web/server.js`:

(a) Require the core barrel. After the existing top-of-file requires (the block with `http`/`fs`/`path`/`os`/`child_process`), add:

```js
const core = require('../scripts/core');
```

(b) Allow a test/override central dir. Change the `DATA_DIR` line:

```js
const DATA_DIR = path.join(os.homedir(), '.claude', 'session-manager');
```

to:

```js
const DATA_DIR = process.env.SM_CENTRAL || path.join(os.homedir(), '.claude', 'session-manager');
```

(c) Add two handler functions (place them near `handleProjects`):

```js
function handlePrds(_req, res) {
  try {
    const prds = core.listAllPrds(DATA_DIR).map((p) => ({
      ...p,
      repoDisplay: repoDisplayName(p.repoSlug),
    }));
    sendJSON(res, 200, prds);
  } catch (err) {
    sendJSON(res, 500, { error: err.message });
  }
}

function handlePrdDetail(_req, res, repoSlug, prdId) {
  try {
    const detail = core.readPrdDetail(DATA_DIR, repoSlug, prdId);
    if (!detail) {
      sendJSON(res, 404, { error: 'PRD not found' });
      return;
    }
    detail.repoDisplay = repoDisplayName(repoSlug);
    sendJSON(res, 200, detail);
  } catch (err) {
    sendJSON(res, 500, { error: err.message });
  }
}
```

(d) Register the routes in `handleRequest`. Add the exact-match list route alongside the other `GET /api/...` routes (e.g. after the `/api/projects` route):

```js
    if (method === 'GET' && pathname === '/api/prds') {
      return handlePrds(req, res);
    }
```

Then add the detail route with the other regex routes (e.g. near the takeaway/git-info matchers). IMPORTANT: register this AFTER the exact `/api/prds` check so the list route is not shadowed:

```js
    // GET /api/prds/:repoSlug/:prdId
    const prdDetailMatch = pathname.match(/^\/api\/prds\/([^/]+)\/([^/]+)$/);
    if (method === 'GET' && prdDetailMatch) {
      return handlePrdDetail(req, res, decodeURIComponent(prdDetailMatch[1]), decodeURIComponent(prdDetailMatch[2]));
    }
```

- [ ] **Step 3: Smoke-test the endpoints against a temp store**

Run from `plugin/`:

```bash
cd /Users/paolo/code/personal/claude-session-manager/plugin
SMC="$(mktemp -d)"
REPO="$(mktemp -d)"
mkdir -p "$REPO/.session-manager/auth"
printf '# Auth System\n\n## Problem Statement\n\nx\n' > "$REPO/.session-manager/auth/prd.md"
printf '## Acceptance Criteria\n- [x] login works\n\n## Steps\n- [ ] add tests\n' > "$REPO/.session-manager/auth/task-01-a.md"
node scripts/sm.js mirror --repo-root "$REPO" --prd-slug auth --repo-slug repo-a --branch main --central "$SMC" --title 'Auth System' --status active --now T1 >/dev/null

# List + detail via the core layer the server calls:
node -e "const c=require('./scripts/core'); const l=c.listAllPrds('$SMC'); console.log('LIST', JSON.stringify(l)); console.log('DETAIL', JSON.stringify(c.readPrdDetail('$SMC','repo-a','auth')));"

# And through the running server:
SM_CENTRAL="$SMC" node web/server.js 8997 >/tmp/sm-dash-smoke.log 2>&1 &
SRV=$!
sleep 1
echo "API /api/prds:"; curl -s http://localhost:8997/api/prds
echo; echo "API detail:"; curl -s http://localhost:8997/api/prds/repo-a/auth
echo
kill "$SRV" 2>/dev/null
rm -rf "$SMC" "$REPO"
```

Expected: the `LIST` line shows one PRD `auth` with `done:1,total:2`; `DETAIL` shows `branches[0].tasks` with the two items (one `done:true`); the curl calls return the same JSON. (Confirm `web/server.js` accepts a port argument; if it reads the port differently, start it the way its `startServer`/CLI entry expects — check the bottom of `server.js`.)

- [ ] **Step 4: Run the full test suite**

Run: `cd /Users/paolo/code/personal/claude-session-manager/plugin && node --test scripts/core/*.test.js scripts/sm.test.js`
Expected: all pass (no core regressions).

- [ ] **Step 5: Commit**

```bash
cd /Users/paolo/code/personal/claude-session-manager
git add plugin/scripts/core/index.js plugin/web/server.js
git commit -m "feat(dashboard): /api/prds list + detail endpoints"
```

---

## Task 3: Front-end — repurpose the Projects tab into the PRD view

The PRD list reuses the existing table/badge/expand-row styling. Expanding a row lazy-loads the detail and renders, per branch, the checklist with completed steps marked, plus the captured decisions and the PRD document.

**Files:**
- Modify: `plugin/web/index.html`

- [ ] **Step 1: Rename the nav tab and section**

In the `<nav>` block, replace the Projects button:

```html
    <button class="nav-tab" data-tab="projects" aria-label="Projects tab" aria-selected="false" role="tab">Projects</button>
```

with:

```html
    <button class="nav-tab" data-tab="prds" aria-label="PRDs tab" aria-selected="false" role="tab">PRDs</button>
```

In `<main>`, replace the Projects section:

```html
  <!-- Projects -->
  <section id="tab-projects" class="tab-content" role="tabpanel" aria-label="Projects">
    <div class="loading">Loading...</div>
  </section>
```

with:

```html
  <!-- PRDs -->
  <section id="tab-prds" class="tab-content" role="tabpanel" aria-label="PRDs">
    <div class="loading">Loading...</div>
  </section>
```

- [ ] **Step 2: Wire the tab into switchTab**

In `switchTab(name)`, replace the projects load line:

```js
    if (name === 'projects' && !projectsLoaded) loadProjects();
```

with:

```js
    if (name === 'prds' && !prdsLoaded) loadPrds();
```

(Leave the old `loadProjects`/`renderProjects` functions in place; they are now unreferenced and will be removed in the namespace-cleanup slice.)

- [ ] **Step 3: Add PRD view state + loaders**

Find where the other tab state flags are declared (e.g. `let projectsLoaded = false;`). Add nearby:

```js
  // --- PRDs ---
  let prdsLoaded = false;
  let prdsData = null;
  let prdsFilterStatus = 'all';
  const prdDetailCache = {};
```

Then add these functions (place them right after `renderProjects`, before `// --- Sessions ---`):

```js
  async function loadPrds() {
    const el = document.getElementById('tab-prds');
    try {
      prdsData = await apiFetch('/api/prds');
      prdsLoaded = true;
      renderPrds(el);
    } catch (e) {
      el.innerHTML = '<div class="error-msg">Failed to load PRDs: ' + esc(e.message) + '</div>';
    }
  }

  function prdProgressBar(done, total) {
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    return '<div class="prd-progress" title="' + done + '/' + total + ' done">'
      + '<div class="prd-progress-fill" style="width:' + pct + '%"></div>'
      + '<span class="prd-progress-label">' + done + '/' + total + '</span></div>';
  }

  function renderPrds(el) {
    const data = prdsData || [];
    let html = '<div class="filter-bar">';
    html += '<select id="prd-status-filter" aria-label="Filter PRDs by status">'
      + '<option value="all">All Statuses</option>'
      + '<option value="active"' + (prdsFilterStatus === 'active' ? ' selected' : '') + '>Active</option>'
      + '<option value="completed"' + (prdsFilterStatus === 'completed' ? ' selected' : '') + '>Completed</option>'
      + '</select></div>';

    const filtered = prdsFilterStatus === 'all' ? data : data.filter((p) => p.status === prdsFilterStatus);

    html += '<div class="table-wrap"><table><thead><tr>'
      + '<th>PRD</th><th>Repo</th><th>Status</th><th>Progress</th><th>Branches</th><th>Updated</th>'
      + '</tr></thead><tbody>';

    if (filtered.length === 0) {
      html += '<tr><td colspan="6" style="text-align:center;color:var(--muted);padding:24px;">No tracked PRDs yet. Run <code>/session-manager:track</code> to start one.</td></tr>';
    }

    filtered.forEach((p, i) => {
      const statusCls = (p.status || 'active').toLowerCase();
      const branchBadges = (p.branches || []).map((b) => '<span class="badge branch">' + esc(b) + '</span> ').join('') || '—';
      html += '<tr class="expandable" data-prd-idx="' + i + '" data-repo="' + esc(p.repoSlug) + '" data-prd="' + esc(p.prdId) + '">'
        + '<td>' + esc(p.title) + '</td>'
        + '<td><span class="badge repo">' + esc(p.repoDisplay || p.repoSlug) + '</span></td>'
        + '<td><span class="status-badge ' + statusCls + '">' + esc(p.status || 'active') + '</span></td>'
        + '<td>' + prdProgressBar(p.done, p.total) + '</td>'
        + '<td>' + branchBadges + '</td>'
        + '<td>' + (p.updatedAt ? timeAgo(p.updatedAt) : '—') + '</td>'
        + '</tr>'
        + '<tr class="expand-row" id="prd-expand-' + i + '" style="display:none"><td colspan="6">'
        + '<div class="prd-detail" id="prd-detail-' + i + '"><div class="loading">Loading…</div></div>'
        + '</td></tr>';
    });
    html += '</tbody></table></div>';
    el.innerHTML = html;

    document.getElementById('prd-status-filter').addEventListener('change', function () {
      prdsFilterStatus = this.value;
      renderPrds(el);
    });

    el.querySelectorAll('tr.expandable').forEach((row) => {
      row.addEventListener('click', function () {
        const idx = this.dataset.prdIdx;
        const expandRow = document.getElementById('prd-expand-' + idx);
        const visible = expandRow.style.display !== 'none';
        expandRow.style.display = visible ? 'none' : 'table-row';
        this.classList.toggle('expanded', !visible);
        if (!visible) loadPrdDetail(this.dataset.repo, this.dataset.prd, idx);
      });
    });
  }

  async function loadPrdDetail(repoSlug, prdId, idx) {
    const target = document.getElementById('prd-detail-' + idx);
    if (!target) return;
    const key = repoSlug + '/' + prdId;
    try {
      if (!prdDetailCache[key]) {
        prdDetailCache[key] = await apiFetch('/api/prds/' + encodeURIComponent(repoSlug) + '/' + encodeURIComponent(prdId));
      }
      target.innerHTML = renderPrdDetail(prdDetailCache[key]);
    } catch (e) {
      target.innerHTML = '<div class="error-msg">Failed to load PRD detail: ' + esc(e.message) + '</div>';
    }
  }

  function renderPrdDetail(d) {
    let html = '';

    // Per-branch checklists with completed steps marked.
    html += '<div class="detail-label">Progress by branch</div>';
    if (!d.branches || d.branches.length === 0) {
      html += '<div class="detail-text">No task checklists recorded yet.</div>';
    } else {
      d.branches.forEach((b) => {
        html += '<div class="branch-block">';
        html += '<div class="branch-head"><span class="badge branch">' + esc(b.branch) + '</span> '
          + '<span class="branch-count">' + b.done + '/' + b.total + '</span></div>';
        if (b.tasks && b.tasks.length) {
          html += '<ul class="checklist">';
          b.tasks.forEach((t) => {
            html += '<li class="task' + (t.done ? ' done' : '') + '">'
              + '<span class="task-box">' + (t.done ? '✓' : '□') + '</span> '
              + esc(t.text) + '</li>';
          });
          html += '</ul>';
        } else {
          html += '<div class="detail-text">No parseable tasks.</div>';
        }
        html += '</div>';
      });
    }

    // Captured decisions.
    if (d.decisions && d.decisions.length) {
      html += '<div class="detail-label">Decisions</div><ul class="decision-list">';
      d.decisions.forEach((dec) => { html += '<li>' + esc(dec) + '</li>'; });
      html += '</ul>';
    }

    // PRD document.
    if (d.prdMarkdown) {
      html += '<div class="detail-label">PRD document</div>';
      html += '<pre class="prd-doc">' + esc(d.prdMarkdown) + '</pre>';
    }

    return html;
  }
```

- [ ] **Step 4: Add the PRD view CSS**

Find the `<style>` block in `index.html` and add these rules at the end of it (before `</style>`):

```css
  .prd-progress { position: relative; height: 18px; background: var(--border, #e5e7eb); border-radius: 9px; overflow: hidden; min-width: 90px; }
  .prd-progress-fill { position: absolute; left: 0; top: 0; bottom: 0; background: var(--green, #16a34a); }
  .prd-progress-label { position: absolute; left: 0; right: 0; text-align: center; font-size: 11px; line-height: 18px; color: var(--text, #111); }
  .branch-block { margin: 10px 0; }
  .branch-head { margin-bottom: 4px; }
  .branch-count { color: var(--muted, #6b7280); font-size: 12px; }
  .checklist { list-style: none; margin: 4px 0 0; padding: 0; }
  .checklist .task { padding: 2px 0; color: var(--text, #111); }
  .checklist .task .task-box { display: inline-block; width: 1.2em; color: var(--muted, #6b7280); }
  .checklist .task.done { color: var(--muted, #6b7280); text-decoration: line-through; }
  .checklist .task.done .task-box { color: var(--green, #16a34a); }
  .decision-list { margin: 4px 0 0; padding-left: 18px; }
  .decision-list li { padding: 2px 0; }
  .prd-doc { background: var(--code-bg, #f6f8fa); border: 1px solid var(--border, #e5e7eb); border-radius: 6px; padding: 12px; overflow: auto; max-height: 360px; white-space: pre-wrap; font-size: 12px; line-height: 1.5; }
```

(These CSS variables match the dashboard's existing palette; the fallbacks keep them sane if a variable is named differently. If the dashboard defines an accent/green variable under a different name, reuse that name instead of `--green`.)

- [ ] **Step 5: Manual verification (browser)**

Run from `plugin/` against a seeded temp store:

```bash
cd /Users/paolo/code/personal/claude-session-manager/plugin
SMC="$(mktemp -d)"
REPO="$(mktemp -d)"
mkdir -p "$REPO/.session-manager/auth"
printf '# Auth System\n\n## Problem Statement\n\nNeed login.\n' > "$REPO/.session-manager/auth/prd.md"
printf '## Acceptance Criteria\n- [x] login works\n\n## Steps\n- [x] add handler\n- [ ] add tests\n' > "$REPO/.session-manager/auth/task-01-a.md"
node scripts/sm.js mirror --repo-root "$REPO" --prd-slug auth --repo-slug repo-a --branch main --central "$SMC" --title 'Auth System' --status active --now T1 >/dev/null
echo "Open http://localhost:8998 and check: PRDs tab lists 'Auth System', progress 2/3, expand shows the checklist with 'login works' and 'add handler' checked (struck) and 'add tests' unchecked."
SM_CENTRAL="$SMC" node web/server.js 8998
# Ctrl-C when done, then: rm -rf "$SMC" "$REPO"
```

Verify visually: the PRDs tab loads, the row shows a 2/3 progress bar, expanding renders the branch checklist with completed steps struck through and a ✓, plus the PRD document. (If you cannot run a browser here, at minimum confirm `curl -s http://localhost:8998/api/prds` and the detail endpoint return correct JSON, then rely on the Task 2 smoke test.) Clean up the temp dirs afterward.

- [ ] **Step 6: Run the full test suite (nothing regressed)**

Run: `cd /Users/paolo/code/personal/claude-session-manager/plugin && node --test scripts/core/*.test.js scripts/sm.test.js`
Expected: all pass.

- [ ] **Step 7: Commit**

```bash
cd /Users/paolo/code/personal/claude-session-manager
git add plugin/web/index.html
git commit -m "feat(dashboard): PRD view — per-branch checklists with completed steps marked"
```

---

## Final verification

After all tasks:

- [ ] Full suite green: `cd /Users/paolo/code/personal/claude-session-manager/plugin && node --test scripts/core/*.test.js scripts/sm.test.js`.
- [ ] `/api/prds` and `/api/prds/:repoSlug/:prdId` return correct JSON against a seeded `SM_CENTRAL` store.
- [ ] The PRDs tab renders the list and, on expand, the per-branch checklist with completed steps visibly marked.
- [ ] Dispatch the final code reviewer for the whole Plan 8 diff (focus: route ordering/shadowing, the core data layer's tolerance to malformed stores, front-end escaping of user-controlled titles/tasks/decisions, no regression to existing tabs), then report to the user.
