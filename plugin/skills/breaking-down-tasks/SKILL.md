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
If `$ROOT/.session-manager/<slug>/` does not exist (the PRD has not been authored
yet), stop and ask the user to run `authoring-a-prd` first — do not create task
files for a non-existent PRD.

## Format contract (load-bearing)

The session-manager tracker parses progress from these task files. You MUST:
- Use the headings and order in `references/task-template.md` (relative to this skill's directory).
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
