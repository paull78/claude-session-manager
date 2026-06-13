// plugin/scripts/core/checkpoint.js
'use strict';

const { parseFrontmatter, serializeFrontmatter } = require('./frontmatter');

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
    const inner = list.map((x) => `- ${x}`).join('\n');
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

function parseCheckpoint(content) {
  const { data, body } = parseFrontmatter(content);
  const sections = {};
  for (const [tagName, key] of PROSE) sections[key] = extractTag(body, tagName).trim();
  for (const [tagName, key] of LISTS) sections[key] = parseListSection(extractTag(body, tagName));
  const prdFiles = [];
  for (const line of body.split('\n')) {
    const m = line.match(/^\d+\.\s+(.*\S)\s*$/);
    if (m) prdFiles.push(m[1]);
  }
  return { data, sections, prdFiles };
}

module.exports = { composeCheckpoint, parseCheckpoint, PROSE, LISTS };
