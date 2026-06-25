#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const core = require('./core');

function defaultCentral() {
  return path.join(os.homedir(), '.claude', 'session-manager');
}

function parseBoolFlag(name, v) {
  const s = String(v).toLowerCase();
  if (['true', '1', 'yes', 'y'].includes(s)) return true;
  if (['false', '0', 'no', 'n'].includes(s)) return false;
  throw new Error(`${name} must be true or false, got: ${v}`);
}

function gitRemoteUrl(repoRoot) {
  try {
    return execFileSync('git', ['-C', repoRoot, 'remote', 'get-url', 'origin'], { encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

function parseFlags(args) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) {
      flags[args[i].slice(2)] = args[i + 1];
      i++;
    } else {
      positional.push(args[i]);
    }
  }
  return { flags, positional };
}

function main(argv) {
  const [cmd, ...rest] = argv;
  const { flags, positional } = parseFlags(rest);

  switch (cmd) {
    case 'parse-tasks': {
      const dir = positional[0];
      if (!dir) throw new Error('parse-tasks requires <dir>');
      process.stdout.write(JSON.stringify(core.parseTasksDir(dir)));
      return;
    }
    case 'set-task': {
      if (!flags.file || flags.index === undefined || flags.done === undefined) {
        throw new Error('set-task requires --file, --index, and --done');
      }
      const content = fs.readFileSync(flags.file, 'utf8');
      const updated = core.setTaskInContent(content, Number(flags.index), parseBoolFlag('--done', flags.done));
      core.writeFileAtomic(flags.file, updated);
      process.stdout.write(JSON.stringify({ success: true, file: flags.file }));
      return;
    }
    case 'checkpoint-write': {
      if (!flags.dir || !flags['input-file']) {
        throw new Error('checkpoint-write requires --dir and --input-file');
      }
      const input = JSON.parse(fs.readFileSync(flags['input-file'], 'utf8'));
      const res = core.writeCheckpoint(flags.dir, input);
      process.stdout.write(JSON.stringify(res));
      return;
    }
    case 'resume-context': {
      if (!flags.dir) {
        throw new Error('resume-context requires --dir');
      }
      const now = flags.now ? new Date(flags.now) : new Date();
      const bundle = core.readResumeContext(flags.dir, { currentBranch: flags.branch, now });
      process.stdout.write(JSON.stringify(bundle));
      return;
    }
    case 'slugify': {
      const title = positional.join(' ');
      if (!title) throw new Error('slugify requires a title argument');
      process.stdout.write(core.slugify(title));
      return;
    }
    case 'ensure-gitignore': {
      if (!flags['repo-root']) throw new Error('ensure-gitignore requires --repo-root');
      const res = core.ensureIgnored(flags['repo-root'], flags.entry || '.session-manager/');
      process.stdout.write(JSON.stringify(res));
      return;
    }
    case 'mirror': {
      if (!flags['repo-root'] || !flags['prd-slug'] || !flags['repo-slug'] || !flags.branch) {
        throw new Error('mirror requires --repo-root, --prd-slug, --repo-slug, and --branch');
      }
      const centralRoot = flags.central || defaultCentral();
      const res = core.mirror({
        repoRoot: flags['repo-root'],
        prdSlug: flags['prd-slug'],
        centralRoot,
        repoSlug: flags['repo-slug'],
        branch: flags.branch,
        title: flags.title,
        status: flags.status,
        prdArtifact: flags['prd-artifact'],
        sessionId: flags['session-id'],
        now: flags.now,
      });
      process.stdout.write(JSON.stringify(res));
      return;
    }
    case 'meta-read': {
      if (!flags['repo-slug'] || !flags['prd-slug']) {
        throw new Error('meta-read requires --repo-slug and --prd-slug');
      }
      const centralRoot = flags.central || defaultCentral();
      const centralPrd = core.centralPrdDir(centralRoot, flags['repo-slug'], flags['prd-slug']);
      const meta = core.readMeta(centralPrd);
      process.stdout.write(JSON.stringify({ meta, rollup: core.rollup(meta) }));
      return;
    }
    case 'meta-set': {
      if (!flags['repo-slug'] || !flags['prd-slug']) {
        throw new Error('meta-set requires --repo-slug and --prd-slug');
      }
      if (flags.status && !['active', 'completed'].includes(flags.status)) {
        throw new Error(`meta-set --status must be 'active' or 'completed', got: ${flags.status}`);
      }
      const centralRoot = flags.central || defaultCentral();
      const centralPrd = core.centralPrdDir(centralRoot, flags['repo-slug'], flags['prd-slug']);
      const now = flags.now || new Date().toISOString();
      let meta = core.readMeta(centralPrd);
      meta = core.applyFields(meta, {
        title: flags.title,
        status: flags.status,
        completedAt: flags['completed-at'],
        updatedAt: now,
      });
      core.writeMeta(centralPrd, meta);
      process.stdout.write(JSON.stringify({ success: true, status: meta.status }));
      return;
    }
    case 'rebuild': {
      if (!flags['repo-slug'] || !flags['prd-slug']) {
        throw new Error('rebuild requires --repo-slug and --prd-slug');
      }
      const centralRoot = flags.central || defaultCentral();
      const centralPrd = core.centralPrdDir(centralRoot, flags['repo-slug'], flags['prd-slug']);
      const meta = core.rebuildMeta(centralPrd, { repoSlug: flags['repo-slug'] });
      core.writeMeta(centralPrd, meta);
      process.stdout.write(JSON.stringify({ success: true, meta, rollup: core.rollup(meta) }));
      return;
    }
    case 'list-prds': {
      if (!flags['repo-root']) throw new Error('list-prds requires --repo-root');
      process.stdout.write(JSON.stringify(core.listPrds(flags['repo-root'])));
      return;
    }
    case 'repo-slug': {
      if (!flags['repo-root']) throw new Error('repo-slug requires --repo-root');
      // Canonical, copy-stable derivation: git remote's last path segment (without
      // .git), else the repo dir basename, slugified. Commands and hooks all use this.
      process.stdout.write(core.repoSlugFromRemote(gitRemoteUrl(flags['repo-root']), flags['repo-root']));
      return;
    }
    case 'reminder': {
      if (!flags['repo-root'] || !flags.branch) {
        throw new Error('reminder requires --repo-root and --branch');
      }
      const centralRoot = flags.central || defaultCentral();
      const repoSlug = flags['repo-slug'] || core.repoSlugFromRemote(gitRemoteUrl(flags['repo-root']), flags['repo-root']);
      const prds = core.findActivePrds(centralRoot, repoSlug, flags.branch);
      process.stdout.write(core.composeReminder(prds, flags.branch));
      return;
    }
    case 'active-prds': {
      if (!flags['repo-root'] || !flags.branch) {
        throw new Error('active-prds requires --repo-root and --branch');
      }
      const centralRoot = flags.central || defaultCentral();
      const repoSlug = flags['repo-slug'] || core.repoSlugFromRemote(gitRemoteUrl(flags['repo-root']), flags['repo-root']);
      const prds = core.findActivePrds(centralRoot, repoSlug, flags.branch);
      process.stdout.write(JSON.stringify({ repoSlug, branch: flags.branch, prds }));
      return;
    }
    case 'archive-session': {
      for (const f of ['repo-slug', 'prd-slug', 'branch', 'session-id']) {
        if (!flags[f]) {
          throw new Error('archive-session requires --repo-slug, --prd-slug, --branch, and --session-id');
        }
      }
      const centralRoot = flags.central || defaultCentral();
      const res = core.archiveSession({
        centralRoot,
        repoSlug: flags['repo-slug'],
        prdId: flags['prd-slug'],
        branch: flags.branch,
        sessionId: flags['session-id'],
        transcriptPath: flags.transcript,
        now: flags.now,
      });
      process.stdout.write(JSON.stringify(res));
      return;
    }
    default:
      throw new Error(`unknown command: ${cmd}`);
  }
}

try {
  main(process.argv.slice(2));
} catch (err) {
  process.stderr.write(String(err.message || err) + '\n');
  process.exit(1);
}
