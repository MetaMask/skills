---
name: error-reporting-paths
domain: observability
description: What already reaches Sentry when a path throws, and why a catch that only logs removes the report instead of softening a crash
---

# Error Reporting Paths

What reaches Sentry when something throws, and what a `catch` does to that.

Read at `metamask-extension` [`a5fc11920`](https://github.com/MetaMask/metamask-extension/commit/a5fc11920). The reporting paths below are the extension's; on another client, check its own `Sentry.init` before relying on them. Weighting a finding by how loudly its failure reports holds on any client.

## An uncaught throw already reports in page contexts

`Sentry.init` in [`app/scripts/lib/setupSentry.ts`](https://github.com/MetaMask/metamask-extension/blob/a5fc11920/app/scripts/lib/setupSentry.ts#L199) passes an `integrations` array and never sets `defaultIntegrations: false`. A grep for `defaultIntegrations` across `app/` and `shared/` returns nothing, so the browser SDK merges its own defaults alongside the listed ones.

That default list includes `globalHandlersIntegration()`, which hooks `onerror` and `onunhandledrejection`. So in a page context an uncaught throw and an unhandled rejection both produce a Sentry event with no code at the throw site doing anything. `globalHandlersIntegration` is written against `window` events, and the MV3 service worker has no `window`, so the worker scope is a separate and unverified case.

## A catch that only logs deletes the report

Adding `.catch(console.debug)` to a path that previously threw does not degrade a feature gracefully. It deletes the only report. The pair is not crash versus degrade, it is reported versus silent, and the second state has no signal anywhere.

The shape that keeps both is a catch that reports:

```ts
import { captureException } from '../../../shared/lib/sentry';

somethingAsync().catch((error) => {
  captureException(error);
});
```

`captureException` is exported at [`shared/lib/sentry.ts:18`](https://github.com/MetaMask/metamask-extension/blob/a5fc11920/shared/lib/sentry.ts#L18) and is already the house value-import at `background.js`, `metamask-controller.js`, `offscreen.ts` and the migrations.

An expected error the app already handles, such as a full disk, goes to Segment rather than Sentry: `platform` domain `skills/analytics/skill.md`, "Error Reporting: Sentry vs Segment".

## A reported-but-swallowed path is still quiet

Reporting is not the same as being noticed. A change inside `try { … } catch { captureException(e); return; }` degrades a feature without crashing: nothing goes red, no test fails, and the only signal is a Sentry issue nobody is watching. The same edit in a hot path is caught in minutes.

Weight findings by observability rather than by likelihood alone. **An unlikely failure in a swallowed path can outrank a likely one in a loud path.**

## A `beforeSend` drop also removes the crash from release health

A `beforeSend` that returns `null` drops the event and skips the session update, so a session whose only crash was dropped stays `ok` with `errors: 0`. A filter that drops errors client-side should say so.

In `@sentry/core` 10.38.0, the version `metamask-extension` pins at `a5fc11920` ([`package.json`](https://github.com/MetaMask/metamask-extension/blob/a5fc11920/package.json#L521)), `_processEvent` throws on a `null` `beforeSend` result ([`client.ts#L1325-L1328`](https://github.com/getsentry/sentry-javascript/blob/ed7956a01f3f6962d3e76ebf91dc3683027e71d8/packages/core/src/client.ts#L1325-L1328)) before [the only call to `_updateSessionFromEvent`](https://github.com/getsentry/sentry-javascript/blob/ed7956a01f3f6962d3e76ebf91dc3683027e71d8/packages/core/src/client.ts#L1330-L1333). On a browser client that method alone sets a session to `crashed` or counts its error ([`client.ts#L1106-L1138`](https://github.com/getsentry/sentry-javascript/blob/ed7956a01f3f6962d3e76ebf91dc3683027e71d8/packages/core/src/client.ts#L1106-L1138)). A `sampleRate` drop ([`client.ts#L1291-L1298`](https://github.com/getsentry/sentry-javascript/blob/ed7956a01f3f6962d3e76ebf91dc3683027e71d8/packages/core/src/client.ts#L1291-L1298)) and an event processor returning `null` ([`client.ts#L1305-L1307`](https://github.com/getsentry/sentry-javascript/blob/ed7956a01f3f6962d3e76ebf91dc3683027e71d8/packages/core/src/client.ts#L1305-L1307)) exit earlier and skip it too.

The default `browserSessionIntegration` starts sessions only where `document` exists ([`browsersession.ts#L16`](https://github.com/getsentry/sentry-javascript/blob/ed7956a01f3f6962d3e76ebf91dc3683027e71d8/packages/browser/src/integrations/browsersession.ts#L16)), so this covers page contexts.

## Not established: the MV3 service worker scope

Whether the MV3 service worker's global scope hooks these handlers the way the window scope does. Settling it needs a runtime check in the worker context rather than a reading of the SDK source.

## Related

- `typescript` domain `skills/tsc-blindspots/skill.md`, "Silent failure modes deserve their own pass" — the same weighting applied to reviewing a diff.
- `observability` domain `skills/error-reporting/skill.md` — where a failure goes (Sentry, Segment or nothing), reporting it once, and writing the report, on every client.
