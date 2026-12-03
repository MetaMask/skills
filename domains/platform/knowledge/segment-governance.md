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

At `e81ed46` there is **no CI enforcement** in the extension repo. A developer can:

1. Add entry to `MetaMetricsEventName` enum
2. Call `trackEvent` with it
3. Merge and ship to production

...without registering in segment-schema or going through Data Council review.

## Implications

- Schema drift between tracking plan and production events
- No property schema validation for unregistered events
- Billing impact goes unreviewed
- Data Council review is bypassable by omission

## The Missing CI Check

Not filed. It would parse the `MetaMetricsEventName` entries, validate each against `tracking-plans/metamask-extension.yaml`, and fail the build on an event missing from the plan.
