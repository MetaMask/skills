---
name: feature-flags
description: >-
  Version-gated remote feature flags. Use when adding, migrating, or
  reviewing a remote or version-gated feature flag, writing a flag
  selector, or gating UI on a flag boolean.
maturity: stable
base: true
---

# Feature flags

Use this skill for remote and version-gated feature flags.

## When to use

- Adding or migrating a remote / version-gated feature flag
- Writing or updating a flag selector
- Gating UI or hooks on a flag boolean
- Reviewing a PR that introduces or changes flag evaluation
- Checking that a flag can roll a feature out, and switch it off, safely

## Workflow

1. Evaluate the flag in a selector. Return a boolean.
2. Map a non-standard remote shape to `{ enabled, minimumVersion }` before the shared helper.
3. Consume that boolean in UI or hooks. Do not re-run version math there.
4. Cover the selector with collocated tests (enabled, disabled, invalid, fallback).

## Rollout and kill switch

A flag that gates a feature has to roll it out to the right versions and turn
it off everywhere. Check these when a flag gates a feature, and when reviewing
one before release:

- **Minimum version.** The remote value carries a `minimumVersion`, so older
  app versions never turn the feature on.
- **Safe fallback.** When remote flags are empty or invalid, the selector's
  fallback keeps an unreleased feature off. A fallback of `true` turns the
  feature on for everyone whose remote value is missing or malformed.
- **Every entry point.** The kill switch gates every way into the feature:
  its routes, deeplink handlers, entry buttons and sections on shared screens,
  and background work started for it (controllers, streams, polls). An entry
  point that does not read the flag is a finding.
- **Off is usable.** With the flag off, the app works and shows no dead
  controls for the feature.
- **Off takes effect at the next fetch.** A kill switch reaches a running app
  only when the client next fetches flags, so do not promise "instantly". Say
  how long it takes (the repo overlay gives the triggers and the cache), and
  for a faster stop make the feature handle its backend failing: hide or
  degrade when the service errors.
