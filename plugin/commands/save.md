---
description: Checkpoint progress on the active PRD — update task checkboxes, capture decisions, write a restore point, and mirror to the durable store.
---

# Save a checkpoint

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

- No PRDs → tell the user to run the `track` command first; stop.
- One PRD → use it.
- Several → use the one named in the command argument, or ask which.

Set the variables for the chosen PRD:

```bash
# Set PRD_SLUG to the slug you chose from the list-prds JSON array above:
PRD_SLUG="<chosen slug>"
PRD_DIR="$ROOT/.session-manager/$PRD_SLUG"
```

## Update task progress

Review what was genuinely completed this session. Inspect the current items:

```bash
node "$SM" parse-tasks "$PRD_DIR"
```

For each completed item, mark its checkbox (the `--index` is the 0-based position among the counted boxes IN THAT FILE). Use the per-file item lists under `files[]` in the `parse-tasks` output to identify which file and which 0-based index within that file each completed item maps to. Do NOT use the top-level `done`/`total` to derive indices.

```bash
node "$SM" set-task --file "$PRD_DIR/<task-file>" --index <N> --done true
```

Only mark what is actually done — do not invent completions.

## Capture decisions

Review the conversation since the last checkpoint and distill, concisely and specifically:
- **decisions** — "chose X because Y" (not "changed X")
- **blockers** — gotchas, unresolved issues
- **notes** — anything the next session should know

## Write the checkpoint

```bash
LAST_COMMIT="$(git -C "$ROOT" log -1 --format=%s 2>/dev/null)"
UNCOMMITTED="$(test -n "$(git -C "$ROOT" status --porcelain)" && echo true || echo false)"
```

Using the **Write** tool (multi-line content can't be safely echoed), write `"$PRD_DIR/.checkpoint-input.json"` with this shape:

```json
{
  "branch": "<$BRANCH>",
  "lastCommit": "<$LAST_COMMIT>",
  "uncommittedChanges": <true|false from $UNCOMMITTED>,
  "prdFiles": ["prd.md", "<each task file>"],
  "context": "## Context\n\n...",
  "currentState": "## Current Progress\n\n...",
  "nextAction": "## Next Steps\n\n...",
  "keyFiles": "## Key Files\n\n- ...",
  "decisions": ["..."],
  "blockers": [],
  "notes": []
}
```

The four prose sections require judgment — you compose them; the CLI handles formatting. Then:

```bash
node "$SM" checkpoint-write --dir "$PRD_DIR" --input-file "$PRD_DIR/.checkpoint-input.json"
rm -f "$PRD_DIR/.checkpoint-input.json"
```

## Mirror and confirm

```bash
node "$SM" mirror --repo-root "$ROOT" --prd-slug "$PRD_SLUG" --repo-slug "$REPO_SLUG" --branch "$BRANCH"
node "$SM" parse-tasks "$PRD_DIR"
```

Report: "Restore point saved — <done>/<total> tasks done, <N> decisions captured."
