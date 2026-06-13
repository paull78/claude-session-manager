// plugin/scripts/core/workingcopy.js
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { TASK_FILE_RE } = require('./tasks');

const WORKING_DIR = '.session-manager';

function prdDir(repoRoot, prdSlug) {
  return path.join(repoRoot, WORKING_DIR, prdSlug);
}

function ensurePrdDir(repoRoot, prdSlug) {
  const dir = prdDir(repoRoot, prdSlug);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function listTaskFiles(dir) {
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  return names.filter((n) => TASK_FILE_RE.test(n)).sort();
}

// Returns ALL tracked PRDs including completed ones (those with a .status of `completed`).
// Status-aware filtering is handled by the caller after reading meta.json in a later step.
function listPrds(repoRoot) {
  const base = path.join(repoRoot, WORKING_DIR);
  let entries;
  try {
    entries = fs.readdirSync(base, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .filter((name) => fs.existsSync(path.join(base, name, 'prd.md')))
    .sort();
}

module.exports = { prdDir, ensurePrdDir, listTaskFiles, listPrds, WORKING_DIR };
