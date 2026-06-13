---
name: authoring-a-prd
description: Author a structured PRD for a tracked unit of work, written to .session-manager/<slug>/prd.md in the session-manager standard format. Self-contained (no required external skills). Use when starting to track a new PRD or feature, or when invoked by /session-manager:track.
---

# Authoring a PRD

Produce a PRD in the session-manager standard format and write it into the
in-repo working copy at `.session-manager/<prd-slug>/prd.md`. The sole deliverable
is that file on disk, following `references/prd-template.md` exactly.

## Paths

- `$ROOT` — the repository root: `git rev-parse --show-toplevel`.
- `$SM` — the plugin's CLI: the absolute path to `scripts/sm.js`, which is two
  directories up from THIS skill's directory then `scripts/sm.js`
  (`<plugin>/scripts/sm.js`). Derive it from the skill-loading path; use `$HOME`
  rather than typing a username, and copy values verbatim from command output.
  For example, if this skill loaded from `/path/to/plugin/skills/authoring-a-prd/SKILL.md`,
  then `$SM` is `/path/to/plugin/scripts/sm.js` — go up two directories from the
  skill's directory to the plugin root, then append `scripts/sm.js`. Also read the
  template at `references/prd-template.md` and other `references/...` paths relative
  to this skill's own directory.
- `references/prd-template.md` — the required section format (in the `references/` subdirectory next to this file).

## Step 1 — Understand

Establish, through conversation with the user:

1. **Architecture stance (optional).** If architecture-knowledge skills are
   installed, list them by name and ask whether to apply any; otherwise follow
   the repository's existing conventions (read `CLAUDE.md`, folder structure).
2. **Problem and solution**, from the user's perspective. If they are already
   present in the conversation, confirm and extend rather than re-ask.
3. **Codebase reality.** Use the best available agents/tools to explore the repo
   and verify the user's assertions before writing.
4. **Resolve ambiguity.** Interrogate every consequential decision until you reach
   shared understanding. If the `question-time` skill is installed you may use it;
   otherwise do this inline — ask focused questions one at a time, do not stop
   while material ambiguity remains.

## Step 2 — Create the working copy

1. `$ROOT` = `git rev-parse --show-toplevel`. If not a git repo, ask the user
   where the PRD should live and use that as `$ROOT`.
2. Derive the slug from the PRD title:
   `node "$SM" slugify "<title>"` → `$SLUG`.
3. Ensure the working dir is git-ignored: `node "$SM" ensure-gitignore --repo-root "$ROOT"`.
4. Create the PRD directory: `mkdir -p "$ROOT/.session-manager/$SLUG"`.

## Step 3 — Write the PRD

Write `$ROOT/.session-manager/$SLUG/prd.md` following `references/prd-template.md`
EXACTLY: keep every `## ` heading, in order, and keep Acceptance Criteria as a
numbered list. Fill each section from Step 1. Do not invent file paths or paste
code into Interface Contracts.

**Privacy:** never write absolute paths containing a username, secrets, or
personal data — use relative paths and placeholders (`<API_KEY>`).

## Step 4 — Report

State the exact path written. Then suggest the next step: run
`breaking-down-tasks` to split the PRD into task files (or, if invoked by
`/session-manager:track`, let track continue to registration).
