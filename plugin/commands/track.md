---
description: Start tracking a PRD — author it (PRD + task files) in the standard format and register it in the session-manager store. Pass a title, or a path to an existing PRD markdown file.
---

# Track a PRD

Create or adopt a PRD, then register it so its progress is tracked on this repo and branch.

## Setup

```bash
SM="${CLAUDE_PLUGIN_ROOT}/scripts/sm.js"
ROOT="$(git rev-parse --show-toplevel)"
BRANCH="$(git -C "$ROOT" rev-parse --abbrev-ref HEAD)"
REPO_SLUG="$(node "$SM" repo-slug --repo-root "$ROOT")"
```

`repo-slug` derives the **copy-stable** slug (git remote's last path segment without `.git`, else the repo basename, slugified) — the same derivation the hooks use, so parallel copies of one repo resolve to a single tracked PRD. Do not derive it any other way.

## Author or adopt the PRD

**If the argument is a path to an existing `.md` file** — adopt it:
1. Check it has the standard PRD sections (the section set used by the `authoring-a-prd` skill's template). If it doesn't, offer to reshape it into that format.
2. `PRD_SLUG="$(node "$SM" slugify "<prd title>")"`, then:
   If `$ROOT/.session-manager/$PRD_SLUG/prd.md` already exists, stop and ask the user before overwriting it (a PRD with this slug is already tracked).
   ```bash
   mkdir -p "$ROOT/.session-manager/$PRD_SLUG"
   node "$SM" ensure-gitignore --repo-root "$ROOT"
   cp "<path>" "$ROOT/.session-manager/$PRD_SLUG/prd.md"
   ```
3. Offer to run the **breaking-down-tasks** skill to generate task files.

**Otherwise (a title, or no argument)** — author from scratch:
1. Invoke the **authoring-a-prd** skill to write `prd.md` (it derives the slug, makes the dir, handles `.gitignore`).
2. Invoke the **breaking-down-tasks** skill to write the `task-NN-*.md` files.
3. Set `PRD_SLUG` to the slug those skills used (the slugified title).

## Register

```bash
node "$SM" mirror --repo-root "$ROOT" --prd-slug "$PRD_SLUG" --repo-slug "$REPO_SLUG" --branch "$BRANCH" --title "<PRD title>" --status active
```

This first snapshot also creates the PRD's `meta.json` in the central store, with the title, `status: active`, and this branch's task counts (all unchecked at registration). Substitute `<PRD title>` with the actual human-readable PRD title (the one used to derive `$PRD_SLUG`). If the title contains a double quote, wrap the argument in single quotes instead (e.g. `--title 'Implement "smart" routing'`) so the shell does not split it.

## Confirm

Report the PRD title, slug, where its files live (`.session-manager/$PRD_SLUG/`), the number of task files, and that it is now tracked on `$BRANCH`. Suggest running the `save` command to checkpoint progress as work proceeds.
