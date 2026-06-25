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
