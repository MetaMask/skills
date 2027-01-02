---
platforms: [mobile, ios, android]
description: Mobile fix-bug checklist with runtime proof.
postRunDebrief: true
---

# Mobile fix-bug checklist

Read and apply `.agents/skills/mms-recipe-cook/references/proof-rules-mobile.md` using the `Read` tool (not `cat`) after marking step 1, before the first gate it governs. Use its matching flow/platform rules at every gate.
Mark each finished step in the same shell command as the next step's first action: `<task>/mark N && <next command>`. Never mark a step before it is finished.

## Setup
- [ ] 1. Confirm the checklist handoff
  Read `<task>/inputs/handoff.json` and confirm its checklist path is this CHECKLIST.md; never rewrite it. Mark this step before doing anything else.
- [ ] 2. Capture the ACs and bind the recorded harness [PROOF: artifacts/recipe-acs.md]
  Append the summary and ACs to TASK.md, one list item per AC under `## Recipe ACs`, with the file-edit tool (a failed shell heredoc loses them unnoticed).
  Run `.agents/skills/mms-recipe-cook/scripts/record-acs.mjs <task>`: it refuses a missing or empty section, else writes `artifacts/recipe-acs.md`. Check that it printed every AC, and plan around any `NO REVIEWER:` notice.
  Verify tooling with `.agents/skills/mms-recipe-cook/scripts/init-template --resume-task-dir <task>` and read its recorded `mm-harness help --json`.
  Mark this step before any source investigation. Investigate only this checkout, plus the reference checkouts listed in the task inputs unless this is an isolated or blind eval task; never search the host for an existing fix.
  If tooling verification fails, stop with that cause; never resolve a replacement for this task.
- [ ] 3. Pass the sandbox ready gate
  Run `.agents/skills/mms-recipe-cook/scripts/prepare-sandbox <task> --platform mobile`, unless this task already has a fresh `artifacts/sandbox.json`. Do it after step 2 is marked; a cold start can take 5 to 10 minutes.
  It covers `/mms-recipe-harness` doctor/status/launch/verify for this checkout only; the simulator/device app must be running.
  Require `artifacts/sandbox.json` with `ready: true`.
- [ ] 4. Discover loaded harness recipes, actions and test accounts
  Run `mm-harness run --list --json` (and `mm-harness run <name> --describe --json` on matches) to find composable library openers to invoke via `action: "call"` before writing raw setup steps.
  Run `mm-harness actions <query> --json` and `mm-harness actions --action <name>` (including built-in workflow nodes: `call`, `assert_output`, `switch`, `end`) to inspect schemas and use domain `read_*` / state actions instead of grepping app UI/DOM.
  Run `mm-harness help` and `mm-harness fixtures balances` to pick fixture accounts by intent instead of probing live RPCs.
  Record the selected library recipe(s)/action(s) (or why none fit) before drafting.
  Do not read harness source (`dist/`, `packages/`, `library/actions/`), here or while drafting. Use `mm-harness actions --action <name>`, the harness's `docs/RECIPES.md`, `--plan` or one live call; after two failed tries, note the gap in `artifacts/learnings.md` and pick a simpler assertion (rules: proof-rules-mobile.md, Stay out of harness source).
- [ ] 5. Create the local task branch
  Create or switch to `<ticket>-<flow>-<slug>-hhmm` before product edits. Do not open a PR.
  Never add `Co-Authored-By` or other AI attribution to a commit, even when the agent's defaults say to.

## Reproduce
- [ ] 6. Build the AC matrix
  Ticket reference screenshots/recordings make an AC visual (rules: proof-rules-mobile.md, Plan and baseline).
- [ ] 7. Record the target and rationale
  Target iOS, Android or both and record why (rules: proof-rules-mobile.md, Plan and baseline).
  Mark ACs reachable only on an unavailable platform `UNTESTABLE: wrong platform`; never claim them later.
- [ ] 8. Plan the baseline proof and apply the Mainnet policy
  Plan the expected buggy evidence and each AC's state (rules: proof-rules-mobile.md, Bug fixing).
  An AC you cannot reach live (a failure you cannot trigger, a post-release metric) is recorded now as UNTESTABLE with its reason or as proof mode review; never leave it for the gate.
  Apply Cook's Mainnet rule in `.agents/skills/mms-recipe-cook/SKILL.md`.
- [ ] 9. Add and commit the reproduction marker
  When commits are authorized, add `Logger.log('[<ticket>] BUG_MARKER: <condition>')` at the bug condition, observe it in `metro.log`, commit it alone as `debug(<ticket>): add reproduction marker`, and retain the SHA and log excerpt.
  When commits are forbidden (no-commit / skill-only runs), do not commit it and never leave an uncommitted marker in the working tree for step 11: either observe and retain the marker log excerpt and revert/remove the uncommitted marker before step 11 so before-captures record clean `dirty: false` provenance, or, when the bug visibly reproduces on-screen with unambiguous native/UI proof, capture clean `dirty: false` baseline evidence without leaving an uncommitted marker in the working tree (rules: proof-rules-mobile.md, Bug fixing).
- [ ] 10. Draft the baseline recipe in reuse order [PROOF: artifacts/recipe-baseline.json]
  Settle syntax and proof questions as in proof-rules-mobile.md, Stay out of harness source.
  Draft `artifacts/recipe-baseline.json` asserting buggy real-app behavior and require `--plan` PASS (rules: proof-rules-mobile.md, Bug fixing).
  Give every non-terminal node an `intent` that states what the user sees or gets. `--plan` rejects one that repeats the action, node ID or selector, or opens with the mechanic, such as "Press" or "Wait" (`workflow.invalid_intent`). Good: `{ "action": "ui.press", "test_id": "order-type-limit", "intent": "Let the trader choose a Limit price", "next": "ac1-limit" }`.
  App recipe only; tests come in Validate (rules: proof-rules-mobile.md, Plan and baseline).
  A `ui.wait_for` proves an AC only after an earlier input action such as `ui.press`; before mm-harness 0.107.1, navigation does not count and `--plan` does not catch it (rules: proof-rules-mobile.md, `ui.wait_for` needs an earlier input).
- [ ] 11. Run the recorded baseline and inspect visuals [PROOF: artifacts/recipe-baseline-run]
  Before running, confirm the working tree is clean so baseline captures record `dirty: false` provenance (when commits are forbidden, revert any step 9 marker first rather than leaving an uncommitted marker in the tree; rules: proof-rules-mobile.md, Bug fixing).
  Run it into `<task>/artifacts/recipe-baseline-run` with `--record-video=full-run --json`.
  With several ACs, give each its own baseline assertion on the unedited product, in extra `recipe-baseline-run-<n>` runs when the first run stops early; when re-baselining after any edit (including tests), `git stash` all non-artifact files and check `product-provenance.json` `dirty: false` (rules: proof-rules-mobile.md, Baseline for several ACs).
  Whenever an AC or ticket names a remote feature flag, include BOTH flag-off and flag-on scenarios asserting differing reads, calls or UI states. Refresh/reload claims require a network request counted after a marker node plus a screen assertion.
  Read every visual PNG of the baseline once, whether the run passed or failed (rules: proof-rules-mobile.md, UI evidence).
  If a dev build hides the bug (React StrictMode, for example), do not exit as not reproduced: use a recorded, reverted build-mode change or a failing test as the baseline (rules: proof-rules-mobile.md, When a dev build hides the bug).
  Once marked, never delete or overwrite `artifacts/recipe-baseline-run`; if the baseline recipe must change, run it into `artifacts/recipe-baseline-run-2` (then `-3`) and record why in TASK.md.
- [ ] 12. Exit early if already fixed or not reproduced [OPTIONAL: the bug still reproduces]
  If the baseline reproduced the bug, skip this step now with `--skip "bug reproduces"`. Otherwise mark it on this path; never skip it.
  Write `artifacts/no-change-report.md` and `artifacts/learnings.md` (format in the last step), then follow Cook's Finish before `<task>/mark no-change --reason "..."` (rules: proof-rules-mobile.md, Bug fixing).
  Add `--already-fixed` to the terminal mark when this branch already fixes it.
- [ ] 13. Record the root cause
  In TASK.md `## Root Cause`, confirm file:line from the marker (when used) or baseline evidence, `metro.log` and code path.
  If the ticket wording has two readings, name both and pick the one its screenshot or ACs confirm; list the callers of the code you change and the states it can be in (disabled, loading, error, empty, flag on/off), marking which ones the fix covers.
  If the root cause is in a shared package (`@metamask/perps-controller` or another Core package), stop with `<task>/mark blocked --reason "..."` naming the Core fix; never work around it in this client.
  With `inputs/plan.md`, apply proof-rules-mobile.md, Supplied plan.

## Fix
- [ ] 14. Make the minimal AC-mapped fix
  Do not edit product source until step 11 is marked, apart from the step 9 marker and the recorded, reverted build-mode change of step 11. No unrelated refactoring; locator `testID` additions are allowed (rules: proof-rules-mobile.md, Implementation and checks).
- [ ] 15. Write regression tests
  Follow `/mms-mobile-testing` (rules: proof-rules-mobile.md, Tests).
  Run the negative-control "revert, run focused regression tests, restore" check BEFORE the final recorded after recipe run in step 19 (rules: proof-rules-mobile.md, Revert check).
  Write at least one test per AC, or record in TASK.md why an AC has none, before marking this step.

## Validate
- [ ] 16. Write the fixed-behavior after recipe and plan it [PROOF: artifacts/recipe.json]
  Write `artifacts/recipe.json`: it keeps the baseline nodes, asserts fixed values, passes `--plan` and fails with the fix reverted (rules: proof-rules-mobile.md, Bug fixing).
  Before the revert check, save the fix: commit it with its tests, or `git add` both when commits are not authorized. Then revert, run and restore (rules: proof-rules-mobile.md, Revert check).
  A `ui.wait_for` proves an AC only after an earlier input action such as `ui.press`; before mm-harness 0.107.1, navigation does not count and `--plan` does not catch it (rules: proof-rules-mobile.md, `ui.wait_for` needs an earlier input).
- [ ] 17. Freeze the clean candidate
  When commits are authorized, commit only the marker removal as `chore(<ticket>): remove reproduction marker`, separately from and before the fix commit.
  Commit the fix and regression tests locally if the revert check has not already. Verify the checkout is clean and record full HEAD in TASK.md as the candidate for final CI and after evidence. Do not push.
  When the task does not authorize commits, commit nothing (no marker remains in the tree because step 9 reverted or skipped it before step 11): the uncommitted change is the candidate in this and later steps, and step 21 records it.
- [ ] 18. Changed-file CI [DETERMINISTIC: ci.local_check]
  Call `<task>/mark 18` on the clean candidate; the engine runs the frozen check. If a correction is needed, commit it, record the replacement clean HEAD, and repeat this mark. Do not launch validation commands.
- [ ] 19. Run the recorded after recipe and pass the evidence gate [PROOF: artifacts/recipe-runs]
  On the clean candidate, use one shell command: fetch the bundle and confirm an introduced string, restart with `mm-harness call app.lifecycle command=restart`, run `<task>/mm-harness run <task>/artifacts/recipe.json --record-video=full-run --json`, then print the status and only the failed nodes (rules: proof-rules-mobile.md, One command per proof run).
  After captures must differ from `before-...` as the bug-to-fix claim describes. Read the PNGs only once the run passes; on a rerun, open only the screens your change affects (rules: proof-rules-mobile.md, UI evidence).
  Before marking this step, run `.agents/skills/mms-recipe-cook/scripts/acceptance-cli <task> list`. If a registered worker AC is `null`, `missing`, `weak` or `failed`, fix the recipe and rerun now, not at the coverage step (rules: proof-rules-mobile.md, Verdict check after the run).

## Review
- [ ] 20. Self-review the full diff
  Run `/mms-review-pr non-interactive` on this checkout (rules: proof-rules-mobile.md, Self-review).
  Verify mixed casing on every new ID/chain ID/address lookup (including base config keys), cite a passing test or recipe node for every error-path claim in `approach.md`/`review.md`, and check callback-vs-final-result SDK sequences.
  Include committed, staged, unstaged and untracked changes; record base, head, working-tree state, findings and skipped areas in `artifacts/review.md`.
  If findings require a source or test change, commit the correction locally and record the replacement clean HEAD before refreshing its receipts.
- [ ] 21. Verify the candidate CI and selected evidence [PROOF: artifacts/evidence-manifest.json]
  Read the step 18 deterministic receipt and verify it covers the clean candidate's inputs. Repeat its mark if stale.
  Read the selected after attempt's product provenance and require `git_ref` equal to the clean candidate and `dirty: false`. Rerun the after proof in a fresh attempt if the binding is stale or proven behavior changed. For an uncommitted candidate, run `.agents/skills/mms-recipe-cook/scripts/no-rerun.mjs <task> && <task>/mark 21` (always `&&`, never `;` — it exits non-zero on `RERUN:` so completion fails closed) instead and follow any `RERUN:` (rules: proof-rules-mobile.md, Runtime proof).
  After any rerun, even of an unchanged recipe, run `<task>/mark 19` again once its evidence is read, or completion fails with `TASK_ARTIFACT_CONTRACT_FAIL` (rules: proof-rules-mobile.md, Runtime proof). Repeat this step's mark too when you rewrite its manifest.
  Write `artifacts/evidence-manifest.json` with `before_after_pairs` (rules: proof-rules-mobile.md, Coverage and finish). Verify the before evidence uses an accepted baseline and each selected media path matches its retained receipt and the mirrored hash when available. Record the missing or mismatched binding and resolve it before review.
- [ ] 22. Record coverage and per-AC acceptance verdicts
  Write `artifacts/recipe-coverage.md`, checked against the selected attempt's `trace.json` under `artifacts/recipe-runs/`, and build `artifacts/recipe-quality.json` (rules: proof-rules-mobile.md, Coverage and finish).
  Mark an AC `PROVEN` only when a node it cites asserts the claimed value or order; a read, log or screenshot node alone is `WEAK` (rules: proof-rules-mobile.md, Coverage and finish).
  Map every clause of every registered AC to an executed proof node and its retained evidence, or record an explicit gap with the reason. Keep pending visual judgment distinct from missing runtime proof.
  List ACs with `.agents/skills/mms-recipe-cook/scripts/acceptance-cli <task> list`, then render coverage with `.agents/skills/mms-recipe-cook/scripts/acceptance-cli <task> render`. Never write verdicts.
  When every registered worker AC is covered, never rewrite or rerun a passing recipe for a `short`, `composed` or `parameterized` warning; the scores stay in `recipe-quality.json`.
- [ ] 23. Run the domain review
  Start only after the candidate, receipts and AC map in steps 21–22 agree.
  Run `.agents/skills/mms-recipe-cook/scripts/domain-diff.mjs <task> --base <sha>` with the base recorded in self-review. When it prints `N/A: ...` (no domain, no review skill, or a diff that touches nothing of domain D), copy that line to `artifacts/review.md` (and apply any `ANTIPATTERNS: <path>` file it prints) before marking this step; repeat any `NOTICE:` line in the final report (rules: team-libraries.md, Dev and fix-bug domain review).
  Otherwise reuse the child on resume or register it once: `<task>/mark sub start <D>-review --step 23 --from .agents/skills/mms-<D>-review-pr/SKILL.md`.
  Work one row at a time with `<task>/mark sub <D>-review <criterion-number>` (never batch-mark rows in a loop); close it with `<task>/mark sub <D>-review complete --report artifacts/review.md`. When commits are forbidden, capture the uncommitted working tree with `git stash create` and pass `<base>..<sha>`.

## Finish
- [ ] 24. Render the PR body, retain artifacts and complete
  Write `artifacts/pr-description.md` with the root cause and marker SHA/log excerpt (or, when commits are forbidden, the retained log excerpt or a note that clean on-screen baseline proof was captured without a marker), run `mm-harness pr-body render <task> --out <task>/artifacts/pr-body.md --json` and read that file. Before `mark complete`, run the description-vs-diff claim check on both files against the diff and `artifacts/review.md`.
  Write `artifacts/learnings.md` (rules: proof-rules-mobile.md, Coverage and finish). If review changes the candidate or selected proof, refresh steps 21–22, identify the changed review inputs, and send the revised inputs through the applicable review path before completion.
  Write `artifacts/learnings.md` in Learnings v1. It is Markdown, not JSON. With nothing to report it is the header and `- None`. Otherwise write one entry per failure in this run likely to recur, copied from this block with every field of its kind and no other; delete the kinds you do not use.

  ```md
  # Learnings v1

  - add: <one-line lesson: a check no review rule covers>
    evidence: <repo> <path>:<line>
    examined: <rules file>.md#<section-anchor>
    confirmation: none
  - edit: <one-line lesson: a review rule that missed or misfired>
    evidence: <repo> <path>:<line>
    family: <rules file>.md#<section-anchor>
    confirmation: none
  - retire: <one-line lesson: a review rule that should go>
    evidence: <repo> <path>:<line>
    family: <rules file>.md#<section-anchor>
    confirmation: none
  - recipe-broken: <one-line lesson: a recipe defect, not a product defect>
    recipe: <recipe file>#<node id>
    failed: artifacts/<path>:<line>
  - recipe-missing: <one-line lesson: a criterion no recipe covers>
    criterion: <one line>
    searched: <one line>
  - workflow: <one-line lesson: a template, tool or setup step; no fields>
  ```

  `confirmation` is `none`, `run <other run id> <path>:<line>` or `fix <owner>/<repo>#<number>`, never this run's own report. Each value stays on one line; `evidence` and `examined` take several, separated by commas.
  Then run `.agents/skills/mms-recipe-cook/scripts/review-page.mjs <task>`: it writes `artifacts/review.html`, the page the engineer opens to review this task. Put its `Review page:` and `Step-by-step viewer:` lines, or its `SKIPPED:` or `NOTICE:` line, in the final report. A failure here never blocks completion; report it.
  Finish with `<task>/mark complete --mark-last`.
