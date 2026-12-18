---
repo: metamask-mobile
parent: error-reporting
---

# Error Reporting — MetaMask Mobile

Read at `metamask-mobile` `7ed0e724102` (`origin/main`). Check the files again
before relying on a detail that matters to the change.

## Entry points

| Use | Call | What it does |
|---|---|---|
| Report to Sentry | `Logger.error(error, options)` from `app/util/Logger` | Sends `captureException` with the options below. Takes an `Error`; a string or object is wrapped as `new Error(JSON.stringify(value))` inside `Logger`, so the stack points at `Logger`, not at your code |
| Breadcrumb | `Logger.log(...args)` from `app/util/Logger` | Adds a breadcrumb whose message is `JSON.stringify(args)`, sent with the next event. Not scrubbed (see below) |
| Normalize a caught value | `ensureError(error, 'Caller.method')` from `app/util/errorUtils.ts` | Returns an `Error` unchanged. `null` or `undefined` becomes `Unknown error (no details provided) [Caller.method]`; anything else becomes `new Error(String(error))`. The label is used only for `null` and `undefined` |
| Expected error to Segment | `trackErrorAsAnalytics(type, errorMessage, otherInfo?)` from `app/util/metrics/TrackError/trackErrorAsAnalytics` | Sends `Error occurred` with `error: true`, `type`, `errorMessage` and `otherInfo`, for 1% of users, picked by analytics ID (`EXPECTED_ERRORS_PORTION_TO_TRACK`; 100% in development). Make `type` unique to the failure case |
| Render crash in a section | `ComponentErrorBoundary` (`app/components/UI/ComponentErrorBoundary`) | Reports with `Logger.error`, or with `trackErrorAsAnalytics` when `dontTrackAsError` is set. Renders `null` after a crash, so give the user a fallback through `onError` |
| Render crash in the app | `app/components/Views/ErrorBoundary` | The error screen. Reports, and lets the user send feedback |
| Controllers in the Engine | `messenger.captureException?.(error)` | The root messenger gets `@sentry/react-native`'s `captureException` (`getRootExtendedMessenger` in `app/core/Engine/types.ts`), and child messengers inherit it |
| A critical error before the user was asked for consent | `captureExceptionForced(error, extra)` in `app/util/sentry/utils.ts` | Re-initializes Sentry as enabled, reports, then resets it. The error screen uses it for onboarding errors. Not for ordinary errors |

Most of the app reports through `Logger.error`. A direct import of
`captureException` from `@sentry/react-native` skips `Logger`'s consent check
and development short-circuit (below), so prefer `Logger.error` in app code.

## `Logger.error` options

Use the object form. The legacy form (loose keys such as
`{ feature: 'perps' }`) lands in extras, which cannot be searched.

```ts
import Logger from '../../../util/Logger';
import { ensureError } from '../../../util/errorUtils';

try {
  await submitOrder(params);
} catch (error) {
  Logger.error(ensureError(error, 'OrderService.submitOrder'), {
    tags: { feature: 'perps', provider: 'hyperliquid', operation: 'submitOrder' },
    context: {
      name: 'perps_order',
      data: { orderType: params.orderType, step: 'submit' },
    },
  });
  // Then set the error state or rethrow. If you rethrow, make sure the caller
  // does not report the same error again.
}
```

- `tags` become Sentry tags (values are stringified). They are searchable.
- `context` becomes `scope.setContext(name, data)`. The `LoggerErrorOptions`
  JSDoc says context is searchable; Sentry's documentation says it is not. Put
  anything you filter on in `tags`.
- `extras` are shown on the event and cannot be searched.

Follow the tag names a feature already uses:

- Perps: `docs/perps/instrumentation.md`, "Error reporting". Tags `feature`
  (`PERPS_CONSTANTS.FeatureName`), and where known `provider`, `network`,
  `operation`, `action`, `component`. Failed retries from the error screen add
  breadcrumbs, not events.
- Predict: `docs/predict/predict-sentry-performance.md`, "Tags vs Data" and
  "Error Logging Integration".

## Classifying a failure

- **User rejection:** `isUserRejectedError(error, fallbackMessage)` from
  `app/util/errorHandling/isUserRejectedError.ts`. It matches a message that
  contains `user rejected`, `user denied` or `user cancelled` (any case), or
  code `4001` (`app/util/middlewares.js`). It returns `false` when the message
  it ends up with is empty, even with code `4001`, so pass a non-empty
  `fallbackMessage`: `isUserRejectedError({ code: 4001 }, '')` is `false`.
- **Offline and connectivity:** there is no shared matcher in `app/util` yet.
  The messages differ by stack, so a check for `'Network request failed'`
  alone misses Android:
  - Android (Cronet, through nitro-fetch): `net::ERR_*`, `Cronet failed`
  - React Native's fetch: `Network request failed`
  - iOS (URLSession): `NSURLErrorDomain` codes, "The Internet connection appears
    to be offline"

  `isNetworkError` in `app/components/UI/Predict/utils/predictErrorHandler.ts`
  is the most complete list today. It treats `net::ERR_CERT_*` and
  `net::ERR_SSL_*` as not connectivity, so TLS failures still reach Sentry, and
  it counts only 408 and 504 as connectivity among HTTP statuses. Code outside
  Predict cannot import it: the Predict boundary in `.eslintrc.js`
  (`predictBoundaryZones`) allows only `app/components/UI/PredictNext/index.ts`,
  and `import-x/no-restricted-paths` fails any other import from
  `app/components/UI/Predict/`. Copy its patterns, or move the matcher to
  `app/util` in a separate change first, rather than writing a new list.
- **Skip the request instead:** `useNetworkTier()` returns `'NONE'` when the
  device is offline. Pause polling on `'NONE'`, and do not treat `null`
  (unknown) as offline (`mms-device-capability`).

Lint already blocks two of the swallowing patterns in TypeScript files
(`.oxlintrc.json`): `typescript/only-throw-error` and
`typescript/prefer-promise-reject-errors` reject throwing or rejecting with a
non-`Error`, and `no-empty` and `no-empty-function` (no exceptions allowed)
reject an empty `catch` block and `.catch(() => {})`. A deliberate no-op needs
a body with a comment.

## When nothing is sent

- `Logger.error` and `Logger.log` send nothing unless `METRICS_OPT_IN` is
  `AGREED`.
- In development (`__DEV__`), `Logger.error` only calls `console.warn` and
  returns, and `Logger.log` only logs to the console. So a `Logger.error` never
  reaches Sentry or Spotlight from a development build. Direct
  `captureException` calls and uncaught errors do when a DSN is set, because
  `index.js` calls `setupSentry(__DEV__)`, which enables Sentry in development.
- `setupSentry` (`app/util/sentry/utils.ts`) is skipped in E2E builds and when
  there is no DSN, and otherwise sets `enabled: forceEnabled || hasConsent`.

To see a `Logger.error` report, use a non-development build with MetaMetrics
on. In unit tests, assert the call instead (below).

## What changes on the way out

`beforeSend` in `setupSentry` runs `excludeExpectedErrors`, which drops fiat
order decline errors, then `rewriteReport`:

- In the event message and exception values only, URLs that are not on
  `ERROR_URL_ALLOWLIST` become `**`, and the **first** EVM address becomes
  `**`. `regex.replaceNetworkErrorSentry` (`/0x[A-Fa-f0-9]{40}/u`) has no `g`
  flag, so a second address in the same message is sent as is.
- It removes the device name and timezone, and attaches masked Redux state as
  `contexts.appState`.

Not scrubbed on the client:

- Tags, your `context` and extras
- Breadcrumb messages: `Logger.log` sends `JSON.stringify(args)` verbatim, and
  `rewriteBreadcrumb` only reduces `data.url`, `data.to` and `data.from` to the
  protocol
- Non-EVM addresses (Solana, Bitcoin, Tron) in any field

The integrations include `dedupeIntegration`, which drops an event identical to
the previous one, and `extraErrorDataIntegration`, which sends the extra
enumerable properties of an `Error`. Anything attached to the error object is
sent too.

Prefer not reporting at the call site over adding an entry to
`excludeExpectedErrors`: the filter runs after the event is built, and hides it
from everyone.

## Global handler

`index.js` wraps the root component with `Sentry.wrap(Root)` and installs
`handleCustomError` (`app/core/ErrorHandler/ErrorHandler.ts`) with
`ErrorUtils.setGlobalHandler`. It keeps Ledger errors
(`EthAppPleaseEnableContractData`, `TransportStatusError`,
`DisconnectedDevice`) and Keystone `Tx_canceled` errors from reaching React
Native's default handler, so they do not crash the app.

## Tests

Spy on the entry point and assert one call with the tags. Wrap async triggers
in `act()` (`docs/testing/unit-testing.md`).

```ts
const loggerErrorSpy = jest.spyOn(Logger, 'error');

await act(async () => {
  await result.current.submit();
});

expect(loggerErrorSpy).toHaveBeenCalledTimes(1);
expect(loggerErrorSpy).toHaveBeenCalledWith(
  expect.any(Error),
  expect.objectContaining({
    tags: expect.objectContaining({ feature: 'perps', operation: 'submitOrder' }),
  }),
);
```

For an expected failure, assert that `Logger.error` was not called and that the
error state is shown. Mock
`app/util/metrics/TrackError/trackErrorAsAnalytics` when the expected path
tracks it.

## Core controllers

Controllers report through `messenger.captureException`. Perps core code
reports through the `logger` dependency in
`app/components/UI/Perps/adapters/mobileInfrastructure.ts`, which adds
`feature`. The core overlay covers the controller side.

The core `AnalyticsController:trackErrorAsAnalytics` action (`Error Occurred`
with `source`, sampling, deduplication and a session cap) is in the installed
`@metamask/analytics-controller` (added in 4.2.0), but no Mobile call site uses
it yet. Mobile code uses the `trackErrorAsAnalytics` util above. Keep a
feature on one of the two, so its errors do not split across two event names.
