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

// Titles come from a PRD's "# Heading"; strip stray newlines so the reminder
// stays a single line of injected context.
function oneLine(title) {
  return String(title).replace(/[\r\n]+/g, ' ').trim();
}

function composeReminder(prds, branch) {
  if (!prds || !prds.length) return '';
  if (prds.length === 1) {
    const p = prds[0];
    return `[session-manager] Tracking PRD "${oneLine(p.title)}" on ${branch}: ${p.done}/${p.total} done. `
      + 'Run /session-manager:save to checkpoint, /session-manager:close to finish.';
  }
  const list = prds.map((p) => `"${oneLine(p.title)}" ${p.done}/${p.total}`).join(', ');
  return `[session-manager] ${prds.length} tracked PRDs on ${branch}: ${list}. `
    + 'Run /session-manager:save to checkpoint.';
}

function archiveSession({ centralRoot, repoSlug, prdId, branch, sessionId, transcriptPath, now }) {
  for (const [key, value] of Object.entries({ repoSlug, prdId, sessionId })) {
    const v = String(value);
    if (!v || v.includes('/') || v.includes('\\') || v === '..' || v === '.') {
      throw new Error(`${key} must be a non-empty path-safe segment`);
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

module.exports = { repoSlugFromRemote, findActivePrds, composeReminder, archiveSession };
