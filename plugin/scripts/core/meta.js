// plugin/scripts/core/meta.js
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { writeFileAtomic } = require('./atomic');
const { parseTasksDir, TASK_FILE_RE } = require('./tasks');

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
