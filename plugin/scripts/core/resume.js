// plugin/scripts/core/resume.js
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { parseCheckpoint, collectDecisions } = require('./checkpoint');
const { parseTasksDir } = require('./tasks');

function computeValidity(checkpointData, opts) {
  const { currentBranch, now, staleDays = 3 } = opts;
  if (checkpointData.branch && currentBranch && checkpointData.branch !== currentBranch) {
    return 'drifted';
  }
  if (checkpointData.checkpointed) {
    const ageMs = now.getTime() - new Date(checkpointData.checkpointed).getTime();
    if (ageMs > staleDays * 24 * 60 * 60 * 1000) return 'stale';
  }
  // A checkpoint with no `checkpointed` timestamp is treated as 'fresh':
  // age is unknown, so we do not flag it as stale.
  return 'fresh';
}

function readResumeContext(dir, opts) {
  const checkpointPath = path.join(dir, 'checkpoint.md');
  if (!fs.existsSync(checkpointPath)) {
    throw new Error(`No checkpoint.md found in ${dir} — run checkpoint-write first`);
  }
  const cp = parseCheckpoint(fs.readFileSync(checkpointPath, 'utf8'));
  const tasks = parseTasksDir(dir);
  const validity = computeValidity(cp.data, opts);
  return {
    progress: { done: tasks.done, total: tasks.total,
      percent: tasks.total ? Math.round((tasks.done / tasks.total) * 100) : 0 },
    checkpoint: cp.sections,
    // Decisions accumulated across all sessions (rotated session-log history +
    // the current checkpoint), not just the latest checkpoint's.
    accumulatedDecisions: collectDecisions(dir),
    prdFiles: cp.prdFiles,
    validity,
    validityDetails: { checkpointBranch: cp.data.branch || null, currentBranch: opts.currentBranch || null },
  };
}

module.exports = { computeValidity, readResumeContext };
