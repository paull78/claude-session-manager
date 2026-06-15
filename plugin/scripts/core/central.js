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
