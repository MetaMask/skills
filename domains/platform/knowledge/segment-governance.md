---
name: segment-governance
domain: platform
description: How MetaMask Extension events are registered in the `Consensys/segment-schema` tracking plan, and why no CI check stops an unregistered event from shipping
---

# Segment Event Governance

## Where the Tracking Plan and the Event Name Enum Live

| Component | Location |
|-----------|----------|
| Tracking plan | `Consensys/segment-schema` → `tracking-plans/metamask-extension.yaml` |
| Event name enum | `shared/constants/metametrics.ts` → `MetaMetricsEventName` enum |
| Review process | `CONTRIBUTING.md` in segment-schema; Data Council review |
| Governance contact | `#metamask-metametrics` in Slack, and a Data Council delegate, who is a required reviewer on each `Consensys/segment-schema` pull request |

## No CI Check Enforces the Tracking Plan

At `e81ed46` nothing in the extension repository checks an event against the tracking plan, so adding a `MetaMetricsEventName` entry, calling `trackEvent` with it and shipping it to production all pass without a `Consensys/segment-schema` registration or a Data Council review.

Two things follow for anyone reading event data:

- The tracking plan and the events in production drift apart, and an unregistered event has no property schema to be validated against, so its properties are whatever its call sites happen to pass.
- The event's billing impact reaches production unreviewed, because the Data Council review that would have weighed it is the step that was skipped.
