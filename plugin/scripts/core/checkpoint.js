// plugin/scripts/core/checkpoint.js
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { parseFrontmatter, serializeFrontmatter } = require('./frontmatter');
const { writeFileAtomic } = require('./atomic');
const { appendSessionEntry } = require('./session-log');

const PROSE = [
  ['context', 'context'],
  ['current_state', 'currentState'],
  ['next_action', 'nextAction'],
  ['key_files', 'keyFiles'],
];
const LISTS = [
  ['decisions', 'decisions'],
  ['blockers', 'blockers'],
  ['notes', 'notes'],
];

function tag(name, inner) {
  return `<${name}>\n${inner}\n</${name}>`;
}

function composeCheckpoint(input) {
  const data = {
    branch: input.branch,
    last_commit: input.lastCommit,
    uncommitted_changes: input.uncommittedChanges,
    checkpointed: input.checkpointed || new Date().toISOString(),
  };
  const parts = [serializeFrontmatter(data), ''];

  const prdFiles = input.prdFiles || [];
  if (prdFiles.length) {
    parts.push('Read the following PRD files in order:', '');
    prdFiles.forEach((f, i) => parts.push(`${i + 1}. ${f}`));
    parts.push('');
  }

  for (const [tagName, key] of PROSE) {
    parts.push(tag(tagName, input[key] || ''), '');
  }
  for (const [tagName, key] of LISTS) {
    const list = input[key] || [];
    // API expects plain strings; strip any accidental leading "- " so we don't double-bullet.
    const inner = list.map((x) => `- ${String(x).replace(/^- /, '')}`).join('\n');
    parts.push(tag(tagName, inner), '');
  }
  return parts.join('\n');
}

function extractTag(content, name) {
  const m = content.match(new RegExp(`<${name}>\\n([\\s\\S]*?)\\n</${name}>`));
  return m ? m[1] : '';
}

function parseListSection(raw) {
  return raw
    .split('\n')
    .map((l) => l.replace(/^- /, '').trim())
    .filter(Boolean);
}

// Bound extraction to the region between the PRD intro line and the first XML tag,
// so ordered lists in <key_files> prose are not wrongly treated as PRD file entries.
function parsePrdFiles(body) {
  const intro = 'Read the following PRD files in order:\n';
  const start = body.indexOf(intro);
  if (start === -1) return [];
  const end = body.indexOf('\n<', start);
  const region = end === -1 ? body.slice(start) : body.slice(start, end);
  const files = [];
  for (const line of region.split('\n')) {
    const m = line.match(/^\d+\.\s+(.*\S)\s*$/);
    if (m) files.push(m[1]);
  }
  return files;
}

function parseCheckpoint(content) {
  const { data, body } = parseFrontmatter(content);
  const sections = {};
  for (const [tagName, key] of PROSE) sections[key] = extractTag(body, tagName).trim();
  for (const [tagName, key] of LISTS) sections[key] = parseListSection(extractTag(body, tagName));
  const prdFiles = parsePrdFiles(body);
  return { data, sections, prdFiles };
}

// Pull every decision bullet out of all <decisions> blocks in a piece of text
// (a checkpoint has one block; a session-log has one per rotated session).
function extractAllDecisions(text) {
  const out = [];
  for (const m of text.matchAll(/<decisions>\r?\n([\s\S]*?)\r?\n<\/decisions>/g)) {
    for (const line of m[1].split('\n')) {
      const t = line.replace(/^-\s+/, '').trim();
      if (t) out.push(t);
    }
  }
  return out;
}

// Accumulated decisions for a PRD working/branch dir: the rotated history in
// session-log.md (oldest first) followed by the current checkpoint.md, deduped
// first-seen. This is the "accumulated decisions" the resume bundle + dashboard need.
function collectDecisions(dir) {
  const seen = new Set();
  const out = [];
  for (const fname of ['session-log.md', 'checkpoint.md']) {
    let text;
    try {
      text = fs.readFileSync(path.join(dir, fname), 'utf8');
    } catch {
      continue;
    }
    for (const d of extractAllDecisions(text)) {
      if (!seen.has(d)) {
        seen.add(d);
        out.push(d);
      }
    }
  }
  return out;
}

function writeCheckpoint(dir, input) {
  const checkpointPath = path.join(dir, 'checkpoint.md');
  if (fs.existsSync(checkpointPath)) {
    const prior = parseCheckpoint(fs.readFileSync(checkpointPath, 'utf8'));
    const logPath = path.join(dir, 'session-log.md');
    const existingLog = fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : '';
    const entry = {
      date: prior.data.checkpointed || new Date().toISOString(),
      context: prior.sections.context,
      decisions: prior.sections.decisions,
      blockers: prior.sections.blockers,
      notes: prior.sections.notes,
    };
    writeFileAtomic(logPath, appendSessionEntry(existingLog, entry));
  }
  writeFileAtomic(checkpointPath, composeCheckpoint(input));
  return { success: true, file: checkpointPath };
}

module.exports = {
  composeCheckpoint,
  parseCheckpoint,
  writeCheckpoint,
  extractAllDecisions,
  collectDecisions,
  PROSE,
  LISTS,
};
