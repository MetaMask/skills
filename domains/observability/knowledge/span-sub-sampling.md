---
name: span-sub-sampling
domain: observability
description: Deterministic per-trace sub-sampling for high-frequency custom spans — span sub-rate, traceId-hash bucketed
---

# Span Sub-Sampling

Durable fix for a custom span that fans out and eats the span budget. Gate the span with a per-trace sub-rate, keyed on the trace id so every gated span in a trace is kept-or-dropped together. Source: [PR #39891](https://github.com/MetaMask/metamask-extension/pull/39891) (`shared/lib/wrapper-sampling.ts`).

## Rate Math

```
effective rate = sample rate of the trace context the span joins × span sub-rate
```

- A span that joins its own realm's head-sampled trace inherits the global `tracesSampleRate` (extension prod: 0.5%), so the sub-rate cuts on top: `0.5% × 1% = 0.005%`.
- A span that joins a context propagated as sampled inherits a rate of 1, not the global rate. The extension background reads the sampled flag from the propagated `traceparent`: under a sampled UI span it always records the `rpc.handler` span, with no sub-rate, and under an unsampled one it records none. A dispatch with no UI context roots its own `rpc.handler` trace at the global rate, with no sub-rate, and admits the `messenger.call` spans nested in it. A per-name override, remote or static, is read before the parent's decision and is capped by the remote `sentry.tracesSampleRate` ceiling; an inherited decision is not.
- PR #39891 ships a sub-rate of 0.5% (`WRAPPER_SAMPLE_RATE = 0.005`) — a conservative pilot — and names 5% as the step-up once the denylist is confirmed effective in production.

Pick the sub-rate from how many sampled traces the metric needs to stay useful — not from the quota alone. Too low and the metric goes dark.

## Pattern

```ts
const WRAPPER_SAMPLE_RATE = 0.005;

// Deterministic: same answer for the same traceId, so every gated span in a
// trace is kept or dropped together. The trace's root is sampled before this runs.
export function shouldSampleWrappers(traceId: string | undefined): boolean {
  if (!traceId || traceId.length < 8) {
    return false;
  }
  const hashBucket = parseInt(traceId.slice(0, 8), 16) % 10000;
  return hashBucket < WRAPPER_SAMPLE_RATE * 10000;
}
```

**Why deterministic, not `Math.random()` per call:** independent per-span sampling shreds a trace into partial waterfalls (some spans present, siblings missing) — useless for attribution. Hashing the trace id makes keep/drop the same for every gated span in the trace. In the extension a gated span starts only under an active span and takes that span's sampling decision, so the hash thins traces already kept at their root and never keeps a gated span whose root was dropped.

## Gate Order (cheapest check first)

```ts
let traceId: string | undefined;
try {
  traceId = sentryGetActiveSpan()?.spanContext().traceId;
} catch {
  // The span may have ended or be invalid. A tracing failure must not escape
  // into the work itself, so fall through with no trace id.
}
if (!traceId || isReadOnlyAction(action) || !shouldSampleWrappers(traceId)) {
  return doWorkWithoutSpan();
}
return trace({ name, op, data }, doWorkWithSpan);
```

1. No active trace → no span.
2. Denylist → skip noise (below).
3. Sub-sample miss → skip this trace's spans.

## Denylist: cut before you sample

Drop spans with no timing/attribution signal before sub-sampling. In PR #39891, read-only verbs are ~90% of `messenger.call` volume:

```ts
const READ_ONLY_VERB = /^(?:get|has|find|is|peek)(?:[A-Z]|$)/u;
```

The denylist covers `messenger.call` only. `rpc.handler` spans pass neither the denylist nor the sub-sample gate: one rooted by a dispatch with no UI context is sampled at `tracesSampleRate`, and one under a sampled UI span is always recorded. 34.9% of them were read-only in one recorded measurement.

Removing ~90% of volume before the sample multiplies headroom — a higher sub-rate then yields the same span budget, so kept traces are denser and more useful.

## Where the Gate Goes

- **Consumer (extension):** spans go through `trace()`. Gate at the call site, or for a whole span family inside the wrapper. `traceId` from `sentryGetActiveSpan()?.spanContext().traceId`.
- **Controller package (core):** controllers call an injected `trace` callback. Gate in the package's trace util or the callback so every consumer inherits the cap. Pull the trace id from the controller's tracing context, not a fresh Sentry import.

## Kill Switch

**For anything the sampler sees, the per-name rate is the kill switch** — a remote name-to-rate map pins a transaction to zero at the next Sentry init, on every build that reads the flag, with no release. Do not add a bespoke env flag to get that. Where entries carry an expiry, as mobile's do, the pin lapses when it passes and the name returns to its normal rate, so the entry has to be renewed for as long as the cut is wanted ([`getRemoteTraceSampleRate`](https://github.com/MetaMask/metamask-mobile/blob/a56cf669bd9ae5a96e01307b2dbd708163243c28/app/util/sentry/utils.ts#L691-L695) returns `undefined` past `expiresAt`, and the sampler falls back to `parentSampled ?? tracesSampleRate`).

An env flag still earns its place for what the rate cannot reach. A span handed an explicit parent is a child span, and no `tracesSampler` call is made for it. And a flag can remove the wrapping itself rather than sample its output: PR #39891's `SENTRY_DISTRIBUTED_TRACING_DISABLED` returns the messenger un-wrapped, so the hot path pays nothing at all — a different thing from emitting fewer spans.
