---
repo: metamask-extension
parent: error-reporting
---

# Error Reporting — MetaMask Extension

Read at `metamask-extension` `ac50d7d6a8` (`origin/main`). The `observability`
domain note `knowledge/error-reporting-paths.md` has the source behind the
uncaught-error and `beforeSend` points below.

## Entry points

| Use | Call | What it does |
|---|---|---|
| Report to Sentry | `captureException(error, hint?)` from `shared/lib/sentry.ts` | Logs the error with `console.error`, then reports it. Returns `undefined` when Sentry is not initialized. Do not log the error again |
| Message event | `captureMessage(message, context?)` from `shared/lib/sentry.ts` | Has no stack trace, so Sentry groups it by message. Prefer `captureException` with an `Error` for a failure |
| Wrap with a cause | `createSentryError(message, cause)` from `shared/lib/error.ts` | A new `Error` with a stable message and the original as `cause` |
| Read a message from an unknown value | `getErrorMessage(error)` from `shared/lib/error.ts` | Prefers `cause.message` when there is one |
| Expected error to Segment | `AnalyticsController.trackErrorAsAnalytics` in the background, `useAnalytics().trackErrorAsAnalytics` in the UI | Payload, sampling and the session cap are in the `analytics` skill's Extension overlay |
| Render crash | `ui/components/app/error-boundary/error-boundary.tsx` | Reports with `captureException(error, { extra: errorInfo })` |

## Already reported without a catch

`Sentry.init` keeps the SDK's default integrations, so in a page context an
uncaught throw and an unhandled rejection are reported with no code at the
throw site. Whether the MV3 service worker scope does the same has not been
verified. Do not assume it.

So `.catch(console.debug)` on a path that used to throw does not soften a
crash: it deletes the only report. The catch that keeps the signal reports:

```ts
import { captureException } from '../../../shared/lib/sentry';

somethingAsync().catch((error) => {
  captureException(error);
});
```

## When nothing is sent

`metaMetricsIntegration` (`app/scripts/lib/sentry-metametrics.ts`) drops every
event until the user has made a consent decision and opted in.

## What changes on the way out

`setupSentry` (`app/scripts/lib/setupSentry.ts`):

- `ignoreErrors: IGNORED_ERROR_MESSAGES` drops an event whose message or last
  exception value matches an anchored, exact pattern (today, the browser
  shutting down). An ignored error wrapped as another error's `cause` is not
  dropped, so do not wrap errors that are meant to be ignored.
- `beforeSend` runs `rewriteReport`, which removes URLs and EVM addresses from
  error messages, addresses from breadcrumbs, `extra` and `contexts`, and
  rewrites stack-frame URLs. Tags are not in that list.
- A `beforeSend` that returns `null` also skips the session update, so a
  session whose only crash was dropped stays healthy in release health. A
  client-side filter for errors should say so.

## Tests

Mock `shared/lib/sentry` and assert `captureException` was called once with an
`Error`. For an expected failure, assert it was not called and that the UI
still reacts. `analytics` (Extension overlay, and the reference
implementation in metamask-extension#48523) shows both sides for an error that
moved to Segment.
