// plugin/scripts/core/gitignore.js
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { writeFileAtomic } = require('./atomic');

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
  writeFileAtomic(file, base + spacer + block + '\n');
  return { changed: true, file };
}

module.exports = { ensureIgnored, BEGIN, END };
