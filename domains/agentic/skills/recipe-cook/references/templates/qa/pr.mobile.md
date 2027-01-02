---
platforms: [mobile, ios, android]
description: Review one MetaMask Mobile PR against extracted acceptance criteria with device evidence, code-risk findings, and no product edits.
---

# Mobile PR QA review checklist

## Task

Review the Mobile PR recorded in TASK.md and inputs/handoff.json.

The PR body, linked tickets, their descriptions, and the frozen acceptance criteria are in the task's `TASK.md`; do not expect them here.

Read `/mms-recipe-cook/references/qa.md` and execute its phases in order. This flow is read-only: no product edits, task branch, PR comment, or approval.

Keep the repository root as the working directory. Invoke the active task directory’s mark and mm-harness wrappers by path. Relative inputs/ and artifacts/ paths belong under that task directory.

## Proposed Reply Format

Write `artifacts/review-reply.md` in this exact order. A team or engineer may replace this section in an exact-ID checklist override; Cook's evidence and recommendation rules still apply.

```markdown
# PR QA review: <PR title>

## Summary
<one concise paragraph stating what was reviewed and the evidence-backed outcome>

## Acceptance Criteria
| # | Criterion | Verdict | Evidence |
|---|---|---|---|

## Validation
- Head: <validated SHA>
- Platform: <ios or android>
- Recipe: <result and trace counts>
- Static checks: <commands and results>

## Static review findings
Repo: <key> | Packs: <list|none> | Labels/triggers: <…> | Missing: <…|none>
Hits: <pattern + file:line + pack | None.>

## Findings
<validated findings with file:line, or "None.">

## Evidence
<strongest artifact links or paths>

## Limitations
<untestable claims or "None.">

## Recommended Action
<APPROVE | REQUEST_CHANGES | COMMENT>
**Cook recommendation:** <READY FOR HUMAN REVIEW | CHANGES RECOMMENDED | MANUAL VALIDATION NEEDED | BLOCKED>
```

## Checklist

## Setup
- [ ] 1. Bind the harness and plan the proof
  Verify the task's retained tooling with `.agents/skills/mms-recipe-cook/scripts/init-template --resume-task-dir <TASK_DIR>`, confirming its locked version and command surfaces (rules: qa.md, Phase 1).
  Plan from the frozen `artifacts/qa-scope.json` and `TASK.md` criteria: proof modes, device target, recipe decision and known limitations in `artifacts/recipe-coverage.md`.
- [ ] 2. Check out the exact PR head
  Re-fetch all PR facts and block on head drift without overwriting the frozen scope (rules: qa.md, Phase 2).
  Require a clean checkout and detach at the exact frozen SHA.

## Review
- [ ] 3. Run explicitly named static checks only [OPTIONAL: no team review checklist is named by the task or QA profile]
  Execute a team review checklist only when the task or selected QA profile explicitly names it; read that installed checklist as a declared dependency.
  Do not discover or activate skills from file paths, labels or metadata. Keep static findings separate from runtime AC verdicts.

## Validate
- [ ] 4. Launch the PR app
  From the exact checked-out head run `<task>/mm-harness launch <ios|android> --device "<selected device>" --verify --json`.
  If the harness says the app build is missing or stale, follow that next action through `<task>/mm-harness`. Or BLOCKED.
- [ ] 5. Discover loaded harness recipes, actions and test accounts
  Run `mm-harness run --list --json` (and `mm-harness run <name> --describe --json` on matches) to find composable library openers to invoke via `action: "call"` before writing raw setup steps.
  Run `mm-harness actions <query> --json` and `mm-harness actions --action <name>` (including built-in workflow nodes: `call`, `assert_output`, `switch`, `end`) to inspect schemas and use domain `read_*` / state actions instead of grepping app UI/DOM.
  Run `mm-harness help` and `mm-harness fixtures balances` to pick fixture accounts by intent instead of probing live RPCs.
  Record the selected library recipe(s)/action(s) (or why none fit) before drafting.
- [ ] 6. Map the capability boundary
  Discover actions and reusable recipes from the exact checkout (rules: qa.md, Phase 3); update the frozen contract if the recipe decision changes.
  The recipe must establish and assert deterministic start state through discovered actions, or mark the affected AC UNTESTABLE/BLOCKED.
  Apply Cook's Mainnet rule in `.agents/skills/mms-recipe-cook/SKILL.md`.
- [ ] 7. Author and plan the AC recipe
  Author `artifacts/recipe.json`; every review AC has assertion nodes or a named UNTESTABLE limitation (rules: qa.md, Phase 4).
  Continuous-gesture claims (drag, pan, fling, pinch, slider scrub, smoothness/lag/flicker while the finger is down) are `needs-human` or `needs-new-action`, never proved by a discrete tap or a resting-state screenshot.
  `<task>/mm-harness run <task>/artifacts/recipe.json --plan --adapter mobile --platform <ios|android> --device "<selected device>" --json` passes; retain its output as `artifacts/recipe-plan.json`.
- [ ] 8. Run the live recipe [PROOF: artifacts/recipe-runs]
  Start screen-stack-dependent cases with `app.lifecycle restart` and bounded `ensure_unlocked`; include a runtime smoke assertion even with no changed behavior (rules: qa.md, Phase 5).
  Execute once on the selected device, letting the harness place the attempt under `<task>/artifacts/recipe-runs/`; add `--record-video=full-run` for every visual review. The actual run proves Android support only when it produces the video artifact.
  Preserve the first failure and enforce mutation replay safety.
- [ ] 9. Audit the evidence and code risk
  Read trace, manifest, screenshots, state/log proof and the full-run video when one was required; inspect the complete PR diff and changed production files (rules: qa.md, Phase 6).
  Write `artifacts/recipe-coverage.md` with one verdict per review AC and a strict `artifacts/evidence-manifest.json`.
  After any rerun, even of an unchanged recipe, run `{{TASK_DIR}}/mark 8` again once its evidence is read, or completion fails with `TASK_ARTIFACT_CONTRACT_FAIL`.

## Finish
- [ ] 10. Finalize quality, the report and the proposed reply
  Retain the QA suite and finalize portable `qa-proof.json` (rules: qa.md, Phase 7); if `artifacts/recipe-quality.json` is absent, follow Cook's shared task and quality tools.
  Render the single human `artifacts/report.html` using Recipe QA's HTML reference.
  Write the format-controlled `artifacts/review-reply.md` and `artifacts/review.md`, `artifacts/line-comments.json` and `artifacts/learnings.md` (Learnings v1, format in step 8 of `.agents/skills/mms-recipe-cook/references/templates/qa/default.md`). Never post the reply.
- [ ] 11. Complete the task
  Run `{{TASK_DIR}}/mark complete --mark-last`, substituting the actual materialized task path in direct Cook.
  Return the detailed report, proposed reply and evidence directory. Never post or approve the PR.

For an Android visual review, continue when the run produces the video artifact. If the adapter returns a structured unsupported or provider-unavailable result, mark the visual AC `UNTESTABLE`/`BLOCKED` with that exact reason; do not substitute another recorder or unrecorded visual proof. Never pre-block an Android-specific visual AC solely because it targets Android. Android state/log-only review may proceed without video when the evidence fully observes the claims.
