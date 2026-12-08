---
name: metrics-pipeline-design
domain: performance
description: The four layers of the E2E benchmark metric pipeline in metamask-extension, the per-metric sanity bounds each new metric type needs, and where aggregates and per-run samples are each reported.
---

# Metrics Pipeline Design

The symbols named below are `metamask-extension`'s, at [`b1bca38`](https://github.com/MetaMask/metamask-extension/tree/b1bca3855bab7a078bd1ba7f3268db76fedce759).

## Architecture

```
Collector → Runner → Statistics → Reporter
```

| Layer | Responsibility |
|-------|----------------|
| **Collector** | Extract raw metric from browser/extension per iteration |
| **Runner** | Per-iteration capture + aggregation orchestration |
| **Statistics** | Domain-specific filtering, outlier detection, percentiles |
| **Reporter** | Per-run spans (per-iteration granularity) + aggregated structured logs (for dashboards) |

Flow files call the collector and return snapshots alongside timers. No flow file does statistics or reporting.

## Adding a New Metric Type

1. **Create collector** — function returning typed snapshot with nullable fields for unobserved metrics
2. **Define types** — per-run snapshot, aggregated (reuse [`TimerStatistics`](https://github.com/MetaMask/metamask-extension/blob/b1bca3855bab7a078bd1ba7f3268db76fedce759/shared/constants/benchmarks.ts) for numeric fields), summary
3. **Add domain-specific bounds** — each numeric field gets `{ min, max, allowZero }`
4. **Wire into runner** — collect alongside timers, call aggregation
5. **Add reporter** — per-run spans with `setMeasurement`, aggregated summary as structured log

## Per-Metric Sanity-Check Bounds

Generic timer bounds (1ms–120s, zero=invalid) silently discard valid data from other metric types. [`filterBySanityChecks`](https://github.com/MetaMask/metamask-extension/blob/b1bca3855bab7a078bd1ba7f3268db76fedce759/test/e2e/benchmarks/utils/statistics.ts) applies them.

```typescript
// WRONG: CLS values (0–1) all rejected by min=1ms floor
const result = filterBySanityChecks(clsValues); // → empty array

// RIGHT: per-metric bounds
const BOUNDS = {
  inp: { min: 1, max: 30_000, allowZero: false },  // ms
  lcp: { min: 1, max: 60_000, allowZero: false },  // ms
  cls: { min: 0, max: 10,     allowZero: true  },  // unitless ratio
};
```

**Rule:** When adding a new metric type, verify whether existing `filterBySanityChecks` assumptions (ms units, zero=invalid) hold. If not, define metric-specific bounds.

`allowZero` is the distinction: CLS=0 means perfect stability (valid); timer=0ms means measurement error (invalid).

## Split Reporting Path

| Data | Mechanism | Rationale |
|------|-----------|-----------|
| Aggregated statistics (mean, p75, p95) | Structured log | Low cardinality, dashboard-friendly |
| Per-run snapshots | Sentry spans + `setMeasurement` | Preserves per-iteration granularity for inspection. Sentry is not a store for experimental raw data, so a Mann-Whitney U quality gate needs the per-run samples persisted elsewhere |

`tracesSampleRate: 1.0` required in CI so all per-run spans are captured.

## Keeping the Node and Browser Sentry SDKs Apart

CI benchmark scripts run in Node and the extension uses a browser SDK (`@sentry/node` against `@sentry/browser`), so the two resolve to separate lockfile entries and run in separate processes. The remaining exposure is the import target: a module shared between the benchmark scripts and the extension can pick up the wrong SDK at bundle time. Keep the CI SDK a devDependency excluded from extension builds.
