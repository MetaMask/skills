---
name: benchmark-detection-tradeoffs
domain: performance
description: >
  Why post-merge benchmark detection on the extension is built the way it is:
  recall before precision, paired base/head jobs, floors in measured
  milliseconds, a confirmation batch, throttled and scheduled runs. Each choice
  with the alternative it rejected, in statistical terms and in what it means
  for an engineer. Consult before changing a detector's floors, statistic,
  pairing or schedule, or before admitting a new series.
---

# Benchmark Detection Tradeoffs

Each section states a choice, the alternative it rejected, and why, first as the statistical quantity and then as the engineering consequence. Every number has its source beside it. What was tried and failed is in `knowledge/benchmark-admission-failures.md`. The procedure that applies all of this is the `benchmark-admission` skill.

Terms follow the Benchmark Admission Gate ADR ([`MetaMask/decisions#314`](https://github.com/MetaMask/decisions/pull/314), open, status **Proposed** and decision outcome undecided as of 2026-12-01). Treat its stage bars as a proposal, not a ratified standard.

| Term | Meaning |
|---|---|
| Series | One metric of one flow on one browser (and one CPU throttle setting) |
| A/A comparison | Head and base are the same code. Any ping is a false positive |
| δ_block | The smallest regression a series is asked to catch, in its own unit. In the admission gate ADR: 10% of the A/A median after fixed waits are subtracted, never under 33 ms |
| Floor | The smallest shift, in ms, that can raise a ping on the main-commit detector |
| Recall | Share of injected regressions of known size that the rule catches |
| Known-answer check | Inject a delay of known size inside the timed interval and confirm the metric moves by that amount |

## Recall before precision, because detection is post-merge

The decision of the extension's performance quality-gate effort, recorded 2026-11-25 when it dropped per-PR blocking. It is that effort's policy, not the admission gate ADR's, whose deciders have not ruled:

> Run benchmarks per-commit on main. Prioritize recall (better sensitivity, less false negatives) over precision (better stability, less false positives) and CI time. Very different tradeoff compared to blocking per-PR, which means stricter requirements for precision (→ admission gate) and CI time. Noisiness/flakiness is under control for gateable flows. Verified over thousands of runs. Complement with batched, scheduled runs for even more sensitive detection at higher CI time budget.

- **Statistics:** a lower false negative rate is bought with a higher false positive rate, at fixed runs.
- **Engineering:** a false ping after merge costs a triage of one Slack message. A false block before merge costs an author a day. Either, often enough, teaches the team to ignore the channel. So a post-merge detector pings at a floor far below δ_block: 13.5 ms on Chrome `load`, where the admission gate ADR's 10%-of-median rule puts δ_block at 96.37 ms.
- **What this does not change:** a series still has to pass A/A runs and a known-answer check before its pings are trusted.
- **What A/A runs measure:** the false positive rate, pings on unchanged code. Precision, the share of pings that are real, also depends on how often commits actually regress, which has not been measured. A low false positive rate per series does not by itself keep the channel credible.
- **The size recall is measured at matters.** The detector's case rests on catching shifts between the floor and δ_block (13.5 to 96 ms on Chrome `load`). Recall measured only at 2 × δ_block says nothing about that band.

## Paired jobs, not unpaired runs

Each detector job runs the base build and the head build alternately, in one sequence of browser sessions on one runner (`.github/scripts/main-detector/README.md` on metamask-extension `main`).

- **Statistics:** pairing removes between-job variance, the part of a series' variance that comes from which machine a job lands on, from the comparison.
- **Engineering:** hosted runners differ in CPU model and load from job to job, and an unpaired comparison reads that as a regression. Re-scoring the November 2026 paired admission data as if unpaired, one head run against stored base runs at main's CI cost, caught 39% of injected regressions (549 of 1,401) and blocked 5.6% of unchanged comparisons. Eight head runs reached 74% and 2.2%. Only eight runs with every job on one CPU model matched pairing, at about twice the CI time.
- **Rejected:** comparing a head run with a stored baseline. Cheaper per commit, and it cannot separate a runner from a regression.
- **Not chosen:** a dedicated pool of one CPU model, which the admission gate ADR's infrastructure requirements describe. That pool is an infrastructure decision, not something a benchmark change can provide.

## Floors in measured milliseconds, never in percent

The detector's floors are absolute, in ms: Chrome `load` 13.5, Chrome `uiStartup` 16.1, Firefox `load` 34.9, Firefox `uiStartup` 41.5 (`score.mts` `DEFAULT_CONFIG`).

- **Statistics:** run-to-run noise has a component that does not scale with the series' length (timer resolution, scheduling jitter). A relative threshold shrinks below that component on short series and grows needlessly loose on long ones.
- **Engineering:** 1.5% of a 30 ms step is under timer jitter. The percentage thresholds this replaced reported a 15.8 ms step as +582% and an 8.5 ms step as +1045%.
- **Measured, not converted:** each job's shift is the head's mean less the base's mean, in ms. A shift measured as a percentage and converted to ms with a fixed median is the same percentage rule printed in ms: on runners twice as slow, a real 54 ms shift printed as 27 ms.
- **Absolute floors hold for δ_block too.** Known-answer legs on the paired runner stopped landing inside their 0.9 to 1.2 × K band below a δ_block of about 30 ms, so an absolute floor has to sit above that, and the admission gate ADR's 33 ms does.

## A floor from A/A noise, with a bound and a confirmation batch

- **Statistics:** a shift pings only when it reaches the floor, its one-sided 95% bound excludes zero, and a second independent batch agrees in direction. The live floors are fixed ms constants that equal 1.5% (Chrome) and 2% (Firefox) of the calibration medians 902, 1073, 1744 and 2075 ms. Against the standard deviation of one batch's mean shift on 100 A/A runs (4.8, 5.2, 15.6 and 22.6 ms, 2026-11-20) they are 2.8, 3.1, 2.2 and 1.8 SD. For a new series the README sets its own floor at about 2 to 3 SD from its own A/A runs, so a new series and the incumbents are not set by the same rule. A loud tier sits at 5% of the base median.
- **In-sample:** the floors were set from the same 100 A/A runs that then showed 0 pings. The out-of-sample checks are 30 separately built no-op pairs (0 pings) and the 1-in-10 canaries since.
- **Engineering:** a commit has up to eight first-stage tests (2 browsers, 2 metrics, 2 directions), so the per-test 95% bound alone would ping often. Without the confirmation batch, 5 of those 100 A/A runs would have pinged, all on Firefox. With it, none did (upper bound 2.95%). The second batch runs on about 9% of real commits and roughly doubles their cost: 82.9 job-minutes for one batch, 166.7 for both.
- **The detector's rule is not the ADR's blocking rule.** The admission gate ADR blocks when the lower bound exceeds δ_block. The detector pings when the shift reaches the floor and the bound excludes zero. Passing one rule's bar says nothing about the other's.

## Throttled CPU runs, with their own floors

A daily run of the startup presets at 2× CPU throttling (MetaMask/metamask-extension#48156, open as of 2026-12-01).

- **Statistics:** throttling scales CPU-bound work and leaves network and fixed waits alone, so it raises the share of the interval a code change can move.
- **Engineering:** a blocking task that a fast runner finishes in under 50 ms is invisible to blocking-time metrics, and at 2× it can cross. Throttled medians are about twice the unthrottled ones, so a floor taken as a percentage of the median would double. Floors for a throttled series come from throttled A/A runs, in ms, never from scaling the unthrottled floor.
- **Measured:** 7 throttled A/A runs, 0 pings on both presets. 7 injected runs at 147 ms, all pinged on both presets, pooled shifts 120 to 159 ms. Seven A/A runs cannot set a floor: the 95% interval on a standard deviation from n = 7 spans 0.64 to 2.2 times the estimate. The throttled floors are provisional.

## Scheduled batches beside per-commit runs

- **Statistics:** more iterations per comparison lower the minimum detectable effect (MDE), and a comparison across many commits accumulates shifts each too small to see alone.
- **Engineering:** per-commit runs cannot see a drift made of many commits each under the floor. A scheduled comparison against a pinned reference build can, at the cost of attribution: a ping names a range, and finding the commit takes about five bisection steps of paired runs over 17 to 32 commits.
- **Drift is reported, not blocked.** No single change carries it. The first drift run (Actions run 46011127053) found `main` faster than its reference: Chrome `uiStartup` −170 ms.
- **Calibration costs no new runs.** One in ten identical-build commits already runs as an A/A canary (README on `main`), so a weekly summary of canary pings measures the live false positive rate. Pairing cancels a runner's level shift. It does not cancel a change in its variance, which absolute floors are sensitive to, so the summary is kept.

## Source-built pairs when the change is in the build

- **Statistics:** none. This is exposure: a run measures only the code it builds.
- **Engineering:** the detector measures `main`'s CI builds and runs the harness from the workflow's branch. A change that needs a build-side edit (for example a LavaMoat scuttling exemption that in-page timers need) cannot be measured from a copy branch, because the copy supplies the harness and not the build. Build both sides from source with the change applied, and state that scope on every result.

## In-page timers, not harness timers

- **Statistics:** a timer whose clock runs in the test driver adds the driver's round trips and polling to every sample, which inflates the variance and adds a fixed offset.
- **Engineering:** the same bridge step read 432.5 ms on the harness timer and 231 ms on the in-page timer ([Actions run 46585692478](https://github.com/MetaMask/metamask-extension/actions/runs/46585692478)). On the paired runner, in-page step timers left 4 to 10 ms between shift and lower bound on A/A runs. Harness timers on a different runner left 35 to 72 ms, so that figure carries the runner as well as the timer. Stage 2 of the admission gate ADR requires the clock in the browser for this reason.
