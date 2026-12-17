---
repo: metamask-mobile
parent: security-review
---

# Security review — MetaMask Mobile

Read at `metamask-mobile` `1338860e543` (`origin/main`). Check the files again
before relying on a detail that decides a finding.

The release-readiness checklist (`docs/readme/release-readiness.md`, "Security
and privacy") lists the same areas as checklist items.

## Where data goes

| Exit | What Mobile does |
|---|---|
| State logs | `generateStateLogs()` in `app/util/logs/index.ts` deletes some controllers, then applies `deriveStateFromMetadata(…, 'includeInStateLogs')` to every Engine controller with metadata, then hand-sanitises CardController, KeyringController and SeedlessOnboardingController. Mobile honours `includeInStateLogs` |
| Sentry state | `includeInDebugSnapshot` is not read anywhere in `app/`. Sentry gets the Redux state through `sentryStateMask` (`app/util/sentry/utils.ts`), applied in `rewriteReport()`. Under `engine.backgroundState`, a controller that is not listed is sent as its type only. A top-level slice marked `true` is sent whole: today that includes `bookmarks`, `browser`, `privacy`, `sdk`, `security` and `settings`, so a field added to one of those slices goes to Sentry. Still set `includeInDebugSnapshot` correctly, as core requires: wrong metadata alone is a Warn, and the mask decides whether the data actually reaches Sentry |
| Error reports | `Logger.error` sends to Sentry (`error-reporting` skill) |
| Logs | In production, `Logger.log(...args)` adds a Sentry breadcrumb with `JSON.stringify(args)` for users who opted in, and nothing masks it. Treat `Logger.log` as telemetry. `console.*` is stripped from production builds, and `DevLogger` prints only with `SDK_DEV=DEV` |
| Analytics | Event properties go through `AnalyticsEventBuilder`. `addSensitiveProperties` is deprecated: do not add it, and a sensitive event still sends its ordinary properties under the user's ID (`analytics` skill) |
| Plain storage | `StorageWrapper` (`app/store/storage-wrapper.ts`, MMKV with no encryption key), redux-persist on the filesystem, and per-controller `persist:<Name>` files filtered by the `persist` metadata |

## Secrets

- Secrets go only into `SecureKeychain` (`app/core/SecureKeychain.ts`) or the
  KeyringController vault (encrypted by `app/core/Encryptor`). Never into
  `StorageWrapper`, Redux, redux-persist or a controller's persisted state.
- Configuration comes from env variables; every variable the code reads is
  listed in `.js.env.example`.

## Basic functionality

- The setting is `selectBasicFunctionalityEnabled` (`app/selectors/settings.ts`).
  Controllers get it from their init file through `store.getState()` and
  `store.subscribe()`; see `assets-controller-init.ts` and
  `backend-websocket-service-init.ts` for the `isBasicFunctionality` and
  `subscribeToBasicFunctionalityChange` pair, and `CardController` for an
  early return.
- Some core services default the hook to "on" (`BackendWebSocketService`
  defaults `isBasicFunctionality` to `() => true`). Always pass the hook; do not
  rely on a default.
- No Mobile test checks that the app makes no external requests with the
  setting off, so read the controller's init, polls and background work.

## Signing

- The approved path is `SignatureController` or `TransactionController`, which
  puts the request on the confirmation screen. `requireApproval` defaults to
  true.
- A messenger that is delegated `KeyringController:sign*`, `export*` or
  `withKeyring*` can sign or read secrets with no confirmation. Several feature
  messengers under `app/core/Engine/messengers/` have sign actions today
  (Perps, Predict, Card, Rewards, Money account, TransactionPay, BridgeStatus,
  Delegation). The delegation list is the only guard: no lint rule or test
  covers it, and feature teams own their own messenger files.
- For each direct sign call, export call or `requireApproval: false` in the
  change, the review needs: what is signed, who controls its content, and where
  the user saw and approved that exact payload. Without all three it is a Fail.

## External URLs and WebViews

- `app/platform/links` (`openLink`, `useOpenLink`, `validateLink`) checks the
  scheme against an allowlist and rejects MetaMask's own schemes and hosts.
  Prefer it to `Linking.openURL` for new code (`open-link` skill). Only the
  first URL is validated, not redirects.
- The in-app browser (`BrowserTab`) is where dApps can request signatures.
  Do not open a URL from remote data or a deeplink there without an allowlist.
- In a WebView, a URL that fails `originWhitelist` is handed to
  `Linking.openURL` before `onShouldStartLoadWithRequest` runs. Use either
  `originWhitelist={[origin]}` with an origin check (as
  `HostedCardDetailsPage.tsx` and `RewardsTaxFormView.tsx` do), or `['*']` with
  a strict `onShouldStartLoadWithRequest`. `SimpleWebview` has no navigation
  guard unless `authSessionId` is set.

## Deeplinks

- Handlers live in `app/core/DeeplinkManager/handlers/` (`intent/`,
  `legacy/`). Signed links are verified in `utils/verifySignature.ts`; the
  interstitial is `utils/handleDeepLinkModalDisplay.ts`.
- `WHITELISTED_ACTIONS` in `handlers/handleUniversalLink.ts` skip the
  interstitial whether or not the link is signed. Adding an action there needs a
  stated reason; the extension does not allow unsigned links to skip it.
- There is no shared parameter validator. `handlers/intent/handleTrendingUrl.schema.ts`
  (superstruct) is the pattern to copy. Parity with the extension:
  `deeplink-handler`.

## Hosts

- `builds.yml` is the source of truth: `main-prod`, `main-beta` and `main-rc`
  use production hosts; UAT, E2E, exp and dev builds use test hosts. For local
  builds, `.js.env` overrides `builds.yml`.
- `getApiEnv()` (`app/core/apiEnv.ts`) treats an unset or unknown value as
  production: copy that pattern. A per-service fallback whose `default:` or
  `'beta'` branch returns a UAT host is the finding to look for.

## Who to involve

Mobile CODEOWNERS has no security team. Keyring and `app/core/Encryptor` belong
to `@MetaMask/accounts-engineers`; `builds.yml`, the DeeplinkManager core and
analytics core to `@MetaMask/mobile-platform`. Take cryptography, keyring,
vault and authentication changes to the security team.
