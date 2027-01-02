---
platforms: [extension, chrome-extension]
description: Extension fix-bug checklist with runtime proof.
postRunDebrief: true
---

# Extension fix-bug checklist

Read and apply `.agents/skills/mms-recipe-cook/references/proof-rules-extension.md` using the `Read` tool (not `cat`) after marking step 1, before the first gate it governs. Use its matching flow/platform rules at every gate.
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
  Run `.agents/skills/mms-recipe-cook/scripts/prepare-sandbox <task> --platform extension`, unless this task already has a fresh `artifacts/sandbox.json`. Do it after step 2 is marked; a cold start can take 5 to 10 minutes.
  It covers `/mms-recipe-harness` doctor/status/launch/verify for this checkout only; CDP must be reachable.
  Require `artifacts/sandbox.json` with `ready: true`.
  Run `.agents/skills/mms-recipe-cook/scripts/check-recorder.mjs`; after `NO RECORDER:`, follow its lines at every later recipe step.
- [ ] 4. Discover loaded harness recipes, actions and test accounts
  Run `mm-harness run --list --json` (and `mm-harness run <name> --describe --json` on matches) to find composable library openers to invoke via `action: "call"` before writing raw setup steps.
  Run `mm-harness actions <query> --json` and `mm-harness actions --action <name>` (including built-in workflow nodes: `call`, `assert_output`, `switch`, `end`) to inspect schemas and use domain `read_*` / state actions instead of grepping app UI/DOM.
  Run `mm-harness help` and `mm-harness fixtures balances` to pick fixture accounts by intent instead of probing live RPCs.
  Record the selected library recipe(s)/action(s) (or why none fit) before drafting.
  Do not read harness source (`dist/`, `packages/`, `library/actions/`), here or while drafting. Use `mm-harness actions --action <name>`, the harness's `docs/RECIPES.md`, `--plan` or one live call; after two failed tries, note the gap in `artifacts/learnings.md` and pick a simpler assertion (rules: proof-rules-extension.md, Stay out of harness source).
- [ ] 5. Create the local task branch
  Create or switch to `<ticket>-<flow>-<slug>-hhmm` before product edits. Do not open a PR.
  Never add `Co-Authored-By` or other AI attribution to a commit, even when the agent's defaults say to.

## Reproduce
- [ ] 6. Build the AC matrix
  Rules: proof-rules-extension.md, Plan and baseline.
- [ ] 7. Record the target and rationale
  Target popup, sidepanel, fullscreen or dapp and record why (rules: proof-rules-extension.md, Plan and baseline).
  Open sidepanels through the harness helper; mark dependent ACs UNTESTABLE only if still unreachable.
- [ ] 8. Plan the baseline proof and apply the Mainnet policy
  Plan the expected buggy evidence and each AC's state (rules: proof-rules-extension.md, Bug fixing).
  An AC you cannot reach live (a failure you cannot trigger, a post-release metric) is recorded now as UNTESTABLE with its reason or as proof mode review; never leave it for the gate.
  Apply Cook's Mainnet rule in `.agents/skills/mms-recipe-cook/SKILL.md`.
- [ ] 9. Draft the baseline recipe in reuse order [PROOF: artifacts/recipe-baseline.json]
  Settle syntax and proof questions as in proof-rules-extension.md, Stay out of harness source.
  Draft `artifacts/recipe-baseline.json` asserting buggy real-app behavior and require `--plan` PASS (rules: proof-rules-extension.md, Bug fixing).
  Give every non-terminal node an `intent` that states what the user sees or gets. `--plan` rejects one that repeats the action, node ID or selector, or opens with the mechanic, such as "Press" or "Wait" (`workflow.invalid_intent`). Good: `{ "action": "ui.press", "test_id": "order-type-limit", "intent": "Let the trader choose a Limit price", "next": "ac1-limit" }`.
  Pair ordering, portal or z-index screenshots with a bounding-box read.
  App recipe only; tests come in Validate (rules: proof-rules-extension.md, Plan and baseline).
  A `ui.wait_for` proves an AC only after an earlier input action such as `ui.press`; before mm-harness 0.107.1, navigation does not count and `--plan` does not catch it (rules: proof-rules-extension.md, `ui.wait_for` needs an earlier input).
- [ ] 10. Run the recorded baseline and inspect visuals [PROOF: artifacts/recipe-baseline-run]
  Before running, confirm the working tree is clean so baseline captures record `dirty: false` provenance (when commits are forbidden, never leave an uncommitted reproduction marker or log probe in the tree during the baseline capture: either capture its log excerpt and revert/remove it first, or capture clean on-screen UI proof directly; rules: proof-rules-extension.md, Bug fixing).
  Run it into `<task>/artifacts/recipe-baseline-run` with `--record-video=full-run --json`.
  With several ACs, give each its own baseline assertion on the unedited product, in extra `recipe-baseline-run-<n>` runs when the first run stops early; when re-baselining after any edit (including tests), `git stash` all non-artifact files and check `product-provenance.json` `dirty: false` (rules: proof-rules-extension.md, Baseline for several ACs).
  Whenever an AC or ticket names a remote feature flag, include BOTH flag-off and flag-on scenarios asserting differing reads, calls or UI states. Refresh/reload claims require a network request counted after a marker node plus a screen assertion.
  Read every visual PNG of the baseline once, whether the run passed or failed (rules: proof-rules-extension.md, UI evidence).
  If a dev build hides the bug (React StrictMode, for example), do not exit as not reproduced: use a recorded, reverted build-mode change or a failing test as the baseline (rules: proof-rules-extension.md, When a dev build hides the bug).
  Once marked, never delete or overwrite `artifacts/recipe-baseline-run`; if the baseline recipe must change, run it into `artifacts/recipe-baseline-run-2` (then `-3`) and record why in TASK.md.
- [ ] 11. Exit early if already fixed or not reproduced [OPTIONAL: the bug still reproduces]
  If the baseline reproduced the bug, skip this step now with `--skip "bug reproduces"`. Otherwise mark it on this path; never skip it.
  Write `artifacts/no-change-report.md` and `artifacts/learnings.md` (format in the last step), then follow Cook's Finish before `<task>/mark no-change --reason "..."` (rules: proof-rules-extension.md, Bug fixing).
  Add `--already-fixed` to the terminal mark when this branch already fixes it.
- [ ] 12. Record the root cause
  In TASK.md `## Root Cause`, trace file:line from symptom to source.
  If the ticket wording has two readings, name both and pick the one its screenshot or ACs confirm; list the callers of the code you change and the states it can be in (disabled, loading, error, empty, flag on/off), marking which ones the fix covers.
  If the root cause is in a shared package (`@metamask/perps-controller` or another Core package), stop with `<task>/mark blocked --reason "..."` naming the Core fix; never work around it in this client.
  With `inputs/plan.md`, apply proof-rules-extension.md, Supplied plan.

## Fix
- [ ] 13. Make the minimal AC-mapped fix
  Do not edit product source until step 10 is marked, apart from the recorded, reverted build-mode change of step 10. No unrelated refactoring; locator `data-testid` additions are allowed (rules: proof-rules-extension.md, Implementation and checks).

## Validate
- [ ] 14. Write regression tests
  Read `temp/recipe/runtime/extension-review-antipatterns.md` if present BEFORE writing Extension regression tests, alongside `/mms-extension-testing` (rules: proof-rules-extension.md, Tests).
  Run the negative-control "revert, run focused regression tests, restore" check BEFORE the final recorded after recipe run in step 17 (rules: proof-rules-extension.md, Revert check).
  Write at least one test per AC, or record in TASK.md why an AC has none, before marking this step.
- [ ] 15. Changed-file CI [DETERMINISTIC: ci.local_check]
  When the task authorizes commits, commit the change and its tests first; a later commit makes the receipt stale.
  Call `<task>/mark 15`; the engine runs the frozen check. Read the receipt and fix failures. Repeat its mark after source or test changes. Do not launch validation commands.
- [ ] 16. Write the fixed-behavior after recipe and plan it [PROOF: artifacts/recipe.json]
  Write `artifacts/recipe.json`: it keeps the baseline nodes, asserts fixed values, passes `--plan` and fails with the fix reverted (rules: proof-rules-extension.md, Bug fixing).
  Before the revert check, save the fix: commit it with its tests, or `git add` both when commits are not authorized. Then revert, run and restore (rules: proof-rules-extension.md, Revert check).
  A `ui.wait_for` proves an AC only after an earlier input action such as `ui.press`; before mm-harness 0.107.1, navigation does not count and `--plan` does not catch it (rules: proof-rules-extension.md, `ui.wait_for` needs an earlier input).
- [ ] 17. Run the recorded after recipe and pass the evidence gate [PROOF: artifacts/recipe-runs]
  Use one shell command: reload with `mm-harness doctor --expect-live`, run `<task>/mm-harness run <task>/artifacts/recipe.json --record-video=full-run --json`, then print the status and only the failed nodes (rules: proof-rules-extension.md, One command per proof run).
  After captures must differ from `before-...` as the bug-to-fix claim describes. Read the PNGs only once the run passes; on a rerun, open only the screens your change affects (rules: proof-rules-extension.md, UI evidence).
  Before marking this step, run `.agents/skills/mms-recipe-cook/scripts/acceptance-cli <task> list`. If a registered worker AC is `null`, `missing`, `weak` or `failed`, fix the recipe and rerun now, not at the coverage step (rules: proof-rules-extension.md, Verdict check after the run).

## Review
- [ ] 18. Self-review the full diff
  Run `/mms-review-pr non-interactive` on this checkout (rules: proof-rules-extension.md, Self-review).
  Verify mixed casing on every new ID/chain ID/address lookup (including base config keys), cite a passing test or recipe node for every error-path claim in `approach.md`/`review.md`, and check callback-vs-final-result SDK sequences.
  Include committed, staged, unstaged and untracked changes; record base, head, working-tree state, findings and skipped areas in `artifacts/review.md`.
  Fix findings here; repeat `<task>/mark 15` after source or test changes.
- [ ] 19. Run the domain review
  Run `.agents/skills/mms-recipe-cook/scripts/domain-diff.mjs <task> --base <sha>` with the base recorded in self-review. When it prints `N/A: ...` (no domain, no review skill, or a diff that touches nothing of domain D), copy that line to `artifacts/review.md` (and apply any `ANTIPATTERNS: <path>` file it prints) before marking this step; repeat any `NOTICE:` line in the final report (rules: team-libraries.md, Dev and fix-bug domain review).
  Otherwise reuse the child on resume or register it once: `<task>/mark sub start <D>-review --step 19 --from .agents/skills/mms-<D>-review-pr/SKILL.md`.
  Work one row at a time with `<task>/mark sub <D>-review <criterion-number>` (never batch-mark rows in a loop); close it with `<task>/mark sub <D>-review complete --report artifacts/review.md`. When commits are forbidden, capture the uncommitted working tree with `git stash create` and pass `<base>..<sha>`.
- [ ] 20. Rerun proof or record no-rerun
  Rerun the recipe when proven behavior changed. Then run `.agents/skills/mms-recipe-cook/scripts/no-rerun.mjs <task> && <task>/mark 20` (always `&&`, never `;` — it exits non-zero on `RERUN:` so completion fails closed): completion refuses uncommitted proof without the `artifacts/no-rerun.md` it writes. Follow any `RERUN:` (rules: proof-rules-extension.md, Runtime proof).
  After any rerun, even of an unchanged recipe, run `<task>/mark 17` again once its evidence is read, or completion fails with `TASK_ARTIFACT_CONTRACT_FAIL` (rules: proof-rules-extension.md, Runtime proof).

## Finish
- [ ] 21. Record coverage and per-AC acceptance verdicts
  Write `artifacts/recipe-coverage.md`, checked against the selected attempt's `trace.json` under `artifacts/recipe-runs/`, and build `artifacts/recipe-quality.json` (rules: proof-rules-extension.md, Coverage and finish).
  Mark an AC `PROVEN` only when a node it cites asserts the claimed value or order; a read, log or screenshot node alone is `WEAK` (rules: proof-rules-extension.md, Coverage and finish).
  List ACs with `.agents/skills/mms-recipe-cook/scripts/acceptance-cli <task> list`, then render coverage with `.agents/skills/mms-recipe-cook/scripts/acceptance-cli <task> render`. Never write verdicts.
  When every registered worker AC is covered, never rewrite or rerun a passing recipe for a `short`, `composed` or `parameterized` warning; the scores stay in `recipe-quality.json`.
- [ ] 22. Render the PR body, retain artifacts and complete
  Write `artifacts/pr-description.md` with the root cause, run `mm-harness pr-body render <task> --out <task>/artifacts/pr-body.md --json` and read that file. Before `mark complete`, run the description-vs-diff claim check on both files against the diff and `artifacts/review.md`.
  Write `artifacts/evidence-manifest.json` with `before_after_pairs`, and `artifacts/learnings.md` (rules: proof-rules-extension.md, Coverage and finish).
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
