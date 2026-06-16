# Namespace Rename + Legacy Cleanup Implementation Plan

> **For agentic workers:** This plan is mostly mechanical (file deletions, string renames, docs) — there is little TDD to do. Execute task-by-task; after each task run the full suite (`node --test scripts/core/*.test.js scripts/sm.test.js` from `plugin/`) and the grep verifications, then commit.

**Goal:** Finish the pivot: rename the plugin namespace `claude-session-manager` → `session-manager`, delete the now-unwired legacy command/skill/agent/hook-script files, remove dead dashboard front-end code, and update the docs.

**Architecture:** No new logic. Deletions of dead files (verified unreferenced by the active path), a contained set of string renames, and doc rewrites. The Overview/Sessions/Knowledge dashboard tabs intentionally remain as a read-only legacy view of pre-pivot session data (per the design's migration section) and are NOT reworked here.

**Tech Stack:** Pure Node.js, POSIX bash, Markdown docs. Zero external dependencies.

**Branch:** continue on `prd-task-tracking-pivot`. Do NOT branch or touch main. Repo root: `/Users/paolo/code/personal/claude-session-manager`; tests run from `plugin/`.

---

## What stays vs goes

**Kept commands** (the pivot surface): `track.md`, `save.md`, `resume.md`, `close.md`, `setup.md`, `dashboard.md`.
**Kept skills**: `authoring-a-prd/`, `breaking-down-tasks/`.
**Kept scripts**: `sm.js`, `sm.test.js`, `core/`, `session-backstop-hook.js`, `open-dashboard.js`.
**Kept hooks**: `hooks.json`, `run-hook.cmd`, `session-start`, `lib.sh` (trimmed).

**Deleted (legacy, verified unreferenced by the active path):**
- Commands: `close-project.md`, `history.md`, `note.md`, `search-knowledge.md`, `start-project.md`.
- Skills: `resuming-a-session/`, `tracking-a-project/`, `generating-takeaways/`, `searching-past-knowledge/`.
- Agents: `briefing-writer.md`, `takeaway-writer.md` (the whole `agents/` dir).
- Scripts: `stop-hook.js`, `session-end-hook.js`, `utils.js` (`utils.js` is required only by those two dead hooks).

Verification that the deletions are safe (already confirmed): `hooks.json` references only `session-start` and `session-backstop-hook.js`; no kept command/skill references a deleted file; `utils.js` is required only by `stop-hook.js`/`session-end-hook.js`.

---

## Task 1: Delete legacy files

- [ ] **Step 1: Remove the dead files**

```bash
cd /Users/paolo/code/personal/claude-session-manager
git rm plugin/commands/close-project.md plugin/commands/history.md plugin/commands/note.md \
       plugin/commands/search-knowledge.md plugin/commands/start-project.md
git rm -r plugin/skills/resuming-a-session plugin/skills/tracking-a-project \
         plugin/skills/generating-takeaways plugin/skills/searching-past-knowledge
git rm -r plugin/agents
git rm plugin/scripts/stop-hook.js plugin/scripts/session-end-hook.js plugin/scripts/utils.js
```

- [ ] **Step 2: Verify nothing kept references a deleted file**

```bash
cd /Users/paolo/code/personal/claude-session-manager/plugin
# Expect NO output from each:
grep -rln "require(.*utils" scripts || echo "utils: clean"
grep -rln "stop-hook\.js\|session-end-hook\.js" hooks scripts/sm.js scripts/open-dashboard.js package.json || echo "old hooks: clean"
grep -rln "briefing-writer\|takeaway-writer" commands skills hooks scripts || echo "agents: clean"
grep -rln "tracking-a-project\|resuming-a-session\|generating-takeaways\|searching-past-knowledge" commands skills hooks scripts || echo "old skills: clean"
ls commands && ls skills
```
Expected: `commands/` = close, dashboard, resume, save, setup, track; `skills/` = authoring-a-prd, breaking-down-tasks; each grep prints its "clean" line (no matching references).

- [ ] **Step 3: Full suite still green**

```bash
cd /Users/paolo/code/personal/claude-session-manager/plugin && node --test scripts/core/*.test.js scripts/sm.test.js
```
Expected: all pass (deletions touch no tested code).

- [ ] **Step 4: Commit**

```bash
cd /Users/paolo/code/personal/claude-session-manager
git commit -m "chore: remove legacy commands, skills, agents, and pre-pivot hook scripts"
```

---

## Task 2: Rename the namespace `claude-session-manager` → `session-manager`

Rename the plugin name and the user-facing command namespace. Keep the GitHub repo URL/author (`paull78/claude-session-manager`) untouched — that is the real repository name.

**Files:** `plugin/.claude-plugin/plugin.json`, `plugin/package.json`, `plugin/scripts/core/gitignore.js`, `plugin/scripts/core/gitignore.test.js` (only if it asserts the marker), `plugin/commands/setup.md` (and any other kept command referencing the namespace), `plugin/web/index.html`, `plugin/scripts/open-dashboard.js`, `plugin/hooks/lib.sh`.

- [ ] **Step 1: plugin.json name**

In `plugin/.claude-plugin/plugin.json`, change `"name": "claude-session-manager"` to `"name": "session-manager"`. Leave `homepage`/`author` unchanged. Bump `version` to `2.0.0` (breaking namespace change).

- [ ] **Step 2: package.json**

In `plugin/package.json`: change `"name"` to `"session-manager"`, bump `"version"` to `"2.0.0"`, and rename the bin key `"claude-session-dashboard"` → `"session-manager-dashboard"` (keep the target `./scripts/open-dashboard.js`).

- [ ] **Step 3: gitignore marker**

In `plugin/scripts/core/gitignore.js`, change:
```js
const BEGIN = '# >>> claude-session-manager >>>';
const END = '# <<< claude-session-manager <<<';
```
to:
```js
const BEGIN = '# >>> session-manager >>>';
const END = '# <<< session-manager <<<';
```
Then check whether `gitignore.test.js` hardcodes the old marker string; if it asserts on `# >>> claude-session-manager`, update those literals to `# >>> session-manager`. (If it only imports `BEGIN`/`END` or matches `.session-manager/`, no change is needed.) Run `node --test scripts/core/gitignore.test.js` → PASS.

- [ ] **Step 4: Command namespace references**

In every KEPT command/doc that mentions the old slash-command namespace, replace `/claude-session-manager:` with `/session-manager:`. Find them:
```bash
cd /Users/paolo/code/personal/claude-session-manager/plugin
grep -rln "claude-session-manager:" commands skills
```
Edit each hit (at minimum `commands/setup.md`). Also remove any lingering mention of the deleted commands (`start-project`, `close-project`, `note`, `history`, `search-knowledge`) inside `setup.md`/`dashboard.md`, replacing with the current verbs where appropriate.

- [ ] **Step 5: Display-string renames (cosmetic)**

- `plugin/web/index.html` line ~546: change the `<h1>` text `claude-session-manager` → `session-manager`.
- `plugin/scripts/open-dashboard.js`: replace any user-visible `claude-session-manager` display strings with `session-manager`. (Do NOT change the data path `~/.claude/session-manager` — that is already correct and unrelated.)
- `plugin/hooks/lib.sh`: update the header comment `# Shared library functions for claude-session-manager hooks` → `session-manager`.

- [ ] **Step 6: Trim lib.sh to what the rewritten session-start uses**

`hooks/session-start` now sources `lib.sh` ONLY for `emit_context` (which calls `escape_for_json`). The other functions (`resolve_slug`, `get_active_project`, `get_session_count`, `get_latest_session_info`, `time_ago`, `ensure_dir`, `read_json_field`) are dead. Replace the entire `lib.sh` with a trimmed version keeping only the shebang/header, `escape_for_json`, and `emit_context`:

```bash
#!/usr/bin/env bash
# Shared library functions for session-manager hooks

# Escape a string for embedding in JSON (fast bash parameter substitution).
escape_for_json() {
  local s="$1"
  s="${s//\\/\\\\}"
  s="${s//\"/\\\"}"
  s="${s//$'\n'/\\n}"
  s="${s//$'\r'/\\r}"
  s="${s//$'\t'/\\t}"
  printf '%s' "$s"
}

# Emit SessionStart context JSON, detecting platform for the right field name.
emit_context() {
  local context="$1"
  if [ -z "$context" ]; then
    printf '{}\n'
    return
  fi
  local escaped
  escaped=$(escape_for_json "$context")
  if [ -n "${CURSOR_PLUGIN_ROOT:-}" ]; then
    printf '{\n  "additional_context": "%s"\n}\n' "$escaped"
  elif [ -n "${CLAUDE_PLUGIN_ROOT:-}" ]; then
    printf '{\n  "hookSpecificOutput": {\n    "hookEventName": "SessionStart",\n    "additionalContext": "%s"\n  }\n}\n' "$escaped"
  else
    printf '{\n  "additional_context": "%s"\n}\n' "$escaped"
  fi
}
```

- [ ] **Step 7: Verify + smoke-test**

```bash
cd /Users/paolo/code/personal/claude-session-manager/plugin
grep -rln "claude-session-manager:" commands skills || echo "no stale command refs"
node -e "JSON.parse(require('fs').readFileSync('.claude-plugin/plugin.json','utf8')); JSON.parse(require('fs').readFileSync('package.json','utf8')); console.log('json OK')"
node --test scripts/core/*.test.js scripts/sm.test.js
# session-start still emits {} outside a git repo (lib.sh trim didn't break sourcing):
cd "$(mktemp -d)" && bash /Users/paolo/code/personal/claude-session-manager/plugin/hooks/session-start; echo " <- expect {}"
```
Expected: `no stale command refs`, `json OK`, all tests pass, `{}`.

- [ ] **Step 8: Commit**

```bash
cd /Users/paolo/code/personal/claude-session-manager
git commit -am "feat!: rename plugin namespace to session-manager (v2.0.0)"
```

---

## Task 3: Remove dead dashboard front-end code

The Projects tab became the PRDs tab in the prior plan, leaving `loadProjects`/`renderProjects` and their state orphaned (nothing calls them; `getElementById('tab-projects')` no longer resolves). Remove them. Leave the server's `/api/projects` route and `handleProjects`/`handleOverview` intact — they still serve the legacy Overview/Sessions tabs.

- [ ] **Step 1: Delete the dead functions + state**

In `plugin/web/index.html`, remove:
- The `loadProjects` function.
- The `renderProjects` function (the whole function, ending right before the `// --- Sessions ---` comment).
- The orphaned state declarations for projects: `projectsLoaded`, `projectsData`, `projectsFilterStatus`, `projectsFilterRepo`, and `projectsSort` (whichever exist) — but ONLY if they are not referenced anywhere else. Grep first:
```bash
cd /Users/paolo/code/personal/claude-session-manager/plugin
grep -n "projectsLoaded\|projectsData\|projectsFilterStatus\|projectsFilterRepo\|projectsSort\|loadProjects\|renderProjects" web/index.html
```
Remove each declaration and the two functions; keep anything still referenced (e.g. if `projectsData`/`configData` is read by another function, leave it). Do NOT touch `loadOverview`/`renderOverview`, `loadSessions`, `loadKnowledge`, or the PRD functions.

- [ ] **Step 2: Verify the page is still well-formed and PRD/other tabs intact**

```bash
cd /Users/paolo/code/personal/claude-session-manager/plugin
node -e "const h=require('fs').readFileSync('web/index.html','utf8'); for (const n of ['function renderPrds','function loadPrds','function renderOverview','function loadSessions','function loadKnowledge']) if(!h.includes(n)) throw new Error('missing '+n); if(h.includes('function renderProjects')||h.includes('function loadProjects')) throw new Error('dead projects fn still present'); console.log('dashboard JS OK');"
```
Expected: `dashboard JS OK`.

- [ ] **Step 3: Commit**

```bash
cd /Users/paolo/code/personal/claude-session-manager
git commit -am "chore(dashboard): remove dead Projects-tab JS superseded by PRDs view"
```

---

## Task 4: Docs — README + CLAUDE.md

Rewrite the docs for the new model and command surface.

- [ ] **Step 1: Rewrite README.md**

Rewrite `/Users/paolo/code/personal/claude-session-manager/README.md` to describe the pivoted plugin. Cover, accurately against the current code:
- **What it is:** tracks PRDs and task progress across parallel copies of the same repo, with completed steps shown per branch; captures the decisions behind each PRD; never loses a session (lossless SessionEnd backstop).
- **The loop:** `/session-manager:track` (author a PRD + task files via the bundled `authoring-a-prd` / `breaking-down-tasks` skills, then register) → `/session-manager:save` (tick task checkboxes, capture decisions, write a restore point) → `/session-manager:resume` (rebuild context with fresh/stale/drifted validity) → `/session-manager:close` (takeaway + route learnings to CLAUDE.md/memory + knowledge index). Utilities: `/session-manager:setup`, `/session-manager:dashboard`.
- **Hooks:** SessionStart injects a one-line reminder of the tracked PRD; SessionEnd archives the transcript + records the session even with no explicit save.
- **Storage:** human-readable markdown written ONLY through a tested CLI core (`scripts/sm.js` + `scripts/core/`); in-repo gitignored working copy (`.session-manager/<prd>/`) mirrored to a central durable store (`~/.claude/session-manager/repos/<repoSlug>/prds/<prd>/` with `meta.json`).
- **Dashboard:** `npx session-manager-dashboard` (or `node plugin/scripts/open-dashboard.js`) → PRDs tab shows each PRD's per-branch checklist with completed steps marked, plus decisions and the PRD doc.
- **Install:** via `/plugin` marketplace (`paull78/claude-session-manager`) or manual `settings.json`. Note the v2.0.0 namespace change (commands are now `/session-manager:*`).
- **Reliability/zero-dep:** pure Node built-ins + POSIX bash, no external deps; CLI is the sole writer of structured files; atomic writes; append-only session logs; rebuildable `meta.json`.

Keep it accurate to the code — do not document commands or flags that do not exist. Do not include absolute paths with usernames, secrets, or personal info; use `~/` and placeholders.

- [ ] **Step 2: Update CLAUDE.md**

Update `/Users/paolo/code/personal/claude-session-manager/CLAUDE.md` so it matches the new architecture:
- Project overview → the PRD/task-tracking angle (not "sessions and conversations").
- Hooks section → SessionStart reminder (bash, `hooks/session-start` → `sm.js reminder`) + SessionEnd backstop (`scripts/session-backstop-hook.js`); remove the Stop hook and the old session-JSON/briefing descriptions.
- Plugin structure → reflect the current tree: `commands/` (6 verbs), `skills/` (authoring-a-prd, breaking-down-tasks), `scripts/` (`sm.js` CLI + `core/` modules + `session-backstop-hook.js` + `open-dashboard.js`), `hooks/`, `web/`. Remove `agents/`.
- Architecture → the tested CLI core as sole writer/parser; in-repo working copy + central mirror with `meta.json`; per-branch task state; `rebuild` recovery; preservation vs curation split.
- Commands list → the 6 current commands; remove start-project/close-project/note/history/search-knowledge.
- Build & test → `cd plugin && npm test` (or `node --test scripts/core/*.test.js scripts/sm.test.js`).

- [ ] **Step 3: Verify + commit**

```bash
cd /Users/paolo/code/personal/claude-session-manager
grep -rln "start-project\|close-project\|search-knowledge\|/claude-session-manager:" README.md CLAUDE.md || echo "docs: no stale refs"
git commit -am "docs: rewrite README + CLAUDE.md for the session-manager PRD-tracking model"
```

---

## Final verification

- [ ] Full suite green: `cd plugin && node --test scripts/core/*.test.js scripts/sm.test.js`.
- [ ] No stale namespace command refs: `grep -rln "claude-session-manager:" plugin README.md CLAUDE.md` returns nothing.
- [ ] `commands/` has exactly the 6 verbs; `skills/` has the 2 authoring skills; `agents/` is gone; legacy scripts gone.
- [ ] `hooks/hooks.json` references only `session-start` + `session-backstop-hook.js`.
- [ ] Dispatch the final reviewer for the whole Plan 9 diff (focus: no dangling references to deleted files, namespace rename completeness, docs accuracy vs code), then report to the user that the pivot branch is complete and ready for a PR.
