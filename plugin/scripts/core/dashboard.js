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
