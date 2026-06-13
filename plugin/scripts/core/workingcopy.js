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

module.exports = { prdDir, ensurePrdDir, listTaskFiles, WORKING_DIR };
