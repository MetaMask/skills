---
name: benchmark-admission
description: >-
  Decide whether a benchmark series (one metric of one flow on one browser) is
  trustworthy enough to raise regression alerts or block, and record the
  verdict: check the instrument measures the app, commit the rule before the
  runs, run A/A comparisons and recall at a planted size, classify the series
  as gateable, not gateable or not admittable on this setup. Also covers
  recalibrating a detector's floors or statistic. Use when adding a series to
  the post-merge performance detector, re-admitting a series after a timer or
  runner change, changing detection floors, or asked whether a benchmark
  metric is "gateable". Not for profiling one slowdown or for a one-off
  before/after comparison.
maturity: experimental
---

# Benchmark Admission

This skill checks that a benchmark series' output is signal before its alerts are trusted: the instrument times the app, unchanged code does not ping, and a regression of known size does. It records a verdict a reviewer can reproduce. The criteria follow the extension's benchmark admission ADR, [Add Extension ADR: Benchmark Admission Gate](https://github.com/MetaMask/decisions/pull/314) (`decisions/extension/0072-benchmark-admission-gate.md`), which is **Proposed** and unmerged as of 2026-12-01, so treat its bars as a proposal. `MetaMask/decisions` numbers per directory and three other ADRs numbered 0072 are open under other directories, so cite it as *extension* ADR 0072.

Why each step exists, in statistical and engineering terms: installed `knowledge/benchmark-detection-tradeoffs.md`. What failed before, and will look reasonable again: installed `knowledge/benchmark-admission-failures.md`. Read the failures file before step 3.

## When To Use

- Adding a series (a new preset, flow step, browser or CPU throttle setting) to post-merge detection
- Re-admitting a series after its timer, harness, runner or build changed
- Changing a detector's floors, statistic or confirmation rule
- Answering "is this metric gateable?"

## Do Not Use When

- Profiling a single reported slowdown: use `extension-profiling`, `selector-antipattern-scan` or `effect-antipattern-scan`
- Comparing two branches once, with no alert to follow: a paired comparison is enough
- Writing a new benchmark flow, or reading one comparison's statistics: use `benchmark-design`, and get the flow recording values before admitting it

## Workflow

### 1. Name the series and the change under test

Write down the series (metric × flow × browser × throttle) and, for a re-admission, the commit that holds the change the batch exists to measure. Check that the build the runs measure and the harness they run both contain that commit:

```bash
git merge-base --is-ancestor <change-sha> <ref-the-runs-use> && echo exposed
```

A detector that measures CI builds of `main` while running its harness from a branch needs this check on both. If the change is build-side and not on `main`, build both sides from source and state that scope on every result.

### 2. Check the instrument measures the app

- The timer's clock runs in the browser (or the app, on mobile), not in the test driver, and start and end come from the same clock
- Start and end are points named before any run: a user action and a rendered screen
- Every fixed wait in the interval (mock delay, debounce, harness sleep) is listed with its source and subtracted from the median before δ_block is taken
- For a blocking-time metric, the observation window opens at the trigger, not after it returns
- The metric's resolution (smallest change it can report) is at most a quarter of δ_block

### 3. Smoke one run and run the known-answer check

Dispatch one run with a delay of known size placed inside the timed interval. Pass when every series is measured (no "not installed", "could not measure" or missing-timer lines) and the pooled shift lands within about 0.9 to 1.2 times the injected size. A delay outside the interval, on a request the step does not wait on, or on a response rendered in steps will not move the metric. Fix the lever before counting anything.

### 4. Commit the rule and the batch before the runs

Record, in the PR or the admission record, before the first counted run:

| Parameter | Default |
|---|---|
| Decision rule and its code commit | The detector's scoring code at a named commit |
| Runner budget | Job-minutes the series may use per commit, and for the admission batch |
| Floor or δ_block, in ms | δ_block = 10% of the A/A median less fixed waits, never under 33 ms. A detector floor is about 2 to 3 standard deviations of one batch's mean shift, from a calibration set of that series' own A/A runs |
| Validation A/A runs | At least 60 on distinct commits, separate from the calibration set: 0 pings in 60 bounds the false positive rate under 5% at 95% |
| Recall runs and sizes | 7 runs per size: 7 of 7 gives a one-sided 95% lower bound of 65.2%. ADR 0072's bar is 2 × δ_block. For a detector that pings at a floor, that size sits far above the floor (14 times on Chrome `load`) and says nothing about the band between, which is what recall-first detection buys. Which size certifies a detector series is not yet decided, so run a second size near the floor and report both |
| Exclusion rule | A run that measured nothing is excluded from the counts and replaced on a different commit, and counted toward missingness. A miss is never excluded |

A series that misses recall may be admitted at a larger δ_block, committed before the new recall runs. Its A/A results carry over, since a larger δ_block can only remove pings.

A floor set and validated on the same runs is in-sample. The validation runs come after the floor is committed.

### 5. Run the A/A batch

Run head and base as the same code on distinct commits, after the rule's commit. Report pings over measured runs with the one-sided 95% upper bound (0 of n gives about 3/n). Report how many first-batch flags the confirmation batch removed, since that is what holds the rate down.

From the same runs, check the series' noise (ADR 0072 stage 3): missingness under 1% and not predicted by runner, position or time, since after merge an unmeasured commit is an unseen regression, and one peak in the values (a dip test).

### 6. Run recall at the committed size

Inject the committed delay into the head only, A/A otherwise, so the injection is the only difference. Count every measured run. Report detected over measured, the lower bound, and the pooled shift against the injected size: a shift far from the injected size means the lever did not land where step 3 showed.

Recall here is for a constant added delay. A regression that changes variance or the tail is not covered by this check, so say so in the record.

### 7. Classify and record

| Class | Meaning | ADR 0072 verdict |
|---|---|---|
| GATEABLE | The timer measures the app, and A/A noise, A/A pings and recall all pass | GATE |
| NOT GATEABLE | A criterion was measured and failed | REPORT-ONLY or REJECT, by which check failed |
| NOT ADMITTABLE HERE | Recall cannot be shown on this setup: no lever lands in the interval | REPORT-ONLY until a lever exists |

A detector series that passes alerts. It does not block a merge, and a pass under the detector's floor rule is not a pass under ADR 0072's blocking rule.

Each verdict names its scope: runner, build source (CI build or source-built), throttle setting, harness commit. The record holds the run ids, the scoring commit, and the per-job artifacts downloaded before CI retention deletes them, so every figure can be recomputed. The goal is to identify which series are gateable, not to make every series gateable.

Admission can be lost. A series whose canary false pings climb past its budget, or whose alerts stop matching real regressions when replayed against history (ADR 0072 stage 5), goes back to step 2.

## Recalibrating a detector

Changing a floor, the statistic or the confirmation rule invalidates the old calibration.

1. Re-score the stored A/A and recall runs with the new code at a named commit
2. Agreement with the old rule on those runs is not validation when the two rules coincide on the calibration runner. Add a case where they must differ (for example, a runner twice as slow) and confirm the new rule decides it correctly
3. Set each series' floor from its own A/A runs, in measured ms. A floor from fewer than about 60 runs is provisional, and its record says so
4. A throttled series takes floors from throttled A/A runs, never a scaled unthrottled floor
5. Never a percentage floor on short steps, alone or inside `max(...)`

## Troubleshooting

**Every run errors before measuring.** The harness is likely older than the builds it measures and misses a mock for a newer endpoint. Merge the default branch into the harness branch and rerun the smoke.

**A/A passes but recall is 0 of n.** Check where the injection lands before reading it as a recall failure. A startup busy-wait does not move a click-to-screen step.

**Recall passes with a shift twice the injected size.** The injection landed twice, or the metric sums several steps that each received it. Count only the series the run targets.

**Calibration summary is green.** Check it read a nonzero number of canaries.
