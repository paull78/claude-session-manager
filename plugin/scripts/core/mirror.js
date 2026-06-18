// plugin/scripts/core/mirror.js
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { writeFileAtomic } = require('./atomic');
const { prdDir, listTaskFiles } = require('./workingcopy');
const { parseTasksDir } = require('./tasks');
const meta = require('./meta');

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

function mirror({ repoRoot, prdSlug, centralRoot, repoSlug, branch, title, status, prdArtifact, sessionId, now }) {
  for (const [key, value] of Object.entries({ prdSlug, repoSlug, branch })) {
    if (/(^|[/\\])\.\.([/\\]|$)/.test(String(value))) {
      throw new Error(`${key} must not contain ".." path segments`);
    }
  }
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

  // 3. Refresh central meta.json for this PRD (per-branch aggregate + enrichment).
  // Note: this read-modify-write is not guarded against a concurrent writer (e.g. a
  // save racing the SessionEnd backstop). Each write is atomic, but a same-branch
  // race could drop one update's sessionIds/updatedAt. `rebuild` is the recovery path.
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

  return {
    prdVersion: prdResult ? prdResult.version : null,
    prdChanged: prdResult ? prdResult.changed : false,
    taskFiles,
    branch,
    centralPrd,
    metaUpdated: true,
  };
}

module.exports = { centralPrdDir, latestPrdVersion, snapshotPrd, mirror };
