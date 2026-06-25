---
description: Complete a tracked PRD — generate a takeaway (patterns, lessons, reusable snippets), route learnings to CLAUDE.md/memory with approval, and index it for search.
---

# Close a PRD

## Setup

```bash
SM="${CLAUDE_PLUGIN_ROOT}/scripts/sm.js"
ROOT="$(git rev-parse --show-toplevel)"
BRANCH="$(git -C "$ROOT" rev-parse --abbrev-ref HEAD)"
REPO_SLUG="$(node "$SM" repo-slug --repo-root "$ROOT")"
```

`repo-slug` derives the **copy-stable** slug (git remote's last path segment without `.git`, else the repo basename, slugified) — the same derivation the hooks use, so parallel copies of one repo resolve to a single tracked PRD. Do not derive it any other way.

## Find the active PRD

```bash
node "$SM" list-prds --repo-root "$ROOT"
```

Pick the PRD: the one named in the argument, the only one, or ask if several. Then set:

```bash
# Set PRD_SLUG to the slug you chose from the list-prds JSON array above:
PRD_SLUG="<chosen slug>"
PRD_DIR="$ROOT/.session-manager/$PRD_SLUG"
```

Confirm with the user that they want to close it.

## Gather context

Read `$PRD_DIR/prd.md`, the task files, `$PRD_DIR/checkpoint.md`, and `$PRD_DIR/session-log.md` (decisions across sessions), plus `git -C "$ROOT" log --oneline` for the branch.

## Generate the takeaway

Using the **Write** tool, create `$PRD_DIR/takeaway.md` with: **Summary** (what was built; session/commit counts), **Patterns & Conventions**, **Lessons Learned**, **Reusable Snippets**. Under 500 words. This file may reference specific files/code.

## Distribute learnings (per section, with approval)

For each section, **generalize** it (strip project-specific names/paths down to the underlying principle), then ask where it should go with AskUserQuestion: **CLAUDE.md**, **Memory**, **Both**, or **Skip**. Never auto-write. Apply approved sections — append to the repo's `CLAUDE.md` under a dated `## Learnings (<PRD title>)` heading; for memory, write a memory file and update `MEMORY.md`.

## Index, mark complete, mirror

1. Add an entry to `~/.claude/session-manager/knowledge-index.json` (an object `{ "schemaVersion": 1, "entries": [...] }`; create it if absent). Each entry: `{ "project": "<$PRD_SLUG>", "repo": "<$REPO_SLUG>", "completedAt": "<ISO>", "summary": "<one line>", "tags": [...], "takeawayPath": "<$PRD_DIR/takeaway.md>" }`. Extract 5–15 tags from the takeaway.
2. Mirror the final state:
   ```bash
   node "$SM" mirror --repo-root "$ROOT" --prd-slug "$PRD_SLUG" --repo-slug "$REPO_SLUG" --branch "$BRANCH"
   ```
3. Mark the PRD complete in the durable store (run this AFTER the mirror — `mirror` only sets status when `--status` is explicitly passed, so it will never overwrite the completed status set here; `meta-set` is the sole completion authority):
   ```bash
   node "$SM" meta-set --repo-slug "$REPO_SLUG" --prd-slug "$PRD_SLUG" --status completed --completed-at "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
   ```

## Confirm

Summarize what was written where, and that the takeaway is searchable via the knowledge index.
