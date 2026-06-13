// plugin/scripts/core/mirror.js
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { writeFileAtomic } = require('./atomic');
const { prdDir, listTaskFiles } = require('./workingcopy');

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

module.exports = { centralPrdDir, latestPrdVersion, snapshotPrd };
