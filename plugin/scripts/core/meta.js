// plugin/scripts/core/meta.js
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { writeFileAtomic } = require('./atomic');

const META_SCHEMA_VERSION = 1;

function metaFilePath(centralPrd) {
  return path.join(centralPrd, 'meta.json');
}

function defaultMeta() {
  return {
    schemaVersion: META_SCHEMA_VERSION,
    title: null,
    status: 'active',
    primaryRepo: null,
    prdArtifact: null,
    branchTasks: {},
    sessionIds: [],
    decisionCount: 0,
    createdAt: null,
    updatedAt: null,
    completedAt: null,
  };
}

function readMeta(centralPrd) {
  try {
    const parsed = JSON.parse(fs.readFileSync(metaFilePath(centralPrd), 'utf8'));
    return { ...defaultMeta(), ...parsed };
  } catch {
    return defaultMeta();
  }
}

function writeMeta(centralPrd, meta) {
  fs.mkdirSync(centralPrd, { recursive: true });
  writeFileAtomic(metaFilePath(centralPrd), JSON.stringify(meta, null, 2) + '\n');
  return metaFilePath(centralPrd);
}

function applyBranchUpdate(meta, { branch, tasks, done, total, updatedAt }) {
  return {
    ...meta,
    branchTasks: {
      ...meta.branchTasks,
      [branch]: { tasks, done, total, updatedAt },
    },
  };
}

function applyFields(meta, fields = {}) {
  const next = { ...meta, sessionIds: [...meta.sessionIds] };
  for (const k of ['title', 'status', 'primaryRepo', 'prdArtifact']) {
    if (fields[k] != null) next[k] = fields[k];
  }
  if (fields.createdAt && !next.createdAt) next.createdAt = fields.createdAt;
  if (fields.updatedAt) next.updatedAt = fields.updatedAt;
  if (fields.completedAt) next.completedAt = fields.completedAt;
  if (fields.sessionId && !next.sessionIds.includes(fields.sessionId)) {
    next.sessionIds.push(fields.sessionId);
  }
  if (typeof fields.decisionCount === 'number') next.decisionCount = fields.decisionCount;
  return next;
}

function rollup(meta) {
  const branches = Object.keys(meta.branchTasks).sort();
  let done = 0;
  let total = 0;
  for (const b of branches) {
    const bt = meta.branchTasks[b];
    if (bt.done > done) done = bt.done;
    if (bt.total > total) total = bt.total;
  }
  return { done, total, branches };
}

module.exports = {
  META_SCHEMA_VERSION,
  metaFilePath,
  defaultMeta,
  readMeta,
  writeMeta,
  applyBranchUpdate,
  applyFields,
  rollup,
};
