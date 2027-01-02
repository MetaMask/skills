---
name: guardrail
description: >-
  Turn a correction into a deterministic check in the same pull request: a type,
  lint rule or test, shown failing on the original mistake. Use when a review
  comment or correction should not recur ("add a lint rule for this", "make sure
  this can't happen again").
maturity: experimental
---

# Guardrail

A correction on a pull request, from a reviewer or from the user, becomes a check that fails when the mistake comes back, committed to that pull request.

Prefer deterministic code (a design or type change, a lint rule, a test) over verification (a runtime check, a formal proof), and either over prose (a rule, a skill, an agent instruction). Prose asks the next author to remember. A check does not.

## When to use

- A review comment or a correction from the user names a mistake that should not recur.
- Out of scope: a correction only a reader can judge, such as a name or a design preference.

## Prerequisites

- The repository's type check, linter and tests run locally, so the check can be run on the mistake and on the fix.
- Push access to the pull request's branch. Without it, step 7 proposes the check as a review suggestion.
- For type-level checks: `mms-derive-types` and `mms-tsc-blindspots`.

## Workflow

### 1. State the rule

Write the correction as one property of the code that a program can decide: "no component calls `fetch` directly", not "don't do what I did in `profile.tsx`". If no program can decide it, say so and stop.

### 2. Count what already breaks it

Search the repository for the same mistake and give the search. Fix those in this pull request where that stays within the pull request's scope. Otherwise the check starts from a recorded baseline or covers changed files only, and the report says which.

### 3. Look for a check that already exists

A compiler flag, an installed lint rule that is off, or a test one case short. Configure it before writing a new one.

### 4. Take the first that catches the whole rule

1. A design or type change that makes the mistake impossible to write, also for code that never uses the new type.
2. A lint rule, existing or custom.
3. A test that drives every instance, including ones a later pull request adds.
4. A script CI runs, such as a schema, manifest or file-layout check.
5. Verification: a runtime check that a CI test drives, or a formal proof CI reruns on the code, for a rule that must hold on every run.

Choose a later one only with the reason the earlier ones cannot catch the mistake.

### 5. Show it fail

Run the check on the original mistake (the commit before the fix, or the mistake put back) and confirm it fails with a message that says what to do instead. Run it on the fix and confirm it passes. Then try one variant (an alias, a re-export, `any`, another folder, new code written without the new type or helper) and record what gets past.

### 6. Confirm it runs

Name the CI job and command that will execute it on every pull request, and for a runtime check the test that drives its code path. Confirm its globs and config include the files the rule is about, and new files added in those places.

### 7. Commit to the same pull request

Commit the check separately from the fix, and say in the description that it can fail later pull requests. On a pull request you may not push to, propose it as a review suggestion. If the pull request is already merged, say so and ask before opening another.

## Report

```
Rule: {the property}
Check: {design or type | lint | test | script | runtime | proof}, {file}
On the mistake: {the failing output line}
On the fix: {the passing result}
Runs in: {CI job and command on every pull request}
Gets past it: {the variant not caught, or the variant tried}
Existing violations: {N} fixed, {M} baselined | changed files only
```

With no check possible, report `No deterministic check: {why}`. A comment, an instruction, or a check that an ordinary change by a contributor who never heard of it gets past is never reported as a guardrail.

## Examples

```
User: "Don't call fetch directly in components; the API client adds the auth header."
Agent:
Rule: no file under the components folder calls the global fetch.
Check: lint, no-restricted-globals on fetch for that folder, plus no-restricted-properties on window.fetch, in the ESLint config.
On the mistake: Unexpected use of 'fetch'. Use the API client, which adds the auth header.
On the fix: 0 problems.
Runs in: the CI lint job, `yarn lint`.
Gets past it: globalThis.fetch.
Existing violations: 1 fixed, 0 baselined.
```

## Troubleshooting

**Problem:** The check passes on the original mistake.

**Solution:** It does not reach that file, or does not match that form of the mistake. Run it on that file alone, then read the config's globs, overrides and ignore patterns before changing the rule.

**Problem:** Existing violations are too many to fix within the pull request's scope.

**Solution:** Start from a baseline (a lint suppressions file, or an allowlist in the test) or cover changed files only, and record which under Existing violations.

## Security considerations

- Commits only to the pull request under review, and pushes nothing it was not asked to. On a pull request you may not push to, it proposes the check as a review suggestion.
- A custom lint rule or CI script runs in CI and on every contributor's machine. A new dependency it needs goes through `mms-supply-chain-audit`.
