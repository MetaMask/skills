---
name: web-vitals-runtime-metrics
domain: performance
description: Core Web Vitals (INP, TBT) are runtime responsiveness metrics, not just page-load, with measurement limits as CI benchmark gates
---

# Web Vitals as Runtime Metrics

Core Web Vitals (INP, TBT) measure **runtime responsiveness**, not just page load.

- **Page load is less relevant** — an extension popup has no document navigation to time.
- **Runtime interactions matter** — every button click, form submit, confirmation. INP and TBT measure responsiveness during interactions. As CI benchmark gates both have measurement limits: INP is quantized to 8 ms before any harness code sees it, and TBT and every long-task metric read exactly 0 in 60 of 60 Firefox runs.

## Web Vitals and Distributed Tracing Answer Different Questions

| | Web Vitals | Distributed Tracing |
|---|---|---|
| Question | "How did the user perceive it?" | "Which controller caused it?" |
| Scope | user perception | operation attribution |
| Granularity | per-interaction aggregate | per-operation breakdown |

Read them together: Web Vitals for perception, tracing for attribution.
