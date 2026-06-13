# Design: PRD & Task Tracking Pivot

**Date:** 2026-06-13
**Status:** Approved (design phase)
**Repo:** claude-session-manager

## 1. Summary

Re-angle the plugin from *tracking sessions and conversations* toward *tracking
project work*: PRDs and their task lists, with progress shown as it is done
across parallel repo copies and branches. Conversations are still captured, but
only as the **decision trail** behind each PRD — the "why" that led to the plan.

The model is **explicit and command-driven** (you choose when state is saved),
with a thin automatic **safety net** so a forgotten checkpoint never loses a
session. Storage is **human-readable markdown written only through a tested
CLI core** — no SQLite, no bespoke event journal.

## 2. Goals & non-goals

### Goals
- A PRD is the unit of tracked work (PRD = project).
- See each PRD with its task list, **completed steps visibly marked**, in a
  dashboard and in-session.
- Track progress **per repo copy / per branch** — the same PRD may advance
  differently on parallel copies.
- Preserve the decisions that led to a PRD, linked to that PRD.
- **Never lose a session or a piece of progress**, even if the user forgets to
  run a command (top requirement).
- Be **skill-agnostic**: register PRDs/tasks authored by *any* skill or by hand.
  The user's own `-time` skills must not be mandatory.
- Stay **pure Node.js + POSIX bash, zero external dependencies** (existing
  plugin principle).

### Non-goals
- No automatic detection of "PRD-looking" files by heuristic (fragile; rejected).
- No GitHub-issue-as-task-substrate tracking (PRDs that emit issues are recorded
  as "tasks external", not parsed). Out of scope for v1.
- No multi-machine sync. Single machine; design stays exportable but builds no
  sync.
- No time-series/burndown charts in v1 (the data supports it later; UI does not
  build it now).

## 3. Prior art: dev-workflow

`andreaserradev-gbj/dev-workflow` is a mature plugin (~80% overlap) that we
analyzed and deliberately borrow from. It is explicit-command driven
(`/dev-plan` → `/dev-checkpoint` → `/dev-resume`), stores markdown in an in-repo
`.dev/<feature>/` folder, and — crucially — **never lets the LLM hand-edit the
structured files**; a tested CLI core does every write and parse.

**What we borrow:**
- In-repo standard path for working files.
- A tested, deterministic CLI core as the *sole writer* of structured files —
  this is the real "don't lose pieces" mechanism, far more than event-sourcing.
- `checkpoint.md` (latest state) + `session-log.md` (append-only history) as a
  readable form of event-sourcing; deduped `accumulatedDecisions` across sessions.
- Resume `validity` classification: `fresh` / `stale` / `drifted`.
- Phase/step status markers and gates for progress structure.

**Where we deliberately differ (our reason to build):**
- **Parallel copies of the same repo, one PRD across branches → per-branch
  checklists.** dev-workflow has no concept of this; it is the founding premise
  of this plugin.
- **Skill-agnostic intake.** dev-workflow forces its own `/dev-plan`; we register
  whatever exists and normalize it.
- **Lossless preservation backstop** via hooks. dev-workflow saves nothing if you
  forget to checkpoint; we never lose the raw session.
- **Pure-Node, zero-dep.** dev-workflow uses TypeScript + npm deps; we keep the
  existing plugin's zero-dependency principle.
- We keep the existing **knowledge index + takeaway** flow on close.

## 4. Architecture

Four layers, separating **curation** (explicit, user-driven) from
**preservation** (automatic, lossless).

```
CURATION — commands (you drive)
  /session-manager:track    intake → normalize to standard format → register
  /session-manager:save     checkpoint: update markers, snapshot, extract decisions
  /session-manager:resume   rebuild context from latest checkpoint
  /session-manager:close    finalize → takeaway → knowledge index

RELIABILITY — tested CLI core (pure Node, zero-dep)
  Sole writer + parser of all structured files. LLM composes semantic content;
  CLI handles formatting, writing (atomic temp+rename), parsing, session-log
  accumulation. "Never hand-edit the tracked files."

WORKING COPY — in-repo, gitignored, per branch
  <repo>/.session-manager/<prd-slug>/{prd.md, tasks.md, checkpoint.md, session-log.md}
  Markdown. Where you tick boxes. Diverges naturally per copy/branch.

PRESERVATION — 2 hook touches + central durable mirror
  SessionStart: inject reminder from central store.
  SessionEnd:   archive transcript + append session-log entry (lossless backstop).
  Central mirror survives repo-copy deletion + aggregates across copies.
```

### Naming
- Plugin namespace renamed `claude-session-manager` → **`session-manager`**
  (the `name` field in `plugin.json`). Commands read as natural English:
  *"session-manager: save"*. (Breaks existing install command paths — acceptable
  during this pivot.)
- Four core verb commands carry no suffix; the namespace is the signature.
  `setup` and `dashboard` remain as plain utility commands.

## 5. Data model

### 5.1 In-repo working copy (gitignored)
```
<repo>/.session-manager/
  <prd-slug>/
    prd.md          # PRD content, normalized format (any authoring source)
    tasks.md        # checklist: "- [ ]" / "- [x]" — the format the parser owns
    checkpoint.md   # latest state: YAML frontmatter + tagged sections
    session-log.md  # append-only per-session history (decisions/blockers/notes)
```
- Added to the repo's `.gitignore` (no project-history pollution, no cross-copy
  merge conflicts). Where the user edits and ticks boxes during work.

### 5.2 Central durable mirror
```
~/.claude/session-manager/repos/{repoSlug}/prds/{prdId}/
  prd/v{n}.md                    # versioned PRD snapshots
  branches/{branch}/tasks.md     # per-branch checklist snapshot
  branches/{branch}/checkpoint.md
  session-log.md                 # merged across branches/sessions
  transcripts/{sessionId}.jsonl  # lossless backstop archive
  meta.json                      # status, branches, counts, timestamps
~/.claude/session-manager/
  config.json                    # repos, groups, resumeMode, prd/task skill prefs
  knowledge-index.json           # unchanged — feeds search / takeaways
```
- `prdId` is a stable slug derived from the PRD title at registration, so the
  same PRD re-observed across copies/branches resolves to one unit.
- Mirror is updated by `save` and by the SessionEnd backstop. It is the durable
  system of record; `meta.json` is rebuildable from `session-log.md` via a
  `rebuild` CLI command.

### 5.3 Per-branch task state
Task state is keyed by `(prdId, repoSlug, branch)`. `meta.json`:
```jsonc
"<prdId>": {
  "title", "status", "primaryRepo",
  "branchTasks": {
    "repoA@main":      { "tasks":[{text,done}], "done":3, "total":12, "updatedAt" },
    "repoB@feature/x": { "tasks":[...],         "done":5, "total":12, "updatedAt" }
  },
  "prdArtifact", "sessionIds", "decisionCount",
  "createdAt", "updatedAt", "completedAt"
}
```
Dashboard renders the PRD once, then **one checklist per branch**. "Overall"
is a roll-up label (max done across branches), not a merge.

### 5.4 File formats (owned by the CLI/parser)
- `tasks.md`: markdown checkboxes; tolerant parser (mixed markers, numbering).
  If unparseable, the document is still snapshotted and recorded as
  "no parseable tasks".
- `checkpoint.md`: YAML frontmatter (`branch`, `last_commit`,
  `uncommitted_changes`, `checkpointed`) + tagged sections (`<context>`,
  `<current_state>`, `<next_action>`, `<key_files>`, `<decisions>`,
  `<blockers>`, `<notes>`). Borrowed from dev-workflow's proven shape.
- `session-log.md`: append-only `## Session N — <ISO>` entries.

## 6. Commands

All four are markdown prompts that orchestrate the CLI core. They never write
structured files directly.

### `/session-manager:track [title|path]`
Intake — creates the tracked unit. Skill-agnostic:
1. Author the PRD via the best available skill (configurable preference with
   smart fallback; or author directly; or accept an existing file by path).
2. **Normalize** the result to the standard PRD/tasks format (works even if the
   authoring skill is uncooperative — normalization is a post-step).
3. Write to the in-repo standard path; register in the central mirror (first
   snapshot + `meta.json` entry); set `projectSlug`/`prdId` on the session.

### `/session-manager:save [note]`
Checkpoint — the workhorse:
1. `set-task` via CLI for items completed this branch (format-safe).
2. Run a decision-distillation pass over the conversation since last save
   (reuse `save-time`-style logic) → `<decisions>`.
3. `checkpoint-write` (writes `checkpoint.md`, appends `session-log.md`).
4. `mirror` working copy → central store for this `(repo, branch, prd)`.
5. Confirm: "Restore point saved — 7/12 tasks, 3 decisions captured."

### `/session-manager:resume [prd]`
Rebuild context from the latest checkpoint:
1. `resume-context` CLI → one bundle: feature state, checkpoint, validity
   (`fresh`/`stale`/`drifted`), current-phase PRD section, accumulated decisions.
2. On `drifted` (branch mismatch) warn and ask before proceeding.
3. Present a focused summary with a concrete "Start with" action; wait for go.

### `/session-manager:close [prd]`
Finalize: mark `completed`, generate the takeaway (existing per-section
CLAUDE.md/memory distribution), add to `knowledge-index.json`. Heavyweight and
deliberate — kept as its own command.

### Utilities (unchanged role)
- `/session-manager:setup` — config (now also optional `prdSkill`/`taskSkill`
  preferences).
- `/session-manager:dashboard` — launch the viewer.

## 7. Hooks (preservation only)

Two non-destructive touches; neither blocks nor guesses.
- **SessionStart:** read central `meta.json`; if an active PRD matches this
  repo+branch, inject a one-line reminder ("PRD X tracked here, 5/12 done; `save`
  to checkpoint, `close` to finish").
- **SessionEnd:** for any active PRD on this branch, archive the raw transcript
  into the central store and append a `session-log` entry via the CLI — even if
  no `save` happened this session. This is the lossless backstop; the raw
  material is always re-mineable by a later `save`.

The existing Stop hook's continuous extraction is **removed** — superseded by
explicit `save`. SessionStart's old session-creation logic is simplified to
reminder injection.

## 8. CLI core surface

Pure Node, zero-dep, the only writer/parser of structured files. Fixture-tested.
- `parse-tasks <file>` → `{ tasks:[{text,done}], done, total }`
- `set-task --file --index --done` → flip a checkbox, format-safe
- `checkpoint-write --dir --input-file` → write `checkpoint.md` + append log
- `resume-context --dir` → resume bundle incl. `validity`
- `mirror --repo --branch --prd` → copy working copy → central store
- `rebuild` → regenerate `meta.json` from session-logs (recovery path)

## 9. Dashboard

Extend the existing zero-dep server (`web/server.js` + `index.html`). New **PRD**
view reads the central store:
- PRD list (title, status, roll-up progress, repo/branches, last activity).
- Click a PRD → render `prd.md` + **per-branch checklist with completed steps
  marked** + captured decisions.
Existing Overview / Sessions / Knowledge tabs remain; Projects tab becomes the
PRD view.

## 10. Reliability & testing

This is where "solid, doesn't lose pieces" is actually enforced — the current
repo has **no tests**.
- **CLI is the sole writer** → structured-file format cannot drift.
- **Atomic writes** (temp + rename) on every structured write.
- **Append-only** `session-log.md` → history is never rewritten; `meta.json` is
  derived and rebuildable.
- **Lossless backstop** → raw transcript archived regardless of explicit saves.
- **Fixture test suite** for the parser/CLI: malformed checklists, mixed
  markers, missing sections, multi-branch state, empty/echo edge cases.

## 11. Migration from current plugin

- Rename plugin namespace → `session-manager`.
- Remove: continuous Stop-hook extraction; auto session JSON read-modify-write.
- Replace: `start-project`/`close-project` → `track`/`close`; `note` folds into
  `save`; `history`/`search-knowledge` absorbed by dashboard + skill auto-consult.
- Keep & adapt: `setup`, `dashboard`, `knowledge-index.json`, takeaway flow,
  repo-slug resolution, transcript discovery utilities.
- Existing per-session JSON snapshots: one-time importer optional; not required
  (old data can remain readable in the Sessions tab).

## 12. Risks & open questions

- **Namespace rename breaks existing installs.** Acceptable mid-pivot; note in
  release. Confirm marketplace slug handling.
- **Normalization fidelity:** mapping arbitrary skill output to the standard
  format may lose structure for unusual PRDs. Mitigation: always snapshot the
  raw document alongside the normalized one.
- **`.gitignore` mutation:** `track` edits the repo's `.gitignore`; must be
  idempotent and only touch a clearly-marked block.
- **Decision extraction quality:** imperfect, but the raw transcript is archived,
  so misses are recoverable.

## 13. Build sequence (for the implementation plan)

Tracer-bullet order, each slice independently testable:
1. CLI core + fixture tests (`parse-tasks`, `set-task`, `checkpoint-write`,
   `resume-context`) — no commands yet.
2. In-repo working-copy format + `.gitignore` handling + `mirror`.
3. `track` and `save` commands end-to-end on one branch.
4. Per-branch state + central `meta.json` + `rebuild`.
5. `resume` + `close`.
6. Hooks: SessionStart reminder + SessionEnd backstop.
7. Dashboard PRD view.
8. Namespace rename + migration cleanup + docs.
