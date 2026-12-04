---
name: benchmark-admission-failures
domain: performance
description: >
  Approaches to benchmark regression detection and admission that were tried
  on the extension and failed, each with the evidence: percentage floors on
  short steps, a millisecond floor that was a percentage in disguise, harness
  clocks, measuring a tree without the change, unpaired gating, levers that
  miss the timed interval, and others. Read before proposing a detector rule,
  a floor, a lever or an admission batch, since each of these reads as a
  reasonable fix.
---

# Benchmark Admission Failures

Each entry is an approach that looked right, what it did, and what replaced it. Every one of them reads as a reasonable proposal, which is why a successor tends to make it again. The choices that replaced them, with their reasons, are in `knowledge/benchmark-detection-tradeoffs.md`.

## Rules and floors

**Percentage thresholds on short steps.** A relative threshold inflates every change on a step with a small base: a 15.8 ms step reported +582%, an 8.5 ms step +1045%. This failure is why the admission gate exists. Floors are absolute, in ms. A percentage is not a fix for a short step's threshold in any form that lets it fall below the absolute minimum, such as `max(10% of median, K-leg precision)` with nothing holding it at 33 ms. The Benchmark Admission Gate ADR ([`MetaMask/decisions#314`](https://github.com/MetaMask/decisions/pull/314), open, status **Proposed** and decision outcome undecided as of 2026-12-01) keeps that minimum in its δ_block, the smallest regression a series is asked to catch.

**A millisecond shift computed as a percentage of a fixed median.** It prints in ms and decides exactly as the percentage rule it replaced. On runners twice as slow, a real 54 ms shift printed as 27 ms. Re-scoring 194 stored runs gave the same 194 decisions under both rules, and that agreement was an algebraic identity on the calibration runner, not evidence the new rule worked. A new rule is validated on a case where it and the old rule must differ (here, a fixture with a runner twice as slow), never on agreement alone. Replaced by measured ms: each job's head mean less its base mean.

**Unpaired comparison at main's CI cost.** One head run against stored base runs caught 39% of injected regressions and blocked 5.6% of unchanged comparisons. Replaced by paired base/head jobs on one runner.

**Counting recall at a size the bar does not name.** Five injected runs at 40 ms all pinged and were reported as meeting a recall bar set at 2 × δ_block on Chrome `load` (192.74 ms). They were also added on top of real commits, so each shift mixed the commit's own effect with the injection. Commit the recall size before the runs, inject on A/A pairs so the injection is the only difference, and record the size in each run. A size near the detector's floor is informative in its own right: it is the band recall-first detection exists for.

**Recall run until it passes.** Dispatching recall runs until enough detect, or replacing a miss with a fresh run, inflates the lower bound. Fix the number of runs before the first one, count every measured run, and exclude only runs that measured nothing, each replaced on a different commit.

## Instruments

**Harness-clocked step timers.** A step timed from the test driver includes WebDriver round trips and polling. The same bridge step read 432.5 ms on the harness timer and 231 ms in the page. Replaced by in-page step timers whose start and end are read from the page's clock.

**A long-task window opened after the click.** Two asset flows reset their long-task observer after the triggering click returned, so work in the click handler was never counted: 41 to 47 of 90 control runs had a shift of exactly 0, and holds that moved the step timer by about 65 ms moved the blocking series by 0. The window opens at the trigger.

**Levers that do not land in the timed interval.** A known-answer check is only as good as where the delay lands.
- The detector's `inject_head_ms` busy-waits once when the UI entry script loads. It moves startup metrics and leaves every click-to-screen step untouched.
- A network delay on a response the step does not wait on moves nothing: a 73 ms delay on historical prices moved the asset chart step by +2.0 ms, because the step no longer waits on that request.
- A response the UI renders in steps does not scale: a 72 ms search delay moved the token search step by +2.0 ms, and 150 ms moved it by +203.5 ms. No delay planted the target size.

Confirm the metric moves by the injected amount on one smoke run before counting any recall run.

## Exposure

**Measuring a tree without the change.** A re-admission of fixed critical-user-flow timers dispatched 107 runs, about 166 runner-hours, on a tree that held neither fix, and classified every series as not admittable. It had measured the unfixed harness timers. Before any batch, name the change it exists to measure and check that both the build and the harness the runs use contain it (`git merge-base --is-ancestor <change> <ref>`).

**A copy branch supplies the harness, not the build.** The detector runs its harness from the workflow's branch and measures `main`'s CI builds. A timer that needed a LavaMoat scuttling exemption in the build failed to install in every iteration ("MutationObserver unavailable ... inaccessible under scuttling mode"), so all 12 series it fed were unmeasured. Build both sides from source with the change, and say so on the result.

**A harness branch behind `main`.** Builds of newer commits call endpoints an older harness does not mock. The extension then logs a console error, the session fails, and the job ends "Retry limit reached". Such a run measured nothing: exclude it and replace it, never count it as a miss. Merge `main` into a copy branch before dispatching from it.

## Operations

**A calibration summary that passes on no data.** A weekly summary of A/A canaries exited green with 0 canaries read. Post-merge, a broken canary path looks identical to a quiet week. A summary fails when it read nothing.

**A negative control on byte-identical builds.** A comment-only change usually builds to identical files, so a no-op pair of separately built commits is an A/A comparison across two build runs. It tests the build-and-detect pipeline, not a different property of the rule. Report it as that.

**Floors from a handful of runs.** Seven throttled A/A runs gave a 95% interval on the standard deviation of 0.64 to 2.2 times the estimate. Unthrottled floors came from 100 A/A runs. A floor set from a few runs is provisional, and labeled so.
