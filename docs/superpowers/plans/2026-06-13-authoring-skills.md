# Bundled Authoring Skills Implementation Plan (Plan 3 of the PRD-tracking pivot)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Vendor two self-contained authoring skills into the plugin — `authoring-a-prd` and `breaking-down-tasks` (adapted from the user's `prd-time`/`task-time`) — that emit PRDs and task files in the exact format the Plan 1 parser counts, with canonical templates and a format-contract test that fails if the templates and the parser ever drift apart.

**Architecture:** Two skill directories under `plugin/skills/`, each a `SKILL.md` prompt plus a `references/` template that is BOTH the instruction the skill follows AND the fixture the contract test parses. Skills are markdown (prompts, not code); Claude Code auto-discovers them from `plugin/skills/`. The single new piece of executable code is one test (`format-contract.test.js`) that loads the templates and asserts the parser reads them as intended.

**Tech Stack:** Markdown skills + Node.js built-in `node:test`/`node:assert` for the contract test. No npm dependencies. Reuses Plan 1's `parseTaskFile`/`parseTasksDir`.

**Scope:** Implements the "Bundled authoring skills" subsection of spec §6 and the format-drift mitigation in §12. It does NOT implement the `/track` command that invokes these skills (Plan 4), registration/mirror wiring beyond what the skills do to create the in-repo working copy, or per-branch aggregation. The skills create the in-repo working copy at `.session-manager/<slug>/`; central registration is Plan 4's job.

**Prerequisite:** Plans 1–2 committed on this branch. Verify: `cd plugin && npm test` shows 60 passing.

---

## Format contract (the heart of this plan)

The Plan 1 parser (`tasks.js`) counts checkboxes ONLY under `## Acceptance Criteria` and `## Steps` (its `COUNTED_SECTIONS`). The task template therefore puts progress checkboxes under exactly those two headings, and puts non-progress checkboxes (sanity/test-quality) under other headings so they are excluded. The contract test parses the template and asserts the counted total matches only the AC+Steps boxes — so any future edit that renames a heading or changes `COUNTED_SECTIONS` breaks the build.

The PRD template uses the fixed section set from spec §5.4 (Problem, Solution, Acceptance Criteria, Architecture Decisions, Interface Contracts, Testing Decisions, Risks & Open Questions, Out of Scope). Its acceptance criteria are a numbered list (not checkboxes) — the PRD is the "why/what", the task files carry the trackable checkboxes.

## File map

- `plugin/skills/authoring-a-prd/SKILL.md`
- `plugin/skills/authoring-a-prd/references/prd-template.md`
- `plugin/skills/breaking-down-tasks/SKILL.md`
- `plugin/skills/breaking-down-tasks/references/task-template.md`
- `plugin/scripts/core/format-contract.test.js` (new test; loads the two templates)

Skills are auto-discovered — no manifest/plugin.json change needed (the plugin already ships a `skills/` directory).

---

## Task 1: PRD template

**Files:**
- Create: `plugin/skills/authoring-a-prd/references/prd-template.md`

- [ ] **Step 1: Write the template file**

```markdown
# <PRD Title>

> Authored by session-manager `authoring-a-prd`. Section headings below are a
> fixed contract — do not rename or remove them. Fill each section; keep the
> Acceptance Criteria as a numbered list (the task files carry the checkboxes).

## Problem Statement

The problem the user is facing, from the user's perspective.

## Solution

The solution to the problem, from the user's perspective.

## Acceptance Criteria

1. Concrete, testable condition that defines "done".
2. Each criterion is independently verifiable — it passes or it doesn't.

## Architecture Decisions

Patterns chosen, key boundaries/topology, and the tradeoffs behind each. Reference
any architecture-knowledge skills or repo conventions that informed them.

## Interface Contracts

APIs, schemas, and module interfaces with expected behavior. Do NOT include
specific file paths or code snippets — they go stale.

## Testing Decisions

What good tests look like here (test behavior, not implementation), which modules
will be tested, and prior art for the tests in this codebase.

## Risks & Open Questions

Unresolved items and identified risks with severity, including anything surfaced
during questioning that remains open.

## Out of Scope

What this PRD explicitly does not cover.
```

- [ ] **Step 2: Commit**

```bash
git add plugin/skills/authoring-a-prd/references/prd-template.md
git commit -m "feat(skills): canonical PRD format template"
```

---

## Task 2: Task-file template

**Files:**
- Create: `plugin/skills/breaking-down-tasks/references/task-template.md`

The progress checkboxes live under `## Acceptance Criteria` and `## Steps` (the parser's counted sections). Sanity and test-quality checkboxes live under other headings so they do not inflate progress.

- [ ] **Step 1: Write the template file**

```markdown
# Task <NN>: <Title>

**PRD:** prd.md

> Headings `## Acceptance Criteria` and `## Steps` and the `- [ ]` / `- [x]`
> checkbox syntax are a fixed contract — the session-manager parser counts ONLY
> the boxes under those two headings as progress. Do not rename them. Boxes under
> other headings (Sanity Checks, Quick Test Quality Check) are intentionally not
> counted.

## Objective

What this task accomplishes, in 1–2 sentences.

## Acceptance Criteria

- [ ] Criterion relevant to this task, extracted from the PRD.

## Steps

Mark each step done as soon as it is completed.

- [ ] First step.
- [ ] Second step.

## Sanity Checks

- [ ] Code compiles / lints without errors.
- [ ] All existing tests still pass.

## Quick Test Quality Check

- [ ] Tests assert on behavior (outputs, side effects), not implementation details.
- [ ] At least one edge case or error path is covered, not just the happy path.
```

- [ ] **Step 2: Commit**

```bash
git add plugin/skills/breaking-down-tasks/references/task-template.md
git commit -m "feat(skills): canonical task-file format template"
```

---

## Task 3: Format-contract test

**Files:**
- Create: `plugin/scripts/core/format-contract.test.js`

Proves the templates and the parser agree. If a heading is renamed in the template, or `COUNTED_SECTIONS` changes in `tasks.js`, this test fails.

- [ ] **Step 1: Write the failing test**

```javascript
// plugin/scripts/core/format-contract.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseTaskFile } = require('./tasks');

const SKILLS = path.join(__dirname, '..', '..', 'skills');
const TASK_TEMPLATE = path.join(SKILLS, 'breaking-down-tasks', 'references', 'task-template.md');
const PRD_TEMPLATE = path.join(SKILLS, 'authoring-a-prd', 'references', 'prd-template.md');

test('task template exists and is parseable by the counted-section parser', () => {
  const content = fs.readFileSync(TASK_TEMPLATE, 'utf8');
  const parsed = parseTaskFile(content);
  // 1 box under Acceptance Criteria + 2 under Steps = 3 counted; none done.
  assert.equal(parsed.total, 3);
  assert.equal(parsed.done, 0);
});

test('task template does NOT count Sanity / Quick Test Quality boxes as progress', () => {
  const content = fs.readFileSync(TASK_TEMPLATE, 'utf8');
  const parsed = parseTaskFile(content);
  const sections = new Set(parsed.items.map((it) => it.section));
  assert.deepEqual([...sections].sort(), ['Acceptance Criteria', 'Steps']);
  // The template has 4 non-counted boxes (2 Sanity + 2 Quick Test Quality);
  // if any were counted, total would exceed 3.
  assert.equal(parsed.total, 3);
});

test('PRD template carries the fixed section set', () => {
  const content = fs.readFileSync(PRD_TEMPLATE, 'utf8');
  for (const heading of [
    '## Problem Statement',
    '## Solution',
    '## Acceptance Criteria',
    '## Architecture Decisions',
    '## Interface Contracts',
    '## Testing Decisions',
    '## Risks & Open Questions',
    '## Out of Scope',
  ]) {
    assert.ok(content.includes(heading), `PRD template must contain "${heading}"`);
  }
});
```

- [ ] **Step 2: Run test to verify it fails (then passes)**

Run: `node --test plugin/scripts/core/format-contract.test.js`
Expected: If Tasks 1–2 are done, this should PASS immediately (the templates exist). To honor red-green, temporarily confirm it FAILS when a template is missing by renaming one, e.g.:
```bash
mv plugin/skills/breaking-down-tasks/references/task-template.md /tmp/tt.md
node --test plugin/scripts/core/format-contract.test.js   # FAIL: ENOENT
mv /tmp/tt.md plugin/skills/breaking-down-tasks/references/task-template.md
```
Then re-run and confirm PASS (3 tests).

- [ ] **Step 3: Commit**

```bash
git add plugin/scripts/core/format-contract.test.js
git commit -m "test(skills): format-contract test linking templates to the parser"
```

---

## Task 4: `authoring-a-prd` skill

**Files:**
- Create: `plugin/skills/authoring-a-prd/SKILL.md`

Self-contained adaptation of `prd-time`: any external skills (`question-time`, architecture-knowledge) are referenced as OPTIONAL, with inline fallback behavior, so the skill works even if they are not installed.

- [ ] **Step 1: Write the skill file**

````markdown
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
- `references/prd-template.md` — the required section format (sibling of this file).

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
````

- [ ] **Step 2: Verify the contract test still passes**

Run: `cd plugin && npm test`
Expected: PASS, including the format-contract tests (the skill references the same template the test parses).

- [ ] **Step 3: Commit**

```bash
git add plugin/skills/authoring-a-prd/SKILL.md
git commit -m "feat(skills): self-contained authoring-a-prd skill"
```

---

## Task 5: `breaking-down-tasks` skill

**Files:**
- Create: `plugin/skills/breaking-down-tasks/SKILL.md`

Self-contained adaptation of `task-time`, writing task files into the same
`.session-manager/<slug>/` directory using `references/task-template.md`.

- [ ] **Step 1: Write the skill file**

````markdown
---
name: breaking-down-tasks
description: Split a session-manager PRD into independent, parallelizable task files (task-NN-*.md) with trackable checkboxes, written next to the PRD in .session-manager/<slug>/. Self-contained. Use after authoring a PRD, or when invoked by /session-manager:track.
---

# Breaking Down Tasks

Split a PRD into independent task files that can be executed in parallel, each
following `references/task-template.md`. Write them next to the PRD in
`.session-manager/<prd-slug>/`.

## Core principle

**One task file = one independent unit of work.** Concurrent task files must not
write the same source file or change contracts other tasks depend on. Dependent
steps belong in the SAME file. The only task that depends on all others is the
final reconciliation task.

## Input

The PRD at `.session-manager/<prd-slug>/prd.md`. If the slug is ambiguous (several
PRD dirs exist), ask the user which PRD to break down. `$ROOT` =
`git rev-parse --show-toplevel`; the PRD dir is `$ROOT/.session-manager/<slug>/`.

## Format contract (load-bearing)

The session-manager tracker parses progress from these task files. You MUST:
- Use the headings and order in `references/task-template.md`.
- Put trackable items only under `## Acceptance Criteria` and `## Steps`, as
  `- [ ]` (open) / `- [x]` (done) checkboxes. The parser counts ONLY those two
  sections. Sanity / Quick Test Quality boxes are intentionally not counted.

## Process

1. **Analyze the PRD.** Identify independent units of work (prefer vertical
   slices — a thin complete path through the layers one capability touches).
   Group dependent steps into one file.
2. **Validate independence:** no two concurrent tasks write the same file; no task
   changes a contract another depends on; each task's scope is one sentence.
3. **Decide TDD per task.** Use TDD when the task has clear input/output behavior
   and tests can be written first without being trivial. Do not force TDD for
   config, wiring, UI layout, or migrations.
4. **Extract acceptance criteria** from the PRD and distribute the relevant ones
   into each task's `## Acceptance Criteria`.
5. **Write task files** to `$ROOT/.session-manager/<slug>/task-<NN>-<short-name>.md`,
   numbered from 01, each following `references/task-template.md`.
6. **Write the final reconciliation task** as the last numbered file: re-read the
   PRD, verify every acceptance criterion across all tasks, run the full test
   suite, check cross-module consistency, and report drift/coverage gaps.

## Report

List every task file written (paths) and a one-line summary of each. If invoked by
`/session-manager:track`, let track continue to registration.
````

- [ ] **Step 2: Verify the suite still passes**

Run: `cd plugin && npm test`
Expected: PASS (the new skill does not change any parsed behavior; the contract test stays green).

- [ ] **Step 3: Commit**

```bash
git add plugin/skills/breaking-down-tasks/SKILL.md
git commit -m "feat(skills): self-contained breaking-down-tasks skill"
```

---

## Task 6: Full-suite green

**Files:** none (verification)

- [ ] **Step 1: Run the full suite**

Run: `cd plugin && npm test`
Expected: PASS — the prior 60 tests plus the 3 new format-contract tests = 63, `# fail 0`.

- [ ] **Step 2: Confirm skills are well-formed**

Verify each new `SKILL.md` has YAML frontmatter with `name` and `description`, and that `name` matches its directory:
```bash
head -5 plugin/skills/authoring-a-prd/SKILL.md
head -5 plugin/skills/breaking-down-tasks/SKILL.md
```
Expected: frontmatter with `name: authoring-a-prd` and `name: breaking-down-tasks` respectively.

- [ ] **Step 3: No commit needed** (all work committed per task).

---

## Self-Review

**Spec coverage (§6 Bundled authoring skills + §12 format-drift mitigation):**
- `authoring-a-prd` skill, self-contained, optional external deps → Task 4. ✓
- `breaking-down-tasks` skill, self-contained → Task 5. ✓
- Writes to `.session-manager/<slug>/` standard path → Tasks 4 & 5 (Step 2/Process). ✓
- Canonical PRD format (spec §5.4 section set) → Task 1. ✓
- Canonical task format (counted AC+Steps checkboxes) → Task 2. ✓
- Format-drift guard via shared fixtures used as both template and parser test → Task 3. ✓
- Central registration / `mirror` wiring → **deferred to Plan 4** (skills create the in-repo copy; track registers). ✓ (intentional gap)

**Placeholder scan:** The `<PRD Title>`, `<NN>`, `<Title>`, `<slug>` tokens are intentional template placeholders inside skill/template content (filled by the agent at authoring time), not plan placeholders — every plan STEP has complete, final content. No TBD/TODO in the plan itself. ✓

**Type/name consistency:** The skills invoke only existing CLI subcommands from Plans 1–2 (`node "$SM" slugify`, `node "$SM" ensure-gitignore`) — both confirmed implemented in Plan 2 Task 7. The contract test imports `parseTaskFile` from `./tasks` (Plan 1, exported) and reads template paths relative to `__dirname` (`../../skills/...`), which resolves from `plugin/scripts/core/` to `plugin/skills/...` correctly. Template heading set in Task 1 matches the `assert.ok(content.includes(...))` list in Task 3. Task template's counted boxes (1 AC + 2 Steps = 3) match the `parsed.total === 3` assertion in Task 3. ✓
