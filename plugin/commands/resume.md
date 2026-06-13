---
description: Resume work on a tracked PRD — rebuild context from the latest checkpoint, with a freshness and branch-drift check.
---

# Resume a PRD

## Setup

```bash
SM="${CLAUDE_PLUGIN_ROOT}/scripts/sm.js"
ROOT="$(git rev-parse --show-toplevel)"
BRANCH="$(git -C "$ROOT" rev-parse --abbrev-ref HEAD)"
```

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

## Load context

```bash
node "$SM" resume-context --dir "$PRD_DIR" --branch "$BRANCH"
```

If this errors with "No checkpoint.md", there is no checkpoint yet — tell the user they can start working and run the `save` command. Stop.

Parse the JSON: `progress {done,total,percent}`, `checkpoint {context,currentState,nextAction,keyFiles,decisions,blockers,notes}`, `validity`, `validityDetails`, `prdFiles`.

## Check validity

- `fresh` → proceed.
- `stale` → note that the checkpoint is old, then proceed.
- `drifted` → warn: the checkpoint was on `validityDetails.checkpointBranch`, you're on `$BRANCH`. Ask whether to switch branches or continue, and wait for the answer.

## Present and hand off

Show a concise summary:
- **Status:** `<done>/<total>` (`<percent>`%) on `$BRANCH`
- **Last context, decisions, blockers** — from the checkpoint
- **Start with:** the first action from `nextAction`

Then read `prd.md` and the relevant task file(s) for detail, and wait for the user's go-ahead before resuming work.
