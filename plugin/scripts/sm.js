#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const core = require('./core');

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
      const updated = core.setTaskInContent(content, Number(flags.index), flags.done === 'true');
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
