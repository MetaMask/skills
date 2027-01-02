---
platforms: [extension, chrome-extension]
description: Extension dev checklist with runtime proof.
produces: [artifacts/no-change-report.md]
postRunDebrief: true
---

# Extension dev checklist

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

## Plan
- [ ] 6. Write the approach [PROOF: artifacts/approach.md]
  Write `artifacts/approach.md`: affected files, current behavior or insertion point, chosen approach and trade-offs (rules: proof-rules-extension.md, Development).
  Choose the most defensible approach without pausing.
  With `inputs/plan.md`, apply proof-rules-extension.md, Supplied plan.
- [ ] 7. Build the AC matrix
  Rules: proof-rules-extension.md, Plan and baseline.
- [ ] 8. Record the target and rationale
  Target popup, sidepanel, fullscreen or dapp and record why (rules: proof-rules-extension.md, Plan and baseline).
- [ ] 9. Plan the proof and apply the Mainnet policy
  Bind a fixture, semantic intent and verified live postcondition; discover runtime controls and keep task recipes in `artifacts/recipe-library/recipes/` (rules: proof-rules-extension.md, Plan and baseline).
  Apply Cook's Mainnet rule in `.agents/skills/mms-recipe-cook/SKILL.md`.
- [ ] 10. Capture a comparable UI baseline or additive N/A
  Before editing existing UI, capture `before-*` evidence on the same route, state, target and viewport.
  For purely additive work, write `Baseline: N/A. additive` in TASK.md (rules: proof-rules-extension.md, Development).
- [ ] 11. Draft the recipe and run pre-implementation proof [PROOF: artifacts/recipe-baseline-run]
  Settle syntax and proof questions as in proof-rules-extension.md, Stay out of harness source.
  Discover with `mm-harness run --list --json`, draft in reuse order and require `mm-harness run <recipe> --plan` PASS (rules: proof-rules-extension.md, Development).
  Give every non-terminal node an `intent` that states what the user sees or gets. `--plan` rejects one that repeats the action, node ID or selector, or opens with the mechanic, such as "Press" or "Wait" (`workflow.invalid_intent`). Good: `{ "action": "ui.press", "test_id": "order-type-limit", "intent": "Let the trader choose a Limit price", "next": "ac1-limit" }`.
  Run it with `--artifacts-dir <task>/artifacts/recipe-baseline-run --json`; it must fail at the first new-behavior AC assertion, not setup. If every AC is a regression guard, it must pass end to end instead.
  With several ACs, give each its own baseline assertion on the unedited product, in extra `recipe-baseline-run-<n>` runs when the first run stops early; when re-baselining after any edit (including tests), `git stash` all non-artifact files and check `product-provenance.json` `dirty: false` (rules: proof-rules-extension.md, Baseline for several ACs).
  Whenever an AC or ticket names a remote feature flag, include BOTH flag-off and flag-on scenarios asserting differing reads, calls or UI states. Refresh/reload claims require a network request counted after a marker node plus a screen assertion.
  Record the recipe path and command. Implement only after this gate is marked PASS.
  App recipe only; tests come in Validate (rules: proof-rules-extension.md, Plan and baseline).
  A `ui.wait_for` proves an AC only after an earlier input action such as `ui.press`; before mm-harness 0.107.1, navigation does not count and `--plan` does not catch it (rules: proof-rules-extension.md, `ui.wait_for` needs an earlier input).

## Implement
- [ ] 12. Implement the gated, AC-mapped change
  Do not edit product source until step 11 is marked. Keep it AC-mapped and reuse domain helpers; new interactive elements get `data-testid` (rules: proof-rules-extension.md, Implementation and checks).

## Validate
- [ ] 13. Write regression tests
  Read `temp/recipe/runtime/extension-review-antipatterns.md` if present BEFORE writing Extension regression tests, alongside `/mms-extension-testing` (rules: proof-rules-extension.md, Tests).
  Run the negative-control "revert, run focused regression tests, restore" check BEFORE the final recorded recipe run in step 15; save the fix first (commit with its tests, or `git add` both when commits are not authorized; rules: proof-rules-extension.md, Revert check).
- [ ] 14. Changed-file CI [DETERMINISTIC: ci.local_check]
  When the task authorizes commits, commit the change and its tests first; a later commit makes the receipt stale.
  Call `<task>/mark 14`; the engine runs the frozen check. Read the receipt and fix failures. Repeat its mark after source or test changes. Do not launch validation commands.
- [ ] 15. Run the recorded recipe [PROOF: artifacts/recipe-runs]
  Use one shell command: reload with `mm-harness doctor --expect-live`, run `<task>/mm-harness run <task>/artifacts/recipe.json --record-video=full-run --json`, then print the status and only the failed nodes (rules: proof-rules-extension.md, One command per proof run).
  Run `mm-harness launch --verify` first if the extension stopped responding (rules: proof-rules-extension.md, Extension runtime).
  Before marking this step, run `.agents/skills/mms-recipe-cook/scripts/acceptance-cli <task> list`. If a registered worker AC is `null`, `missing`, `weak` or `failed`, fix the recipe and rerun now, not at the coverage step (rules: proof-rules-extension.md, Verdict check after the run).
- [ ] 16. Pass the visual evidence gate
  Once the run passes, read every visual/mixed PNG; on a rerun, open only the screens your change affects. Check that the claimed target is visible, unclipped and not a generic home or empty screen (rules: proof-rules-extension.md, UI evidence).
  Accept capture-helper screenshots only, or harness `ui.screenshot` captures after `NO RECORDER:`. Fix insufficient evidence and rerun instead of shipping a caveat.

## Review
- [ ] 17. Self-review the full diff
  Run `/mms-review-pr non-interactive` on this checkout (rules: proof-rules-extension.md, Self-review).
  Verify mixed casing on every new ID/chain ID/address lookup (including base config keys), cite a passing test or recipe node for every error-path claim in `approach.md`/`review.md`, and check callback-vs-final-result SDK sequences.
  Include committed, staged, unstaged and untracked changes; record base, head, working-tree state, findings and skipped areas in `artifacts/review.md`.
  Fix findings here; repeat `<task>/mark 14` after source or test changes.
- [ ] 18. Run the domain review
  Run `.agents/skills/mms-recipe-cook/scripts/domain-diff.mjs <task> --base <sha>` with the base recorded in self-review. When it prints `N/A: ...` (no domain, no review skill, or a diff that touches nothing of domain D), copy that line to `artifacts/review.md` (and apply any `ANTIPATTERNS: <path>` file it prints) before marking this step; repeat any `NOTICE:` line in the final report (rules: team-libraries.md, Dev and fix-bug domain review).
  Otherwise reuse the child on resume or register it once: `<task>/mark sub start <D>-review --step 18 --from .agents/skills/mms-<D>-review-pr/SKILL.md`.
  Work one row at a time with `<task>/mark sub <D>-review <criterion-number>` (never batch-mark rows in a loop); close it with `<task>/mark sub <D>-review complete --report artifacts/review.md`. When commits are forbidden, capture the uncommitted working tree with `git stash create` and pass `<base>..<sha>`.
- [ ] 19. Rerun proof or record no-rerun
  Rerun the recipe when proven behavior changed. Then run `.agents/skills/mms-recipe-cook/scripts/no-rerun.mjs <task> && <task>/mark 19` (always `&&`, never `;` — it exits non-zero on `RERUN:` so completion fails closed): completion refuses uncommitted proof without the `artifacts/no-rerun.md` it writes. Follow any `RERUN:` (rules: proof-rules-extension.md, Runtime proof).
  After any rerun, even of an unchanged recipe, run `<task>/mark 15` again once its evidence is read, or completion fails with `TASK_ARTIFACT_CONTRACT_FAIL` (rules: proof-rules-extension.md, Runtime proof).

## Finish
- [ ] 20. Record coverage and per-AC acceptance verdicts
  Write `artifacts/recipe-coverage.md` and build `artifacts/recipe-quality.json` (rules: proof-rules-extension.md, Coverage and finish).
  Mark an AC `PROVEN` only when a node it cites asserts the claimed value or order; a read, log or screenshot node alone is `WEAK` (rules: proof-rules-extension.md, Coverage and finish).
  List ACs with `.agents/skills/mms-recipe-cook/scripts/acceptance-cli <task> list`, then render coverage with `.agents/skills/mms-recipe-cook/scripts/acceptance-cli <task> render`. Never write verdicts.
  When every registered worker AC is covered, never rewrite or rerun a passing recipe for a `short`, `composed` or `parameterized` warning; the scores stay in `recipe-quality.json`.
- [ ] 21. Render the PR body, retain artifacts and complete
  Write `artifacts/pr-description.md`, run `mm-harness pr-body render <task> --out <task>/artifacts/pr-body.md --json` and read that file. Before `mark complete`, run the description-vs-diff claim check on both files against the diff and `artifacts/review.md`.
  Write `artifacts/evidence-manifest.json` with PROVEN visual evidence only, and `artifacts/learnings.md` (rules: proof-rules-extension.md, Coverage and finish).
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
