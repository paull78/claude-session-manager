#!/usr/bin/env node
/**
 * SessionEnd backstop hook for session-manager.
 * Async, runs once on session close. Lossless preservation: for every active PRD
 * tracked on this repo+branch, archive the raw transcript and record the session,
 * even if the user never ran /save. Never crashes, never blocks.
 */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const core = require('./core');

function readStdin() {
  try {
    // No piped payload (e.g. run manually from a terminal) → don't block on fd 0.
    if (process.stdin.isTTY) return '';
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

function git(root, args) {
  try {
    return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

function main() {
  let input = {};
  try {
    input = JSON.parse(readStdin());
  } catch {
    input = {};
  }
  const cwd = input.cwd || process.cwd();
  const sessionId = input.session_id || '';
  const transcriptPath = input.transcript_path || '';
  if (!sessionId) return;

  const root = git(cwd, ['rev-parse', '--show-toplevel']) || cwd;
  if (!git(root, ['rev-parse', '--git-dir'])) return; // not a git repo
  const branch = git(root, ['rev-parse', '--abbrev-ref', 'HEAD']) || 'unknown';
  const repoSlug = core.repoSlugFromRemote(git(root, ['remote', 'get-url', 'origin']), root);

  const central = process.env.SM_CENTRAL || path.join(os.homedir(), '.claude', 'session-manager');
  for (const p of core.findActivePrds(central, repoSlug, branch)) {
    try {
      // If this copy still has the PRD's working dir, mirror it first so any boxes
      // ticked this session survive in the durable store even without an explicit /save.
      const workDir = core.prdDir(root, p.prdId);
      if (fs.existsSync(workDir)) {
        core.mirror({ repoRoot: root, prdSlug: p.prdId, centralRoot: central, repoSlug, branch, sessionId });
      }
      core.archiveSession({
        centralRoot: central,
        repoSlug,
        prdId: p.prdId,
        branch,
        sessionId,
        transcriptPath,
      });
    } catch {
      // never crash the session over one PRD
    }
  }
}

try {
  main();
} catch {
  // Never crash, never block.
}
