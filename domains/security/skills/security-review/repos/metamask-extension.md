---
repo: metamask-extension
parent: security-review
---

# Security review — MetaMask Extension

Read at `metamask-extension` `6a2ceead27` (`origin/main`). Check the files
again before relying on a detail that decides a finding.

## Where data goes

| Exit | What the extension does |
|---|---|
| State logs | Built from the Redux UI state (`getCleanAppState` in `ui/index.js`), not from `includeInStateLogs`. `sanitizeStateLogs()` (`app/scripts/lib/state-utils.ts`) drops only the QR sync keys; LoggingController logs are added. A secret held in controller state needs a `REMOVE_KEYS` or `REMOVE_PATHS` entry in `app/scripts/lib/state-utils.ts`, or it reaches the UI and the downloaded state logs. `test/e2e/tests/settings/state-logs.json` checks the structure and belongs to the privacy reviewers |
| Sentry state | `SENTRY_BACKGROUND_STATE` and `SENTRY_UI_STATE` in `app/scripts/constants/sentry-state.ts`. A controller or field that is not listed is sent as its type only; `true` sends the raw value. Adding state changes the snapshots in `test/e2e/tests/metrics/state-snapshots/`. `includeInDebugSnapshot` is not read by the extension, but still set it as core requires: wrong metadata alone is a Warn, and the allowlists decide whether the data actually reaches Sentry |
| Logs | `loglevel` output stays in the console, but console output can become Sentry breadcrumbs for opted-in users. Treat logged values as possibly shipped |
| Analytics | `sensitiveProperties` are sent in a second event without the user's ID; ordinary properties are sent with it. Analytics is dropped entirely with Basic functionality off (`analytics` skill) |
| Plain storage | Controller state filtered by `persist` goes to `browser.storage.local` (with an IndexedDB backup). The vault is encrypted with `@metamask/browser-passworder` |

## Basic functionality

- The setting is `PreferencesController.state.useExternalServices` (UI selector
  `getUseExternalServices`). Controllers read it through
  `PreferencesController:getState` and `PreferencesController:stateChange` in
  their init file (see the Snaps, backend WebSocket, assets, ramps and rewards
  inits).
- `test/e2e/tests/privacy/basic-functionality-off.spec.ts` fails when a wallet
  with the setting off makes requests other than RPC, unless they are listed in
  `basic-functionality-off-known-violations.json`. Adding an entry there is a
  finding, not a fix.
- `privacy-snapshot.json` lists every host the E2E tests contact; a new host
  fails until the snapshot is updated, which needs the privacy reviewers.

## Signing

- The approved path is `SignatureController` or `TransactionController`.
- Messengers under `app/scripts/messenger-client-init/messengers/` that are
  delegated `KeyringController:sign*`, `export*` or `decryptMessage` can act
  with no confirmation. For each direct call in the change, the review needs:
  what is signed or exported, who controls its content, and where the user
  approved it.
- The legacy background API is frozen in `legacy-background-api-snapshot.json`;
  adding a member needs `@MetaMask/core-platform`.

## External URLs

- `platform.openTab()` opens any URL without validation. Check the URL first
  with `isWebUrl()` or `getValidUrl()` from `shared/lib/url-utils.ts`, and use
  an allowlist for URLs from remote data.
- The extension pages' Content Security Policy is in the manifest
  (`app/manifest/v3/chrome.json`). A change that loosens it needs the security
  team.

## Deeplinks

- `shared/lib/deep-links/security-policy.ts` decides when the interstitial is
  shown. `AGENTS.md` rule 17: any change that shows it less often needs
  documented consent from `@MetaMask/extension-security-team`.
- Route parameters are validated per route (`shared/lib/deep-links/routes/`);
  there is no general validator. Parity with Mobile: `deeplink-handler`.

## Hosts

`builds.yml` sets env per build type; precedence is process env, then
`.metamaskprodrc`, `.metamaskrc`, then `builds.yml`. A host chosen in code
(for example `getChartOrigin()`) must map production and release-candidate
builds to production hosts.

## Who to involve

`privacy-snapshot.json`, `test/e2e/tests/privacy/` and the state-logs snapshot
belong to `@MetaMask/extension-privacy-reviewers`; LavaMoat policies to
`@MetaMask/policy-reviewers` (`lavamoat-policy`).
