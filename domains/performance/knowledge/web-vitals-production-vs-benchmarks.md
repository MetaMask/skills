---
name: web-vitals-production-vs-benchmarks
domain: performance
description: Web Vitals need different collection in production (web-vitals lib) vs benchmarks (PerformanceObserver); no TBT in prod
---

# Web Vitals — Production vs Benchmarks

Production reports Web Vitals on `visibilitychange`; benchmarks query `PerformanceObserver` on demand.

## Production — `web-vitals` library
- Reports on `visibilitychange` / `pagehide`
- Handles browser quirks, bfcache, session windowing
- Can be built with attribution (performance domain `knowledge/web-vitals-attribution-import.md`)
- Metrics: **INP, LCP, CLS** (not TBT)

**Why no TBT in production:** TBT is cumulative and unbounded — it grows indefinitely over an open-ended session. INP is per-interaction → meaningful for real users. TBT fits bounded flows (benchmarks), not sessions.

## Benchmarks — direct `PerformanceObserver`
- Query on demand (not dependent on page hide)
- Fits an existing [`collectMetrics()`](https://github.com/MetaMask/metamask-extension/blob/b1bca3855bab7a078bd1ba7f3268db76fedce759/test/e2e/webdriver/driver.js) pattern
- Metrics: **INP, LCP, CLS, TBT** (a benchmark flow is bounded, so TBT's total is defined)
