---
repo: metamask-mobile
parent: benchmark-admission
---

# MetaMask Mobile

## The detectors

As of 2026-12-02, three checks raise performance alerts on mobile, and none compares paired builds of two commits:

| Check | What it compares | Where |
|---|---|---|
| Performance E2E quality gates | Each timer of one run against a fixed per-platform threshold plus 15% (`THRESHOLD_MARGIN_PERCENT`). A timer over it fails the test | `tests/framework/quality-gates/`, `tests/performance/README.md` |
| Hermes CPU-profile regression | A scenario's sampled JS work against the average of up to 6 previous clean scheduled runs (~36 hours). An issue is filed when two consecutive runs are over 1.5 times that average (`REGRESSION_RATIO`) | `.github/scripts/qa-automation/performance-tests/scheduled-hermes-exceptions.mjs`, `profiling-regression-issues.mjs` |
| Swaps performance budgets | Production p90 of Sentry spans over 14 days against a guardrail in ms, daily | `.github/scripts/swaps/performance-budgets/`, `.github/workflows/swaps-performance-budgets.yml` |

Reassure render tests (`*.perf-test.tsx`, `docs/readme/reassure.md`) compare against a local baseline and do not run in CI.

How the skill's steps land on each:

- **E2E gates and the profile check** compare one run against a budget or against earlier commits' runs, so drift between runs (device, backend, network) lands in the comparison that a paired job would cancel. Admit a series on repeated runs of one build (step 5) before trusting either.
- **Both thresholds are percentages.** The E2E margin is 15% of a step's threshold, so it shrinks with the step, and the profile check's 1.5 times is a ratio to a recent average. That is the shape `knowledge/benchmark-admission-failures.md` records failing on short extension steps. Set a short step's margin in ms from its own repeated runs.
- **Swaps budgets read production telemetry**, so steps 3, 5 and 6 (known-answer smoke, A/A, recall) cannot run on them. What applies is step 2 on the span's start and end, and the config's own rule that a guardrail is valid only for the query it was derived with.

## Dispatching admission runs

- `run-performance-e2e-manual.yml` is the only workflow with `workflow_dispatch`. It runs against the ref it is dispatched from, with `build_variant` (`e2e`, `exp`, `rc`, `dev`) and `performance_tags` to narrow the suite. The same workflow runs the `e2e` build of `main` every 6 hours, Monday to Saturday (`cron: '0 */6 * * 1-6'`).
- On a PR the suite runs only with the `run-performance-tests` label or an area label such as `run-performance-perps-tests`. It never runs on push.
- CI runs Android only, on one Google Pixel 8 Pro (Android 14) on TestMu HyperExecute (`tests/performance/device-matrix.json`, the `testmu-android*` projects in `tests/playwright.testmu.config.ts`). iOS series have no CI runs to admit.
- No workflow input injects a delay into a build. Until one exists, recall (step 6) needs the delay committed to a branch build inside the series' timed interval, and a series with no such build is NOT ADMITTABLE HERE.

## Exposure: which build a dispatch measures

A dispatch from a branch whose diff against `main` touches only `tests/`, `docs/`, `.github/` or Markdown reuses the **latest** `main` APKs instead of building the branch (`reuse_main_builds`, decided in `run-performance-e2e-manual.yml`). So:

- A harness-only branch measures whatever `main` build is newest at dispatch, not the branch's base. Two A/A dispatches an hour apart can measure two different builds. Record the build each run measured.
- A recall delay must sit in an app-affecting path (`app/` and the like) or the run measures `main` without it. Check the exposure line in step 1 against the build the run reports, not the branch.

## Timers

- The harness timers (`TimerHelper`, `TimerStore`) take `Date.now()` in the Playwright process, so each interval includes Appium round trips to the cloud device. They fail step 2's clock check, as the extension's `<step>Legacy` keys do.
- The in-app time-to-content (TTC) timers are measured in the app and exposed to Appium as an accessibility label `ttc:<screen_id>:<durationMs>:<generation>`, read by `tests/performance/utils/readScreenTtc.ts` (MetaMask/metamask-mobile#36111, expose in-app onboarding TTC to Appium). They are the series that can pass step 2. As of 2026-12-02 they cover onboarding screens only, carry a 15,000 ms placeholder threshold on both platforms ("Generous until TestMu TTC baselines exist"), and are left out of scenario totals.

## Records

- Per-device test results (`testmu-he-*-test-results-*`) are kept 7 days and Hermes CPU profiles (`testmu-he-hermes-cpuprofiles-*`) 14 days, set by `retention-days` in `.github/workflows/performance-test-runner.yml`. Download them into the admission record before they expire.
- The profile check's baseline drops runs outside the median divided or multiplied by 1.5 (`SPIKE_BAND_RATIO`) and needs at least 4 clean runs per scenario (`MIN_BASELINE_RUNS`). An admission that re-scores stored profiles names the commit of `scheduled-hermes-exceptions.mjs` it used.
