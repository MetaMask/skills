---
platforms: [core, cli]
description: Core fix-bug checklist with runtime proof.
produces: [artifacts/recipe-coverage.md, artifacts/recipe-quality.json]
postRunDebrief: true
---

# Core fix-bug checklist

Read and apply `.agents/skills/mms-recipe-cook/references/proof-rules-core.md` using the `Read` tool (not `cat`) after marking step 1, before the first gate it governs. Use its matching flow/platform rules at every gate.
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
  Run `.agents/skills/mms-recipe-cook/scripts/prepare-sandbox <task> --platform core`, unless this task already has a fresh `artifacts/sandbox.json`. Do it after step 2 is marked; a cold start can take 5 to 10 minutes.
  It covers `/mms-recipe-harness` doctor/status/verify for this checkout only.
  Require `artifacts/sandbox.json` with `ready: true`.
- [ ] 4. Discover loaded harness recipes, actions and test accounts
  Run `mm-harness run --list --json` (and `mm-harness run <name> --describe --json` on matches) to find composable library openers to invoke via `action: "call"` before writing raw setup steps.
  Run `mm-harness actions <query> --json` and `mm-harness actions --action <name>` (including built-in workflow nodes: `call`, `assert_output`, `switch`, `end`) to inspect schemas and use domain `read_*` / state actions instead of grepping app UI/DOM.
  Run `mm-harness help` to pick fixture accounts by intent instead of probing live RPCs.
  Record the selected library recipe(s)/action(s) (or why none fit) before drafting.
  Do not read harness source (`dist/`, `packages/`, `library/actions/`), here or while drafting. Use `mm-harness actions --action <name>`, the harness's `docs/RECIPES.md`, `--plan` or one live call; after two failed tries, note the gap in `artifacts/learnings.md` and pick a simpler assertion (rules: proof-rules-core.md, Stay out of harness source).
- [ ] 5. Create the local task branch
  Create or switch to `<ticket>-<flow>-<slug>-hhmm` before product edits. Do not open a PR.
  Never add `Co-Authored-By` or other AI attribution to a commit, even when the agent's defaults say to.

## Reproduce
- [ ] 6. Build the AC matrix
  Rules: proof-rules-core.md, Plan and baseline.
- [ ] 7. Record the target and rationale
  Name the package/controller target and fixtures, proven headless through `state`, `command` or `log` without PNGs or UI/client click-to-ACK captures (rules: proof-rules-core.md, Plan and baseline).
- [ ] 8. Plan the baseline proof and apply the Mainnet policy [PROOF: artifacts/recipe-decision.json]
  Discover with `mm-harness actions --json` and `mm-harness run --list --json`; write `artifacts/recipe-decision.json` with the shared proof-decision fields (rules: proof-rules-core.md, Bug fixing).
  An AC you cannot reach live (a failure you cannot trigger, a post-release metric) is recorded now as UNTESTABLE with its reason or as proof mode review; never leave it for the gate.
  Apply Cook's Mainnet rule in `.agents/skills/mms-recipe-cook/SKILL.md`.
- [ ] 9. Draft the baseline recipe in reuse order
  Settle syntax and proof questions as in proof-rules-core.md, Stay out of harness source.
  Draft `artifacts/recipe.json` asserting fixed behavior and require `--plan` PASS (rules: proof-rules-core.md, Bug fixing). When `recipe-decision.json` sets `required: false`, use a headless `command` driver through the public API.
  Give every non-terminal node an `intent` that states the outcome it checks or sets up. `--plan` rejects one that repeats the action, node ID or selector (`workflow.invalid_intent`). Good: `"intent": "A rejected order leaves the balance unchanged"`.
  Headless controller/venue/benchmark recipe only (no UI/client click-to-ACK captures); unit/regression tests come in Validate (rules: proof-rules-core.md, Plan and baseline).
  A `ui.wait_for` proves an AC only after an earlier input action such as `ui.press`; before mm-harness 0.107.1, navigation does not count and `--plan` does not catch it (rules: proof-rules-core.md, `ui.wait_for` needs an earlier input).
- [ ] 10. Probe setup and retain the failing baseline run [PROOF: artifacts/recipe-baseline-run]
  Probe reused recipe entry/setup boundaries with a short bound (if using a `tsx` `command` proof, run `yarn build` first if workspace `dist/` outputs are missing), then run into `<task>/artifacts/recipe-baseline-run` with `--json`.
  With several ACs, give each its own baseline assertion on the unedited product, in extra `recipe-baseline-run-<n>` runs when the first run stops early; when re-baselining after any edit (including tests), `git stash` all non-artifact files and check `product-provenance.json` `dirty: false` (rules: proof-rules-core.md, Baseline for several ACs).
  Whenever an AC or ticket names a remote feature flag, include BOTH flag-off and flag-on scenarios asserting differing reads or calls.
  Require failure at the reported bug's AC assertion, also when the decision sets `required: false`: with no library recipe, use a headless `command` proof through the public API. Focused tests are never the baseline proof for a runtime claim.
  Once marked, never delete or overwrite `artifacts/recipe-baseline-run`; if the baseline recipe must change, run it into `artifacts/recipe-baseline-run-2` (then `-3`) and record why in TASK.md.
- [ ] 11. Record the root cause [PROOF: artifacts/approach.md]
  Write file:line, affected files and the fix plan in `artifacts/approach.md`.
  If the ticket wording has two readings, name both and pick the one its ACs confirm; list the callers of the code you change and the states it can be in (disabled, loading, error, empty, flag on/off), marking which ones the fix covers.
  With `inputs/plan.md`, apply proof-rules-core.md, Supplied plan.
- [ ] 12. Exit early if already fixed or not reproduced [OPTIONAL: the bug still reproduces]
  If the baseline reproduced the bug, skip this step now with `--skip "bug reproduces"`. Otherwise mark it on this path; never skip it.
  Write `artifacts/no-change-report.md` and `artifacts/learnings.md` (format in the last step), then follow Cook's Finish before `<task>/mark no-change --reason "..."` (rules: proof-rules-core.md, Bug fixing).

## Fix
- [ ] 13. Make the minimal AC-mapped fix
  Do not edit product source until step 10 is marked. No unrelated refactoring; add each required package CHANGELOG entry using `([#TBD](https://github.com/MetaMask/core/pull/TBD))` (rules: proof-rules-core.md, Implementation and checks).

## Validate
- [ ] 14. Write regression tests
  Cover the reported bug and public exports (rules: proof-rules-core.md, Tests).
  Check that each test fails without the fix BEFORE the final recorded recipe run in step 16. Save the fix first: commit it with its tests, or `git add` both when commits are not authorized (rules: proof-rules-core.md, Revert check).
  Write at least one test per AC, or record in TASK.md why an AC has none, before marking this step.
- [ ] 15. Changed-file CI [DETERMINISTIC: ci.local_check]
  When the task authorizes commits, commit the change and its tests first; a later commit makes the receipt stale.
  Call `<task>/mark 15`; the engine runs the frozen check. Read the receipt and fix failures. Repeat its mark after source or test changes. Do not launch validation commands.
- [ ] 16. Run the required recipe [OPTIONAL: the proof decision records no recipe requirement]
  When the decision requires proof, in one shell command, run `<task>/mm-harness run <task>/artifacts/recipe.json --json`, then print the status and only the failed nodes (rules: proof-rules-core.md, One command per proof run). It must pass.
  On setup failures, inspect retained state/logs and repair drift with `--heal auto`; never weaken assertions.
  Before marking this step, run `.agents/skills/mms-recipe-cook/scripts/acceptance-cli <task> list`. If a registered worker AC is `null`, `missing`, `weak` or `failed`, fix the recipe and rerun now, not at the coverage step (rules: proof-rules-core.md, Verdict check after the run).
- [ ] 17. Run the domain smoke when applicable [OPTIONAL: the project declares no domain smoke]

## Review
- [ ] 18. Self-review the full diff
  Core has no `review-pr` overlay: apply the Core review list (rules: proof-rules-core.md, Self-review).
  Verify mixed casing on every new ID/chain ID/address lookup (including base config keys), cite a passing test or recipe node for every error-path claim in `approach.md`/`review.md`, and check callback-vs-final-result SDK sequences.
  Include committed, staged, unstaged and untracked changes; record base, head, working-tree state, findings and skipped areas in `artifacts/review.md`.
  Fix findings here; repeat `<task>/mark 15` after source or test changes.
- [ ] 19. Run the domain review
  Run `.agents/skills/mms-recipe-cook/scripts/domain-diff.mjs <task> --base <sha>` with the base recorded in self-review. When it prints `N/A: ...` (no domain, no review skill, or a diff that touches nothing of domain D), copy that line to `artifacts/review.md` (and apply any `ANTIPATTERNS: <path>` file it prints) before marking this step; repeat any `NOTICE:` line in the final report (rules: team-libraries.md, Dev and fix-bug domain review).
  Otherwise reuse the child on resume or register it once: `<task>/mark sub start <D>-review --step 19 --from .agents/skills/mms-<D>-review-pr/SKILL.md`.
  Work one row at a time with `<task>/mark sub <D>-review <criterion-number>` (never batch-mark rows in a loop); close it with `<task>/mark sub <D>-review complete --report artifacts/review.md`. When commits are forbidden, capture the uncommitted working tree with `git stash create` and pass `<base>..<sha>`.
- [ ] 20. Rerun proof or record no-rerun
  Rerun the recipe when proven behavior changed. Then run `.agents/skills/mms-recipe-cook/scripts/no-rerun.mjs <task> && <task>/mark 20` (always `&&`, never `;` — it exits non-zero on `RERUN:` so completion fails closed): completion refuses uncommitted proof without the `artifacts/no-rerun.md` it writes. Follow any `RERUN:` (rules: proof-rules-core.md, Runtime proof).

## Finish
- [ ] 21. Record coverage and per-AC acceptance verdicts
  Write recipe coverage and quality only when `artifacts/recipe.json` exists; every AC still needs a verdict (rules: proof-rules-core.md, Coverage and finish).
  Mark an AC `PROVEN` only when a node it cites asserts the claimed value or order; a read, log or screenshot node alone is `WEAK` (rules: proof-rules-core.md, Coverage and finish).
  List ACs with `.agents/skills/mms-recipe-cook/scripts/acceptance-cli <task> list`, then render coverage with `.agents/skills/mms-recipe-cook/scripts/acceptance-cli <task> render`. Never write verdicts.
  When every registered worker AC is covered, never rewrite or rerun a passing recipe for a `short`, `composed` or `parameterized` warning; the scores stay in `recipe-quality.json`.
- [ ] 22. Render the PR body, retain artifacts and complete
  Write `artifacts/pr-description.md` with the root cause, run `mm-harness pr-body render <task> --out <task>/artifacts/pr-body.md --json` and read that file. Before `mark complete`, run the description-vs-diff claim check on both files against the diff and `artifacts/review.md`.
  Write the media-free `artifacts/evidence-manifest.json`, `artifacts/report.md` (including a contract impact matrix when public contracts change) and `artifacts/learnings.md` (rules: proof-rules-core.md, Coverage and finish).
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
