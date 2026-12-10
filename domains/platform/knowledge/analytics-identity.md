---
name: analytics-identity
domain: platform
description: Which extension events AnalyticsController sends to Segment without the user's `analyticsId`, set by the excludeMetaMetricsId option or by an event name starting with Send or Confirm
---

# Analytics Identity on Anonymous Events

Read at `metamask-extension` [`0cabad0`](https://github.com/MetaMask/metamask-extension/commit/0cabad0f7be967cd92c534e53340fdd733353637).

## Which ID an Event Is Sent Under

Each event AnalyticsController sends to Segment goes under the user's `analyticsId` or under one shared anonymous ID, decided per event, except that an event with sensitive properties is sent twice (see Sensitive Properties):

1. The background `trackEvent` reads `excludeMetaMetricsId` from the event's build options. When it is true, [`applyAnonymousEventOptions`](https://github.com/MetaMask/metamask-extension/blob/0cabad0f7be967cd92c534e53340fdd733353637/app/scripts/controllers/analytics/analytics.ts#L313-L343) sets an `anonymous: true` marker on the event's properties.
2. The platform adapter reads the marker. A marked event is sent with `anonymousId` set to `METAMETRICS_ANONYMOUS_ID` ([`0x0000000000000000`](https://github.com/MetaMask/metamask-extension/blob/0cabad0f7be967cd92c534e53340fdd733353637/shared/constants/metametrics.ts#L778)), and an unmarked one with `userId` set to the `analyticsId` ([`platform-adapter.ts:357-367`](https://github.com/MetaMask/metamask-extension/blob/0cabad0f7be967cd92c534e53340fdd733353637/app/scripts/controllers/analytics/platform-adapter.ts#L357-L367)). The `analyticsId` is a hex string rather than a UUIDv4, so the adapter sets `skipUUIDv4Check: true` ([`platform-adapter.ts:320-333`](https://github.com/MetaMask/metamask-extension/blob/0cabad0f7be967cd92c534e53340fdd733353637/app/scripts/controllers/analytics/platform-adapter.ts#L320-L333)). Sentry attaches the same value to its events as `user.id` ([`sentry-metametrics.ts:47-52`](https://github.com/MetaMask/metamask-extension/blob/0cabad0f7be967cd92c534e53340fdd733353637/app/scripts/lib/sentry-metametrics.ts#L47-L52)), so an identified Segment row and a Sentry event from one install carry one ID.
3. [`enrichEventProperties`](https://github.com/MetaMask/metamask-extension/blob/0cabad0f7be967cd92c534e53340fdd733353637/app/scripts/controllers/analytics/platform-adapter.ts#L149-L184) adds the profile identity properties to unmarked events only, and deletes `profile_id`, `canonical_profile_id` and the marker from marked ones.
4. Some events are renamed on the anonymous path through [`anonymousEventNameOverrides`](https://github.com/MetaMask/metamask-extension/blob/0cabad0f7be967cd92c534e53340fdd733353637/app/scripts/controllers/analytics/platform-adapter.ts#L258), for example the transaction lifecycle events and `SignatureRequested`.

No event is sent while basic functionality is off ([`analytics.ts:361`](https://github.com/MetaMask/metamask-extension/blob/0cabad0f7be967cd92c534e53340fdd733353637/app/scripts/controllers/analytics/analytics.ts#L361)).

## Event Names Beginning With `Send` or `Confirm`

`excludeMetaMetricsId` is not only the caller's choice. An event whose name matches `/^send|^confirm/iu` is marked anonymous unless the caller passes `excludeMetaMetricsId: false` ([`analytics.ts:331-334`](https://github.com/MetaMask/metamask-extension/blob/0cabad0f7be967cd92c534e53340fdd733353637/app/scripts/controllers/analytics/analytics.ts#L331-L334)). The comment above it calls the match a carry-over from the previous implementation.

So a new event whose name begins with `Send` or `Confirm` loses user-level attribution by default. Every such event shares one ID in Segment, and user-level dimensions such as account type or feature flags cannot be joined to it.

## Sensitive Properties

An event carrying `sensitiveProperties` cannot also set `excludeMetaMetricsId: true`. `applyAnonymousEventOptions` throws ([`analytics.ts:317-325`](https://github.com/MetaMask/metamask-extension/blob/0cabad0f7be967cd92c534e53340fdd733353637/app/scripts/controllers/analytics/analytics.ts#L317-L325)), and `trackEvent` catches the error and reports it to Sentry ([`analytics.ts:403-404`](https://github.com/MetaMask/metamask-extension/blob/0cabad0f7be967cd92c534e53340fdd733353637/app/scripts/controllers/analytics/analytics.ts#L403-L404)), so the event is not sent.

Otherwise an event with sensitive properties is sent twice: once without them, under whichever ID the event would otherwise get (the anonymous ID when the name default has marked it), and once with them and the anonymous marker, under the anonymous name where `anonymousEventNameOverrides` has one ([`AnalyticsController.ts:2096-2131`](https://github.com/MetaMask/core/blob/c07d8fdd861fdd282a3fffe832c0263bc537ed2c/packages/analytics-controller/src/AnalyticsController.ts#L2096-L2131) in `@metamask/analytics-controller` 4.4.0, the version `main` resolves, with the feature enabled at [`analytics-controller.ts:78`](https://github.com/MetaMask/metamask-extension/blob/0cabad0f7be967cd92c534e53340fdd733353637/app/scripts/wallet-init/instance-options/analytics-controller.ts#L78)). A count over both rows counts the event twice.

## Detection

```bash
git grep -n 'excludeMetaMetricsId: true' -- app shared ui ':!*.test.*'
```

At `0cabad0` this returns the phishing-detection, `eth_requestAccounts`, dapp-metrics, safelist-phishing-domain and data-deletion-modal (`delete-metametrics-modal.tsx`) call sites. A new hit, or a new event name beginning with `Send` or `Confirm`, drops the `analyticsId` from that event. Check that this is intended.
