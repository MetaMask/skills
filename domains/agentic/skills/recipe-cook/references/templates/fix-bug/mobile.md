---
platforms: [mobile, ios, android]
description: Mobile fix-bug checklist with runtime proof.
postRunDebrief: true
---

# Mobile fix-bug checklist

Read and apply `.agents/skills/mms-recipe-cook/references/proof-rules.md` after marking step 1, before the first gate it governs. Use its matching flow/platform rules at every gate.

## Artifact-only runs
Only a task brief or operator policy in the task inputs that explicitly forbids local commits (no-commit) or live app or account sessions (no-live) changes the steps below. Quote it under `## Run policy` in TASK.md at step 2. Never infer either mode; every other run follows each step exactly as written.
- No-commit: commit nothing. Where a step commits, instead run `git add -N` on new files, write `git diff --binary <base>` to `artifacts/candidate.patch`, record its sha256 in TASK.md and confirm `git apply --reverse --check artifacts/candidate.patch` passes. The candidate is base HEAD plus that patch; refresh it after every later source change.
- No-live: never write `artifacts/recipe-baseline.json`, `artifacts/recipe-baseline-run`, `artifacts/recipe.json`, `artifacts/recipe-runs` or `artifacts/evidence-manifest.json`, and never place a stand-in at those paths. Prove the fix with a component or integration test that fails on base (before), passes on the fix (after) and checks the unaffected case (negative); retain commands, exit codes and output excerpts in `artifacts/component-proof.md`.
- No-live labels: mark every claim `synthetic/component-level` or `live-app`. Each live-app claim stays UNTESTABLE with `live gap: <policy>`, listed under `## Coverage gaps` in TASK.md and in the final report. Steps 3, 4 and 9 do only what the policy allows and record the rest as a live gap.
- No-live finish: step 10 cannot be marked without its live file. Do steps 13, 14, 15, 17 and 20 and write `artifacts/pr-description.md` and `artifacts/learnings.md` without marking them, then settle with `<task>/mark blocked --reason "no-live policy: <quote>; artifact-only proof retained"`. That stop is the run's outcome, not a failure to repair; never resume toward live proof.

## Setup
- [ ] 1. Confirm the checklist handoff
  Read `<task>/inputs/handoff.json` and confirm its checklist path is this CHECKLIST.md; never rewrite it. Mark this step before doing anything else.
- [ ] 2. Capture the ACs and bind the recorded harness
  Record the summary and ACs in TASK.md, verify tooling with `.agents/skills/mms-recipe-cook/scripts/init-template --resume-task-dir <task>` and read its recorded `mm-harness help --json`.
  Mark this step before any source investigation. Investigate only this checkout and the reference checkouts listed in the task inputs; never search the host for an existing fix.
  If tooling verification fails, stop with that cause; never resolve a replacement for this task.
- [ ] 3. Pass the sandbox ready gate
  Follow `/mms-recipe-harness`: doctor/status/launch/verify for this checkout only; the simulator/device app must be running.
  Require `artifacts/sandbox.json` with `ready: true`; a fresh record from this task's preparation is enough (`.agents/skills/mms-recipe-cook/scripts/prepare-sandbox <task> --platform mobile` writes it).
- [ ] 4. Discover loaded harness recipes, actions and test accounts
  Run `mm-harness run --list --json` (and `mm-harness run <name> --describe --json` on matches) to find composable library openers to invoke via `action: "call"` before writing raw setup steps.
  Run `mm-harness actions <query> --json` and `mm-harness actions --action <name>` (including built-in workflow nodes: `call`, `assert_output`, `switch`, `end`) to inspect schemas and use domain `read_*` / state actions instead of grepping app UI/DOM.
  Run `mm-harness help` and `mm-harness fixtures balances` to pick fixture accounts by intent instead of probing live RPCs.
  Record the selected library recipe(s)/action(s) (or why none fit) before drafting.
- [ ] 5. Create the local task branch
  Create or switch to `<ticket>-<flow>-<slug>-hhmm` before product edits. Do not open a PR.

## Reproduce
- [ ] 6. Build the AC matrix
  Ticket reference screenshots/recordings make an AC visual (rules: proof-rules.md, Plan and baseline).
- [ ] 7. Record the target and rationale
  Target iOS, Android or both and record why (rules: proof-rules.md, Plan and baseline).
  Mark ACs reachable only on an unavailable platform `UNTESTABLE: wrong platform`; never claim them later.
- [ ] 8. Plan the baseline proof and apply the Mainnet policy
  Plan the expected buggy evidence and each AC's state (rules: proof-rules.md, Bug fixing).
  An AC you cannot reach live (a failure you cannot trigger, a post-release metric) is recorded now as UNTESTABLE with its reason or as proof mode review; never leave it for the gate.
  Apply Cook's Mainnet rule in `.agents/skills/mms-recipe-cook/SKILL.md`.
- [ ] 9. Add and commit the reproduction marker
  Add `Logger.log('[<ticket>] BUG_MARKER: <condition>')` at the bug condition and observe it in `metro.log`.
  Commit it alone as `debug(<ticket>): add reproduction marker`. Retain the SHA and log excerpt.
  No-commit (see Artifact-only runs): keep the marker uncommitted and retain its diff hunk instead of the SHA.
- [ ] 10. Draft the baseline recipe in reuse order [PROOF: artifacts/recipe-baseline.json]
  Draft `artifacts/recipe-baseline.json` asserting buggy real-app behavior and require `--plan` PASS (rules: proof-rules.md, Bug fixing).
  App recipe only; tests come in Validate (rules: proof-rules.md, Plan and baseline).
- [ ] 11. Run the recorded baseline and inspect visuals [PROOF: artifacts/recipe-baseline-run]
  Run it into `<task>/artifacts/recipe-baseline-run` with `--record-video=full-run --json`.
  Read every visual PNG (rules: proof-rules.md, UI evidence).
  Once marked, never delete or overwrite `artifacts/recipe-baseline-run`; if the baseline recipe must change, run it into `artifacts/recipe-baseline-run-2` (then `-3`) and record why in TASK.md.
- [ ] 12. Exit early if already fixed or not reproduced [OPTIONAL: the bug still reproduces]
  If the baseline reproduced the bug, skip this step now with `--skip "bug reproduces"`. Otherwise mark it on this path; never skip it.
  Write `artifacts/no-change-report.md` and `artifacts/learnings.md`, then follow Cook's Finish before `<task>/mark no-change --reason "..."` (rules: proof-rules.md, Bug fixing).
  Add `--already-fixed` to the terminal mark when this branch already fixes it.
- [ ] 13. Record the root cause
  In TASK.md `## Root Cause`, confirm file:line from the marker, `metro.log` and code path.
  If the ticket wording has two readings, name both and pick the one its screenshot or ACs confirm; list the callers of the code you change and the states it can be in (disabled, loading, error, empty, flag on/off), marking which ones the fix covers.
  If the root cause is in a shared package (`@metamask/perps-controller` or another Core package), stop with `<task>/mark blocked --reason "..."` naming the Core fix; never work around it in this client.
  With `inputs/plan.md`, apply proof-rules.md, Supplied plan.

## Fix
- [ ] 14. Make the minimal AC-mapped fix
  Do not edit product source until step 11 is marked (apart from the step 9 marker). No unrelated refactoring; locator `testID` additions are allowed (rules: proof-rules.md, Implementation and checks).
- [ ] 15. Write regression tests
  Follow `/mms-mobile-testing` (rules: proof-rules.md, Tests).

## Validate
- [ ] 16. Write the fixed-behavior after recipe and plan it [PROOF: artifacts/recipe.json]
  Write `artifacts/recipe.json`: it keeps the baseline nodes, asserts fixed values, passes `--plan` and fails with the fix reverted (rules: proof-rules.md, Bug fixing).
- [ ] 17. Freeze the clean candidate
  Restore the fix after the revert check. Commit only the marker removal as `chore(<ticket>): remove reproduction marker`, separately from the fix.
  Commit the fix and regression tests locally. Verify the checkout is clean and record full HEAD in TASK.md as the candidate for final CI and after evidence. Do not push.
  No-commit: remove the marker, confirm `artifacts/candidate.patch` has no `BUG_MARKER` line, and record base HEAD plus the patch sha256 as the candidate; in steps 18 to 21, that pair stands in for the clean HEAD and `dirty: false`.
- [ ] 18. Changed-file CI [DETERMINISTIC: ci.local_check]
  Call `<task>/mark 18` on the clean candidate; the engine runs the frozen check. If a correction is needed, commit it, record the replacement clean HEAD, and repeat this mark. Do not launch validation commands.
- [ ] 19. Run the recorded after recipe and pass the evidence gate [PROOF: artifacts/recipe-runs]
  On the clean candidate, run `mm-harness call app.lifecycle command=restart`, then `<task>/mm-harness run <task>/artifacts/recipe.json --record-video=full-run --json` (rules: proof-rules.md, Mobile runtime).
  After captures must differ from `before-...` as the bug-to-fix claim describes; read every PNG (rules: proof-rules.md, UI evidence).

## Review
- [ ] 20. Self-review the full diff
  Run `/mms-review-pr non-interactive` on this checkout (rules: proof-rules.md, Self-review).
  Include committed, staged, unstaged and untracked changes; record base, head, working-tree state, findings and skipped areas in `artifacts/review.md`.
  If findings require a source or test change, commit the correction locally and record the replacement clean HEAD before refreshing its receipts.
- [ ] 21. Verify the candidate CI and selected evidence [PROOF: artifacts/evidence-manifest.json]
  Read the step 18 deterministic receipt and verify it covers the clean candidate's inputs. Repeat its mark if stale.
  Read the selected after attempt's product provenance and require `git_ref` equal to the clean candidate and `dirty: false`. Rerun the after proof in a fresh attempt if the binding is stale or proven behavior changed; otherwise record why no rerun is needed.
  Write `artifacts/evidence-manifest.json` with `before_after_pairs` (rules: proof-rules.md, Coverage and finish). Verify the before evidence uses an accepted baseline and each selected media path matches its retained receipt and the mirrored hash when available. Record the missing or mismatched binding and resolve it before review.
- [ ] 22. Record coverage and per-AC acceptance verdicts
  Write `artifacts/recipe-coverage.md`, checked against the selected attempt's `trace.json` under `artifacts/recipe-runs/`, and build `artifacts/recipe-quality.json` (rules: proof-rules.md, Coverage and finish).
  Map every clause of every registered AC to an executed proof node and its retained evidence, or record an explicit gap with the reason. Keep pending visual judgment distinct from missing runtime proof.
  List ACs with `.agents/skills/mms-recipe-cook/scripts/acceptance-cli <task> list`, then render coverage with `.agents/skills/mms-recipe-cook/scripts/acceptance-cli <task> render`. Never write verdicts.
- [ ] 23. Run the domain review
  Start only after the candidate, receipts and AC map in steps 21–22 agree.
  Read domain D from `<task>/inputs/handoff.json`; with no domain or review skill, record the N/A line in `artifacts/review.md` (rules: team-libraries.md, Dev and fix-bug domain review).
  Otherwise reuse the child on resume or register it once: `<task>/mark sub start <D>-review --step 23 --from .agents/skills/mms-<D>-review-pr/SKILL.md`.
  Work one row at a time with `<task>/mark sub <D>-review <criterion-number>` (never batch-mark rows in a loop); close it with `<task>/mark sub <D>-review complete --report artifacts/review.md`. When commits are forbidden, capture the uncommitted working tree with `git stash create` and pass `<base>..<sha>`.

## Finish
- [ ] 24. Render the PR body, retain artifacts and complete
  Write `artifacts/pr-description.md` with the root cause and marker SHA/log excerpt, run `mm-harness pr-body render <task> --out <task>/artifacts/pr-body.md --json` and read that file.
  Write `artifacts/learnings.md` (rules: proof-rules.md, Coverage and finish). If review changes the candidate or selected proof, refresh steps 21–22, identify the changed review inputs, and send the revised inputs through the applicable review path before completion.
  Format `artifacts/learnings.md` in Learnings v1: first line `# Learnings v1`, then `- None` when there is none, or one entry per failure in this run likely to recur (`- <kind>: <one-line lesson>` with two-space-indented fields; kinds: `add`, `edit`, or `retire` for a review rule with `evidence`, `family`/`examined`, and `confirmation`; `recipe-broken` or `recipe-missing` for a recipe; `workflow` for a template, tool, or setup step).
  Finish with `<task>/mark complete --mark-last`.
