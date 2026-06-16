# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Claude Code plugin (`session-manager`) that tracks **PRDs and task progress across parallel copies of the same repo**. The PRD is the unit of tracked work: it is authored into a guardrailed markdown format, its task checkboxes are ticked per branch, and progress is shown — completed steps marked — both in-session and in a cross-copy dashboard. The decisions behind each PRD are captured, and a lossless hook backstop ensures a session is never lost.

The model separates **curation** (explicit commands the user drives) from **preservation** (automatic, lossless hooks). All tracked state is human-readable markdown written **only through a tested, zero-dependency CLI core** — this is the reliability mechanism, not a database.

## Build & Development

**No build step, no external dependencies.** Pure Node.js (built-ins only) and POSIX Bash. Tests use the `node:test` runner.

- Test: `cd plugin && npm test` (i.e. `node --test scripts/core/*.test.js scripts/sm.test.js`)
- Install: via `/plugin` marketplace (`paull78/claude-session-manager`) or manual `settings.json` config
- Launch dashboard: `npx session-manager-dashboard` or `node plugin/scripts/open-dashboard.js`
- All runtime data lives at `~/.claude/session-manager/` (config, central PRD store, knowledge index)

## Architecture

### CLI core — the sole writer/parser

`plugin/scripts/sm.js` is a subcommand dispatcher over `plugin/scripts/core/` (pure Node, zero-dep, fixture-tested). The core is the **only** code that writes or parses structured files; commands and hooks orchestrate it but never hand-edit tracked markdown. Key modules:

- `tasks.js` — parse/flip task checkboxes (counted only under `## Acceptance Criteria` and `## Steps`).
- `checkpoint.js` / `session-log.js` — `checkpoint.md` (latest state, frontmatter + tagged sections) and append-only `session-log.md`.
- `resume.js` — resume bundle with `fresh`/`stale`/`drifted` validity.
- `workingcopy.js` / `gitignore.js` / `mirror.js` — in-repo working copy + central mirror.
- `meta.js` — `meta.json` (per-branch task aggregate, status, sessions); `rebuildMeta` reconstructs it from the store.
- `central.js` — repo-slug derivation, active-PRD discovery, reminder text, and the SessionEnd `archiveSession` backstop.
- `dashboard.js` — read-only `listAllPrds` / `readPrdDetail` for the web dashboard.
- `atomic.js` — `writeFileAtomic` (temp + rename) used by every structured write.

### Hook-based preservation

Two non-destructive hooks registered in `plugin/hooks/hooks.json`:

1. **SessionStart** (`plugin/hooks/session-start`) — sync bash (~50ms). Thin wrapper: derives repo + branch, calls `sm.js reminder`, injects a one-line PRD reminder via `emit_context` (from `plugin/hooks/lib.sh`).
2. **SessionEnd** (`plugin/scripts/session-backstop-hook.js`) — async Node.js. Lossless backstop: for every active PRD on this branch, archives the raw transcript and records the session via `core.archiveSession`, even with no explicit `save`.

Hooks must never crash or block; both honor an `SM_CENTRAL` env override for testing.

### Plugin Structure

```
plugin/
├── .claude-plugin/     # Plugin metadata (plugin.json — name: session-manager)
├── hooks/              # session-start (bash) + lib.sh + run-hook.cmd + hooks.json
├── scripts/            # sm.js CLI + core/ modules + session-backstop-hook.js + open-dashboard.js
├── commands/           # 6 slash commands (track, save, resume, close, setup, dashboard)
├── skills/             # Bundled authoring skills: authoring-a-prd, breaking-down-tasks
└── web/                # Dashboard: server.js + index.html (zero-dep)
```

### Key Patterns

- **Commands and skills are Markdown** — they define prompts that orchestrate the CLI, not code.
- **CLI core is the sole writer/parser** of structured files → the format cannot drift; the bundled authoring skills emit exactly the format the parser expects (kept in sync via shared template fixtures).
- **Copy-stable repo slug** — derived from the git remote, so parallel copies of one repo resolve to a single tracked unit.
- **Read-only transcript access** — the plugin reads Claude's JSONL transcripts but never modifies them.
- **Zero external npm dependencies** — only Node.js built-ins (fs, path, os, child_process, http).
- **Atomic writes + append-only logs + rebuildable `meta.json`** — the "never lose pieces" guarantees.

### Data Storage (`~/.claude/session-manager/`)

```
config.json                                   # repos, groups, resumeMode
knowledge-index.json                          # searchable takeaway index
repos/{repoSlug}/prds/{prdId}/
  prd/v{n}.md                                 # versioned PRD snapshots
  branches/{branch}/{task-NN-*.md, checkpoint.md, session-log.md}
  transcripts/{sessionId}.jsonl               # lossless backstop archive
  meta.json                                   # status, per-branch task counts, sessions
```

The in-repo working copy lives at `<repo>/.session-manager/<prd-slug>/` (gitignored) and is mirrored to the central store by `save` and by the SessionEnd backstop.

### Web Dashboard

`plugin/web/server.js` serves a REST API + `plugin/web/index.html` (vanilla HTML/CSS/JS, no framework). The **PRDs** tab reads the central store via `core.dashboard` and renders each PRD's per-branch checklist with completed steps marked, plus decisions and the PRD document. Overview / Sessions / Knowledge tabs remain as a read-only view of legacy session data and the takeaway index.

### PRD Lifecycle

PRDs are **explicit only** — created via `/session-manager:track`, checkpointed via `/session-manager:save`, resumed via `/session-manager:resume`, and completed via `/session-manager:close`. Nothing is auto-created; the hooks only remind and preserve, never guess.
