---
name: goal
description: >-
  Carry MetaMask Mobile implementation and verification requests through to
  proven completion. Use for fixes, implementations, and requests to verify an
  outcome. Route through mms-catalogue, recover from check failures, and deliver
  through the normal PR workflow when authorized. Skip advice-only requests.
maturity: experimental
---

# Goal

Use the engineer's requested outcome as the finish line. An edit, a failed check,
or a progress update is not a handoff. Before ending the turn, take any remaining
in-scope, authorized step that can advance the outcome.

## When To Use

Use for actionable implementation or verification requests in MetaMask Mobile.
Advice, investigation without an implementation request, and design discussion
retain their requested endpoint.

## Workflow

### Route before acting

1. Identify the requested outcome, explicit limits, and delivery authorization.
   Respect current instructions such as “investigate only”, “verify only”, and
   “keep it local”. Choose reversible implementation details that preserve
   existing behavior without asking for routine approval.
2. Call `mms-catalogue` for the current task before editing, testing, or starting
   delivery. When `mms-planning` applies, use its catalogue step instead of running
   a second pass; its decisions and approval gates still apply. If the runner
   hides `mms-catalogue`, read the installed file. If unavailable, follow the
   catalogue fallback in `mms-planning` and report the gap.
3. Follow the selected skills and repo instructions. Reuse routing that already
   covers the next step; call the catalogue again if the work reaches a phase or
   surface it did not cover. Honor explicit-only skills and named workflows as
   specified by the catalogue. Loading a skill never grants permission to act.

### Work until there is evidence

- Tie the requested behavior to the smallest sufficient proof. Use the routed
  testing skills to choose the layer and required checks. Run the checks against
  the final change and keep their actual results for the PR or final reply.
- Treat failures caused by the change as work: diagnose, fix, and re-run the
  relevant checks. For an environmental failure or an unrelated failure, isolate
  it and try an authorized recovery or equivalent proof. Change approach when a
  retry adds no evidence. Record any remaining gap; do not weaken a check or
  claim that partial proof covers a missing required check.
- Stop for an unresolved product decision, required approval, unavailable access,
  or a blocker with no useful authorized alternative. An unavailable required
  check blocks normal delivery unless the repo workflow allows proceeding with
  the gap disclosed. Do independent work first where allowed. Report the blocker,
  the evidence still missing, and one concrete
  decision or action needed from the engineer, if any.

### Deliver and report

When delivery is requested and authorized by the current instructions or the
engineer's standing instructions, carry it through: commit only the task changes,
push to the intended branch, and open or update the matching PR. Follow the routed
PR workflow and put verification evidence in the PR description. Reuse an
existing PR for the same work and confirm it contains the intended commit. Do not
merge, mark ready, or queue review unless separately authorized. Without delivery
intent, finish with local proof. If a delivery step requires consent, complete the
allowed work and ask only for the missing authorization.

Final reply: outcome, PR link if delivered, checks and material gaps. After a
required pause, resume from the unfinished step when the engineer responds.

## Examples

- “Fix the regression” with standing draft PR authorization: route, fix, verify,
  and deliver without asking whether to continue to the PR.
- “Fix the regression locally”: same proof, stop before publication.
- “Verify the fix”: run the relevant checks and report the outcome. A failed
  check does not authorize code edits.
