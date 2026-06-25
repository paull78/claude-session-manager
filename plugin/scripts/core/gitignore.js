// plugin/scripts/core/gitignore.js
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { writeFileAtomic } = require('./atomic');

const BEGIN = '# >>> session-manager >>>';
const END = '# <<< session-manager <<<';

// Normalize a .gitignore line for comparison: drop surrounding whitespace and a
// leading/trailing slash so `.session-manager`, `.session-manager/`, and
// `/.session-manager/` all compare equal.
function normalizeIgnore(line) {
  return line.trim().replace(/^\//, '').replace(/\/$/, '');
}

function ensureIgnored(repoRoot, entry = '.session-manager/') {
  const file = path.join(repoRoot, '.gitignore');
  let content = '';
  try {
    content = fs.readFileSync(file, 'utf8');
  } catch {
    content = '';
  }
  // Already ignored (in our block or manually, in any equivalent form)? Nothing to do.
  const target = normalizeIgnore(entry);
  if (content.split('\n').some((l) => normalizeIgnore(l) === target)) {
    return { changed: false, file };
  }
  const block = [BEGIN, entry, END].join('\n');
  const base = content === '' ? '' : content.endsWith('\n') ? content : content + '\n';
  const spacer = base === '' ? '' : '\n';
  writeFileAtomic(file, base + spacer + block + '\n');
  return { changed: true, file };
}

module.exports = { ensureIgnored, BEGIN, END };
