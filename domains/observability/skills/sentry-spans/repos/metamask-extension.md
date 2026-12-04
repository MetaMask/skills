---
repo: metamask-extension
parent: sentry-spans
---

## Key Files

| Content | Path |
|---------|------|
| Sentry trace wrapper | `shared/lib/trace.ts` |
| Trace name enum | `shared/lib/trace.ts` → `TraceName` |
| Traces buffered until MetaMetrics opt-in | `app/scripts/controllers/metametrics-controller.ts` → `bufferedTrace()` |
| Sentry setup + sample rate | `app/scripts/lib/setupSentry.js` → `getTracesSampleRate()` |
| Sentry `user.id` (set to the MetaMetrics `analyticsId`) | `app/scripts/lib/sentry-metametrics.ts` → `metaMetricsIntegration()` |

## Cross-Process Context (UI → Background)

The extension has two Sentry hubs — one in the UI process and one in the background service worker. A trace starting in UI and continuing in background requires explicit context propagation across the RPC boundary:

```typescript
// Serialize at UI call site
const context: SerializedTraceContext = {
  _name: TraceName.MyOperation,
  _traceId: span.spanContext().traceId,
  _spanId: span.spanContext().spanId,
}

// Background receives context, creates child span
trace({ name: TraceName.MyOperation, parentContext: context }, async () => { ... })
```

Without propagation: Sentry shows two disconnected operations. With propagation, the background span joins the UI's trace under whichever UI span was active at the call, which is not necessarily the span that caused it. `submitRequestToBackground` attaches a context only when a UI span is active at call time. Without one, `createMetaRPCHandler` runs the handler with no `rpc.handler` span and outside the UI's trace.

The serialized context carries no sampled flag, so the background continues every propagated trace as sampled. `tracesSampler` then keeps the background span at rate 1 unless a per-name override or a ceiling applies, so background spans can be stored for a trace whose UI root was sampled out.

The UI and background timestamps do not share a clock. In 17 of 96 measured traces they disagreed by up to 67 minutes, so a duration computed across the boundary is not reliable.

## Span Tags, Data and Measurements

`trace()` routes `tags` by the type of each value, and the field name does not show the split. Non-numeric values reach `scope.setTag` in [`initScope`](https://github.com/MetaMask/metamask-extension/blob/e24e5a017af7a84eeaac7f4f6053eb83cd237f5c/shared/lib/trace.ts#L618-L626). Numeric values never become tags: [`initSpan`](https://github.com/MetaMask/metamask-extension/blob/e24e5a017af7a84eeaac7f4f6053eb83cd237f5c/shared/lib/trace.ts#L635-L643) passes them to `sentrySetMeasurement(key, value, 'none')` so they can be queried numerically, which also means a numeric tag will not match a tag filter.

`trace()` takes `data` as well, and it becomes the span's `attributes` at creation in [`startSpan`](https://github.com/MetaMask/metamask-extension/blob/e24e5a017af7a84eeaac7f4f6053eb83cd237f5c/shared/lib/trace.ts#L536-L560).

`endTrace()` takes its own `data` and applies it with `span.setAttribute` immediately before ending the span, at [trace.ts L303-L308](https://github.com/MetaMask/metamask-extension/blob/e24e5a017af7a84eeaac7f4f6053eb83cd237f5c/shared/lib/trace.ts#L303-L308).

`scope.setTag` is called in one place in the file and `initScope` runs only from `startSpan`, so no path adds a tag after start. A value that must be a tag has to be known when `trace()` is called.

## `endTrace()` No-Ops

The pending trace is keyed `<name>:<id>`, with `id` defaulting to `'default'` ([trace.ts L125](https://github.com/MetaMask/metamask-extension/blob/e24e5a017af7a84eeaac7f4f6053eb83cd237f5c/shared/lib/trace.ts#L125), [L596-L605](https://github.com/MetaMask/metamask-extension/blob/e24e5a017af7a84eeaac7f4f6053eb83cd237f5c/shared/lib/trace.ts#L596-L605)). [`endTrace`](https://github.com/MetaMask/metamask-extension/blob/e24e5a017af7a84eeaac7f4f6053eb83cd237f5c/shared/lib/trace.ts#L292-L301) looks that key up in `tracesByKey`, and on a miss it logs `No pending trace found` and returns without ending anything. A mismatched `id` between `trace()` and `endTrace()` produces no span and no error, so nothing reaches Sentry and the case is indistinguishable there from a span that was never started.

[`startTrace`](https://github.com/MetaMask/metamask-extension/blob/e24e5a017af7a84eeaac7f4f6053eb83cd237f5c/shared/lib/trace.ts#L442-L468) writes `tracesByKey` unconditionally, so a second `trace()` under the same name and `id` overwrites the first entry. The first span becomes unreachable by `endTrace` and never ends. Concurrent traces sharing a name need distinct `id` values.

The `data` block in `endTrace` is additionally guarded on `pendingTrace.span`, which is `null` when `globalThis.sentry` is absent ([trace.ts L693-L704](https://github.com/MetaMask/metamask-extension/blob/e24e5a017af7a84eeaac7f4f6053eb83cd237f5c/shared/lib/trace.ts#L693-L704)). That is the Sentry-not-loaded case, not the sampled-out case.

## Spans Lost to Refused `keepalive` Fetches

A span that was sampled, ended and sent can still never reach Sentry, because Chrome refused the `fetch` carrying it. Like an `endTrace()` no-op, the span is then indistinguishable in Sentry from one that was never started.

Chrome fails a `fetch` with `keepalive: true` when its body plus the bodies of the fetch group's still-in-flight `keepalive` requests exceeds 64 KiB ([Fetch spec](https://github.com/whatwg/fetch/blob/d6b1dec85d149401525a3b0f16fe1022a8733218/fetch.bs#L6191-L6212), [Chrome 137 check](https://chromium.googlesource.com/chromium/src/+/e0ac9d12dff5f2d33c935958b06bf1ded7f1c08c/third_party/blink/renderer/platform/loader/fetch/resource_fetcher.cc#2670)). A request stays counted until its body finishes: Chrome subtracts its bytes in [`HandleLoaderFinish`](https://chromium.googlesource.com/chromium/src/+/e0ac9d12dff5f2d33c935958b06bf1ded7f1c08c/third_party/blink/renderer/platform/loader/fetch/resource_fetcher.cc#2493) and [`HandleLoaderError`](https://chromium.googlesource.com/chromium/src/+/e0ac9d12dff5f2d33c935958b06bf1ded7f1c08c/third_party/blink/renderer/platform/loader/fetch/resource_fetcher.cc#2567).

`@sentry/browser` 10.53.0 sets `keepalive` while its own pending count is at most 60,000 bytes and under 15 requests, and subtracts a request's bytes in the `finally` after `await nativeFetch(...)`, which settles at the response headers ([`fetch.ts`](https://github.com/getsentry/sentry-javascript/blob/05489b83e7920fc4ce47a530054c5558c1704a45/packages/browser/src/transports/fetch.ts#L40-L61)). It stops counting before Chrome does, so under volume it sets `keepalive` on a request Chrome refuses. The refused `fetch` rejects with `TypeError: Failed to fetch`, and the transport [records a `network_error` dropped-event outcome and rethrows](https://github.com/getsentry/sentry-javascript/blob/05489b83e7920fc4ce47a530054c5558c1704a45/packages/core/src/transports/base.ts#L98-L102) with no retry, so the spans in that envelope are gone.

Span streaming (`traceLifecycle: 'stream'`) sends many small envelopes, so almost every request qualifies for `keepalive`: 514 of 541 requests in the measured runs, against 145 of 752 on `main`. In the service worker, 12 runs with `keepalive` on lost 21 request-named spans, all on refused fetches, and 6 runs with it forced off lost none ([evidence record](https://majorlift-artifacts-share.s3.us-west-1.amazonaws.com/public/metamask/pr-48082/ev48082-20261203/README.md), Chrome 137.0.7151.119, `@sentry/*` 10.53.0).

The extension sets `keepalive: false` through `transportOptions.fetchOptions` when running in the service worker. The SDK spreads `options.fetchOptions` after its own `keepalive` value, so the option wins ([`makeTransport`](https://github.com/MetaMask/metamask-extension/blob/a2ab0f6381306a76047d7c8ed72f21618d746b18/app/scripts/lib/sentry-make-transport.ts#L23-L29), [`fetch.ts` L40-L41](https://github.com/getsentry/sentry-javascript/blob/05489b83e7920fc4ce47a530054c5558c1704a45/packages/browser/src/transports/fetch.ts#L40-L41)). Pages keep the SDK default. Not measured: how many requests the service worker loses without `keepalive` when Chrome stops it mid-request, and whether a page reaches the quota.

## Debounced Background State Update

`sendUpdate` is a debounced wrapper, `MILLISECOND * 200` with `{ maxWait: SECOND }`, assigned in the controller constructor at [metamask-controller.js L465-L469](https://github.com/MetaMask/metamask-extension/blob/e24e5a017af7a84eeaac7f4f6053eb83cd237f5c/app/scripts/metamask-controller.js#L465-L469). The underlying [`privateSendUpdate`](https://github.com/MetaMask/metamask-extension/blob/e24e5a017af7a84eeaac7f4f6053eb83cd237f5c/app/scripts/metamask-controller.js#L6218-L6220) is what emits `update` with `this.getState()`.

A UI loading flag flips when the RPC response arrives, but the data reaches the Redux store only on that debounced update. A span ending on a loading flag therefore excludes up to 1 s plus render (200 ms after the last state change, capped by `maxWait`), and measures time to response under a time to content name.

## Sentry Sample Rate

```bash
grep -n "tracesSampleRate" app/scripts/lib/setupSentry.js
# The fallback rate. tracesSampler (app/scripts/lib/sentry-traces-sampler.ts) takes precedence over it
```

## Sentry Traces Explorer Query (Volume Estimation)

```
Environment: production | Time range: 30 days | Mode: aggregate
Query: span.op:http.client span.description:*{endpoint}*
Group by: span.description, transaction
Sort: -count(span.duration)
```

The sample population is MetaMetrics opted-in users only: the Sentry integration drops every event unless `consentDecisionMade && optedIn`, and Segment gates differently. Attribution across the two pipelines therefore holds at install granularity, not per session.
