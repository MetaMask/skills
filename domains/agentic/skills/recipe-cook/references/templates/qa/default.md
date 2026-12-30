---
platforms: [mobile, ios, android, extension, chrome-extension, core, cli]
description: Validate a frozen PR, range or landed-change window using a dynamic recipe set and required runtime smoke proof.
produces: [artifacts/learnings.md, artifacts/recipe-quality.json]
postRunDebrief: true
---

# Runtime QA checklist

- TASK.md owns the request, frozen criteria, runtime target and profile inputs.
- `/mms-recipe-qa` freezes scope and criteria; `/mms-recipe-cook/references/qa.md` owns execution.
- Keep this parent checklist and register selected cases as its child.
- For a dispatched task without `artifacts/qa-scope.json`, build the request with `node .agents/skills/mms-recipe-qa/scripts/resolve-scope.mjs --farm-input inputs/qa.json --out inputs/qa-scope-request.json`; never hand-write it.
- Run `node .agents/skills/mms-recipe-qa/scripts/resolve-scope.mjs --input inputs/qa-scope-request.json --out artifacts/qa-scope.json`, then derive criteria through `/mms-recipe-qa` §3 before runtime work.
- The adapter binds `inputs/qa.json` `source` base/head only to `kind: pr`; ranges, windows and refs use their own revisions.
- Every launch carries `--remote-flag <remoteFlagSpec>` when frozen in scope.

## Scope and criteria
- [ ] 1. Bind the task and freeze the criteria and cases
  Run `.agents/skills/mms-recipe-cook/scripts/init-template --resume-task-dir <TASK_DIR>` and read its locked harness help; preserve TASK.md and this checklist.
  Apply the caller's author, domain and explicit PR/ticket selection through Recipe QA; retain included/excluded changes, exclusion reasons and timestamp semantics, and print the selected PR/ticket list before live proof. Stop on an empty selection; never broaden it.
  Record verbatim authored criteria, labelled derived criteria and prerequisite gaps in TASK.md and `artifacts/recipe-coverage.md`; freeze and print smoke gates per fixture/lifecycle phase there and feature cases in `inputs/qa-cases.md`, each mapped to criteria, assertions, prerequisites and cleanup. Freeze obligations, not verdicts.

## Live proof

- Limit each frozen case and each planned setup phase's smoke gate to two live attempts across resumes; setup failures consume attempts. A planned fixture change allows two new smoke attempts; recovery reseeding never resets counts.
- Freeze assertions and pass proof preflight before attempt one. Record later assertion/selector changes with reasons and before/after recipe digests; never weaken assertions, rename cases to reset counts or add cases after proof starts.
- Before attempt two, diagnose the retained failure and record its root cause and corrective fix. Keep reproduced product failures FAIL and inconsistent outcomes as flake findings until resolved.
- Never run a third attempt. If the same failure recurs, file its diagnosed product, recipe, harness or environment cause. Keep every failed attempt; a pass does not erase it.
- Continue independent frozen cases within budget, then report partial coverage.

- [ ] 2. Prepare the owned checkout at the frozen head
  Use the locked harness. For an official `proofLane`, acquire and launch the release artifact through `/mms-recipe-qa/references/domain-qa.md`. Before a long native build, record its phase, log path and budget in task progress and notify the operator so monitoring can be extended; on monitor timeout, check build liveness and progress and do not start another build.
  Apply the approved ready-wallet fixture through `fixtures set`, or verify an existing matching wallet (rules: qa.md, Phase 2). Onboarding, migration and first-time criteria use their declared unfinished fixture; never substitute UI wallet import. Extension fixtures reset/relaunch the profile; pass frozen `--remote-flag <remoteFlagSpec>` to fixture commands. Fixture authority does not authorize financial actions.
  Reverify app/build/account/domain-network/flag identity and startup gates before smoke. After setup, read the tested checkout's `package.json` name/version, current branch (`detached HEAD` without one) and full HEAD; retain it with runtime evidence and pass it as `testedBuild` to the shared report renderer. Never infer the tested build from its directory name.
  Keep setup outside proof windows; a reseed closes the attempt and requires retained setup, identity checks and re-smoke before dependent cases. Apply Cook's Mainnet rule in `.agents/skills/mms-recipe-cook/SKILL.md`.
- [ ] 3. Discover loaded harness recipes, actions and test accounts
  Run `mm-harness run --list --json` (and `mm-harness run <name> --describe --json` on matches) to find composable library openers to invoke via `action: "call"` before writing raw setup steps.
  Run `mm-harness actions <query> --json` and `mm-harness actions --action <name>` (including built-in workflow nodes: `call`, `assert_output`, `switch`, `end`) to inspect schemas and use domain `read_*` / state actions instead of grepping app UI/DOM.
  Run `mm-harness help` (and `mm-harness fixtures balances` on wallet clients) to pick fixture accounts by intent instead of probing live RPCs.
  Record the selected library recipe(s)/action(s) (or why none fit) before drafting.
- [ ] 4. Compose and run the frozen baseline smoke
  Compose it in `artifacts/recipe.json` from discovered actions/recipes; pass assertion and proof preflight, execute within the two-attempt budget and inspect retained evidence.
  Give every non-terminal node an `intent` that states what the user sees or gets. `--plan` rejects one that repeats the action, node ID or selector, or opens with the mechanic, such as "Press" or "Wait" (`workflow.invalid_intent`). Good: `{ "action": "ui.press", "test_id": "order-type-limit", "intent": "Let the trader choose a Limit price", "next": "ac1-limit" }`.
  With a smoke-only package index, run `node .agents/skills/mms-recipe-qa/scripts/finalize-qa.mjs --task <TASK_DIR> --index <smoke-index.json> --check-only` to validate execution without finalizing a suite.
  Diagnose failure within budget or report the blocker; preserve every attempt and never broaden the suite.
  When smoke's own assertion still fails after its budget, validate it with the same command plus `--verdict FAIL`, then mark this step. In step 5 record the plan without registering a child, mark step 6, and in step 7 list every selected feature case as `notExecuted` (`prerequisite_missing`, detail: the smoke failure) and seal with `--verdict FAIL`. Smoke that never reached its assertion is `BLOCKED`.
- [ ] 5. Plan the feature cases and register their checklist
  After validated smoke, compose the frozen risk-based plan for the requested assurance level (rules: qa.md, Phase 4): essential journeys, risky changes, cross-feature interactions and lower-risk exclusions with prior-evidence/risk rationale; keep every criterion.
  Map selected targets to user situations, reusable setup/actions, assertions and task-owned cleanup; group compatible setups. Create missing state within caller authority; compose supported primitives when no complete recipe exists. Record library digests, recipe rationale and observed prerequisite/capability failures.
  Pass assertion and proof preflight before each case's first attempt; preflight alone proves no runtime behavior. Preserve criteria and record later assertion changes as findings.
  Keep one flat `- [ ]` row per frozen feature case in `inputs/qa-cases.md`, in execution order, with readable case/PR names and criterion IDs. Keep smoke separate and deferred criteria in the plan/report outside this progress count.
  Register before execution. For an explicitly smoke-only plan or a failed smoke, explain why step 6 has no child; never create an empty unit.

  ```bash
  "{{TASK_DIR}}/mark" sub start qa-cases --step 6 --from "{{TASK_DIR}}/inputs/qa-cases.md"
  ```
- [ ] 6. Execute and assess the selected cases through qa-cases
  Execute attainable independent cases within budget, retaining immutable packages, failed attempts and teardown. Before claiming a blocker, attempt the smallest authorized setup/capability check and retain its failure. Do not stop at a passing subset.
  Distinguish not run, incomplete proof and observed blockers; record scope, prerequisite and budget limits. Diagnose failures through observed evidence as product, recipe, harness or environment, and preserve unexplained fail-then-pass outcomes as reliability findings. Inspect images for the asserted state; state assertions cannot certify stale screenshots.
  For smoke-only scope or a failed smoke, mark step 6 after confirming the plan. Otherwise run `{{TASK_DIR}}/mark sub qa-cases <n>` after retaining each case's attempts, evidence, outcome and cleanup. Checked means assessed, not passed; retain case blockers and continue independent cases. A case whose setup attempt hit an observed blocker is assessed: check it and list it as `notExecuted` in step 7. Never check a case nobody attempted.
  If the child cannot continue, retain partial HTML, retrospective and cause, then run `{{TASK_DIR}}/mark sub qa-cases blocked --reason "..."` and `{{TASK_DIR}}/mark blocked --reason "..."`.
  After all cases are assessed, run `{{TASK_DIR}}/mark sub qa-cases complete`, which completes parent step 6. Do not mark the parent while its child owns it, edit `subtasks/`, or treat completion as proof/release approval.

## Finish
- [ ] 7. Audit each frozen criterion and finalize the proven suite
  Check executed assertions and reviewed evidence; write shared QA/evidence artifacts with explicit PASS, FAIL and UNTESTABLE boundaries, separating setup and static findings (rules: qa.md, Phase 6).
  Finalize with `node .agents/skills/mms-recipe-qa/scripts/finalize-qa.mjs --task <TASK_DIR> --index <index.json>`. The index is `{"packages":{"<case id>":"<package dir relative to artifacts/>"},"smoke":{"caseId":"<case id>","proofTarget":"<proof target id>"}}`.
  When a case still fails after its budget, an observed blocker kept a case from running or a criterion stays unproven, seal that outcome with `--verdict FAIL` or `--verdict "PASS WITH GAPS"` (rules: `/mms-recipe-qa` §6). Never leave the task open for a failing product.
  Never hand-author `qa-proof.json`, bound `qa-result.json` or their digests. Passing selected cases do not erase gaps in the requested scope.
- [ ] 8. Complete through the task's mark wrapper
  Render `artifacts/report.html` from structured evidence through `/mms-recipe-qa/references/html-report.md`; never duplicate it in Markdown. Headline frozen in-scope PRs/tickets with per-criterion verdicts/evidence; keep other observations supplementary.
  In `artifacts/retrospective.md`, record reused/new recipes, setup/first-smoke/authoring/execution time, failed attempts, assertion/selector changes with reasons, operator interventions and ranked improvements with owning layers. For each flake, retain earliest-failure evidence, diagnosed cause or explicit unknown, owner and fix PR/pending status. A passing retry is not a fix. Use native usage only when available.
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
  Complete after satisfying the task's artifact contract. Close a direct run sealed as FAIL or PASS WITH GAPS with the `mark no-change --mark-last` command the finalizer printed, never `mark complete`. If the terminal artifact contract is otherwise unsatisfied, retain the report and mark failed/partial. Keep shared tools immutable; propose improvements for later runs.
