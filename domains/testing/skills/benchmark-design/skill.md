---
maturity: experimental
name: benchmark-design
description: Design, run, and analyze E2E performance benchmarks — session hygiene, per-round reporting, artifact grouping
---

# Benchmark Design

The full statement of the analysis and sort-order rules this skill applies, with worked examples: testing domain `knowledge/benchmark-statistical-hygiene.md`.

## When To Use

- Writing a new E2E benchmark flow
- Interpreting or presenting benchmark results
- Adding new metrics to existing benchmarks
- Diagnosing unexpected benchmark results

## Do Not Use When

- Adding unit, integration, or correctness E2E tests
- Profiling a single user-reported slowdown (use `mms-selector-antipattern-scan`)
- Writing micro-benchmarks outside the E2E harness
- Deciding whether a benchmark series may raise CI regression alerts: use `mms-benchmark-admission`

## Workflow

1. **Design the flow** — target ONE optimization vector per benchmark. Maximize ratio of optimization-affected time to total measured time.
2. **Run reference benchmarks first** in any session — session state degrades over time.
3. **Compute per-round statistics** before pooling. Check each round for stability (CV < 0.3 is a reasonable threshold).
4. **Group artifacts by timestamp**, not filename sort order.
5. **Report the primary analysis** fixed before the runs. Show per-round results as sensitivity, with explicit round attribution.

## Flow Design by Optimization Type

| Optimization | Primary cascade vector | Recommended flow |
|---|---|---|
| Selector memoization | State mutations | Multi-confirmation queue |
| Context memoization | Any state update | Account switching cycle |
| HOC stabilization | Route changes | Rapid route cycling (8+ transitions) |
| Dead code removal | Navigation | Return-to-home timer |

## Session Hygiene

System state degrades over long sessions — background load and memory pressure inflate variance and can **invert** treatment effects.

- Run reference/critical benchmarks first
- If a late round contradicts clean earlier rounds, suspect session degradation before re-running the full suite

## Common Pitfalls

| Mistake | Correct Approach |
|---------|-----------------|
| Pool all rounds before checking per-round stats | Per-round first — late-session noise can invert the treatment effect |
| Sort artifacts by filename | Extract ISO timestamp; sort by numeric time value |
| Benchmark flow that exercises multiple vectors | One vector per flow — mixed flows produce ambiguous signal |
| Choose the reported round after seeing which one shows the effect | Report the primary analysis fixed before the runs. Per-round results are sensitivity, with round attribution |
