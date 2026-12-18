---
repo: core
parent: error-reporting
---

# Error Reporting — core

Read at `MetaMask/core` `749aa0b7d` (`origin/main`). Core has no Sentry client.
A controller reports through its messenger, and each client decides what is
sent, so the client overlays say what is scrubbed and when nothing is sent.

## Entry points

| Use | Call | What it does |
|---|---|---|
| Report to Sentry | `this.messenger.captureException?.(error)` | `captureException` is optional on `Messenger` (`packages/messenger/src/Messenger.ts`). A messenger without one inherits its parent's, and clients set it on the root messenger. Call it with `?.`: tests and some setups build messengers without it |
| Expected error to Segment | The `AnalyticsController:trackErrorAsAnalytics` action (`@metamask/analytics-controller` 4.2.0 and later) | Sends `Error Occurred` with a `source` and a sanitized `error_message`, with sampling, a 10-second deduplication window and a per-session cap. `source` must name this one failure case. The controller's messenger needs the action delegated |

## Already reported

- When an event is published, the messenger catches an error thrown by a
  subscriber, reports it with `captureException` (or `console.error` when there
  is none) and keeps delivering to the other subscribers. A subscriber does not
  need its own catch-and-report for that.
- `BaseDataService` reports a failure to load or persist its cache through
  `captureException`. Check what a base class already reports before adding a
  report in the subclass.

## Who reports: the controller or the client

A controller action that rethrows hands the failure to its caller, and the
client's caller usually reports it. A controller that also reports before
rethrowing counts the failure twice, in two different issues. Decide which side
owns the report:

- The controller handles the failure (falls back, retries, sets an error in
  state): report in the controller, once, when it gives up.
- The controller rethrows to the caller: do not report. Wrap with
  `new Error('Stable message', { cause: error })` if the caller needs context.

Say which in the method's JSDoc, so client code knows whether to report.
`DeFiPositionsControllerV2` documents the errors it reports and their names.

## Context on the error

`reportRemoveAccountWalletError` (`packages/account-tree-controller/src/errors.ts`)
builds `new Error(message, { cause: error })` and attaches a `context` property
to it. Mobile's Sentry setup sends such properties (`extraErrorDataIntegration`).
Check the Extension's integrations before relying on a property reaching
Sentry there.

## User data

Messages and properties from core reach both clients. Mobile scrubs only the
first EVM address in a message, and neither client scrubs tags. Keep addresses,
amounts and URLs out of the message and the properties in core, rather than
relying on a client to remove them.
