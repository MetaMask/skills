# Proof rules index (dev and fix-bug)

Use the `Read` tool — never `cat` — on skill and reference files so they stay inline without persisted-output spills.

Open **only** the file for this task's platform after marking step 1:

| Platform | File |
|----------|------|
| Core (headless) | [proof-rules-core.md](proof-rules-core.md) |
| Extension | [proof-rules-extension.md](proof-rules-extension.md) |
| Mobile (iOS / Android) | [proof-rules-mobile.md](proof-rules-mobile.md) |
| Terminal (web) | [proof-rules-terminal.md](proof-rules-terminal.md) |

Each platform file is self-contained and under 15 KB so one `Read` call loads every rule for that platform.

## Shared pointers

External skills and setup scripts sometimes link these sections directly; the authoritative rules live in the platform files above:

- **Supplied plan**: applies only when `TASK.md` has `## Approved plan` (`inputs/plan.md`). Check it against the code, write `Source: inputs/plan.md` plus only deviations with reasons, and stop if the hash mismatches or the plan is outside its limits.
- **Bug fixing**: no product edits before the recorded baseline demonstrates the failure (apart from allowed locator testIDs, step 9 reproduction marker, and recorded reverted build-mode changes). For already-fixed/not-reproduced cases, write `artifacts/no-change-report.md` and `artifacts/learnings.md`, then follow Cook's Finish before marking no-change.
- **Code validation**: belongs to `[DETERMINISTIC: ci.local_check]`. Call `<task>/mark N`; the engine runs its frozen changed-file command and retains a receipt. Read failures, fix them and repeat that mark. Do not select or launch tests, builds, lint, format checks or validation scripts (except the documented focused regression-test revert check before the final recorded proof run).
- **`ui.wait_for` needs an earlier input**: the engine counts a passing `ui.wait_for` as proof only when one of `ui.press`, `ui.long_press`, `ui.key_press`, `ui.set_input`, `ui.swipe` or `ui.drag` already passed earlier in the same run. Navigation, setup, screenshots and lifecycle actions do not count before mm-harness 0.107.1.

## Coverage and finish

Write `artifacts/evidence-manifest.json` with only `version`, `preferred_mode`, `summary`, `before_after_pairs`, `standalone`, `omit` and `videos` (`{before, after, preferred, note}`, paths relative to `artifacts/`). Put visual comparisons under `before_after_pairs` (`label`, `covers`, `before`, `after`) and non-comparisons under `standalone`. Core uses `{"version":1,"summary":"..."}`. See the platform file above for full coverage, manifest, PR-body and description-vs-diff claim check rules.
