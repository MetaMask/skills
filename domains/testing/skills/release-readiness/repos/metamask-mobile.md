---
repo: metamask-mobile
parent: release-readiness
---

# Release readiness — MetaMask Mobile

Checklist: `docs/readme/release-readiness.md`. Read it at the frozen commit
before Part 1. It holds every item, every default target with its basis, what
is always a Fail, the device set-up for the person, and the report template.
When it and this overlay disagree, the doc wins.

The device session runs on Android. Read
[references/mobile-android-build-session.md](references/mobile-android-build-session.md)
before you send the set-up message, and follow it for every reading.

## Always include

Name these skills in the `mms-catalogue` call (step 3), and read the files
listed with them. Each row says which part uses it.

| Skill or file                                                                                                                                                                                                                                                                               | For                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `mms-performance`: `SKILL.md` (including its In-flight migrations section) and `references/mm-audit-playbook.md`                                                                                                                                                                            | Part 1.1, performance and in-flight migrations                |
| `mms-performance`: `references/mm-streaming-realtime.md`, when the feature polls or streams data                                                                                                                                                                                            | Part 1.1, network                                             |
| `mms-network-requests`: `SKILL.md` and `references/simulating-bad-networks.md`                                                                                                                                                                                                              | Part 1.1, network: slow, failing, and missing connections     |
| `mms-device-capability`, and `app/util/deviceCapability/README.md` in the repo                                                                                                                                                                                                              | Part 1.1, network: slow, failing, and missing connections     |
| `mms-coding-guidelines` and `mms-mobile-testing`                                                                                                                                                                                                                                            | Part 1.1, code quality and test layers                        |
| `mms-ui-development`, `mms-accessibility`, and `mms-content-guidelines`, for any feature with screens: apply their review checklists to every UI file of the feature                                                                                                                        | Part 1.1, code quality and UI                                 |
| `mms-race-condition` and `mms-memory-leak`, when installed                                                                                                                                                                                                                                  | Part 1.1, code quality: account and network switches, cleanup |
| `mms-feature-flags`, including its Rollout and kill switch section                                                                                                                                                                                                                          | Part 1.1, kill switch, rollout and rollback                   |
| `mms-error-reporting`: its review checklist, applied to every `catch`, error boundary and reporting call of the feature                                                                                                                                                                     | Part 1.1, security and privacy: logs and telemetry            |
| `mms-deeplink-handler`, when the feature adds or changes a deeplink                                                                                                                                                                                                                         | Part 1.1, in-flight migrations: deeplink parity               |
| `mms-performance`: `references/bundle-analyze-js.md` and `references/bundle-barrel-exports.md`                                                                                                                                                                                              | Part 2.2, bundle share                                        |
| `mms-supply-chain-audit`, when installed, when the feature adds or upgrades a package                                                                                                                                                                                                       | Part 1.1, dependencies                                        |
| `knowledge/testing-layers.md`, bundled with this skill when installed (source: the `testing` domain's `knowledge/testing-layers.md`; when neither is present, use the copy installed with `mms-mobile-testing`): the Mobile test-layer policy (component-view, then integration, then unit) | Part 1.1, test layer placement                                |
| `docs/readme/reassure.md` and `tests/performance/README.md` in the repo                                                                                                                                                                                                                     | Part 1.2, the Reassure test and the performance spec          |
| `mms-performance-testing`, when installed                                                                                                                                                                                                                                                   | Part 1.2, the performance spec                                |
| `mms-performance`: `references/mm-power-user-scenario.md`, and the release profiler section of `references/mm-tools.md`                                                                                                                                                                     | Part 2.2                                                      |

The catalogue adds the rest when the feature touches their area, for example
`mms-analytics`, `mms-navigation`, and `mms-controller-integration`.

Install a missing skill with `yarn skills --include <domain>/<skill> --save`.
The domains for the skills above:

| Skill                                   | Install with `--include`                            |
| --------------------------------------- | --------------------------------------------------- |
| `mms-catalogue`                         | `general/catalogue`                                 |
| `mms-network-requests`                  | `platform/network-requests`                         |
| `mms-error-reporting`                   | `observability/error-reporting`                     |
| `mms-accessibility`                     | `ui/accessibility`                                  |
| `mms-race-condition`, `mms-memory-leak` | `stability/race-condition`, `stability/memory-leak` |
| `mms-deeplink-handler`                  | `coding/deeplink-handler`                           |
| `mms-supply-chain-audit`                | `security/supply-chain-audit`                       |
| `mms-performance-testing`               | `testing/performance-testing`                       |

No stable security skill exists: the security and privacy items come from the
checklist and the rules below. Say so in the report.

## Surface map

| Surface          | Where to look                                                                                                                                                                   |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Feature code     | `app/components/UI/<Feature>/`, `app/components/Views/<Feature>/`                                                                                                               |
| Selectors        | `app/selectors/`, plus selectors inside the feature folder                                                                                                                      |
| Controllers      | `app/core/Engine/controllers/`, `app/core/Engine/messengers/`, `app/core/Engine/Engine.ts`, `app/core/Engine/wallet-init/instance-options/`                                     |
| Routes           | `app/constants/navigation/Routes.ts`                                                                                                                                            |
| Deeplinks        | `app/core/DeeplinkManager/handlers/`                                                                                                                                            |
| Remote flags     | `app/selectors/featureFlagController/`, `tests/feature-flags/feature-flag-registry.ts`                                                                                          |
| Analytics events | `app/core/Analytics/`, feature-local `analytics/events.ts`                                                                                                                      |
| Strings          | `locales/languages/en.json`                                                                                                                                                     |
| Persisted state  | controller `metadata` with `persist: true`, `app/store/migrations/`                                                                                                             |
| Network requests | Data services (`BaseDataService` subclasses), React Query hooks (`useQuery`, `useInfiniteQuery`), controller fetches, `fetch` and `axios` calls, `WebSocket` and socket clients |
| Spans            | `TraceName` and `TraceOperation` in `app/util/trace.ts`, and `trace(` and `endTrace(` calls in the feature                                                                      |
| Tests            | collocated `*.test.ts(x)`, `*.view.test.tsx`, `*.integration.test.ts`, `*.perf-test.tsx`; `tests/performance/`; `tests/smoke-appium/`                                           |

## Flow sources

Use these for step 5, after the planning spec or ticket.

| To find           | Look at                                                                                                                                                                                                          |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Feature screens   | `<Stack.Screen name={Routes.…}>` in the feature's `routes/` folder (for example `app/components/UI/Perps/routes/index.tsx`), and the feature's screens registered in `app/components/Nav/Main/MainNavigator.tsx` |
| Entry points      | Calls outside the feature's folders that navigate to those routes: `git grep -nE "Routes\.<ROUTE>" -- app ':!<feature-path>'`                                                                                    |
| Deeplinks         | Handlers in `app/core/DeeplinkManager/handlers/` that navigate to those routes                                                                                                                                   |
| Shared screens    | Files outside the feature's folders that import from them: `git grep -lE "from '[^']*/<Feature>[/']" -- app ':!<feature-path>' ':!*.test.*'`, then the screens that render those files                           |
| Spans             | `trace({ name: TraceName.…` in the feature. The call site is where the flow starts, and its `endTrace` is where the screen counts as loaded                                                                      |
| Performance tests | Specs in `tests/performance/` with the feature's area tag. Each `TimerHelper` description is a flow, and the page objects in `tests/page-objects/` give the taps                                                 |
| Main action       | The planning spec or ticket; otherwise the primary button on the feature's main screen. For a money feature, the button that leads to a confirmation                                                             |
| Critical          | The checklist's rule: named critical in the plan, or on a money path (send, swap, buy, sell, sign, confirm)                                                                                                      |

Reach each screen the way a user does, by taps from wallet home. Use a
deeplink only when the plan names one as the entry point: deeplink handling
adds its own time.

A flow stops at a confirmation screen. Never submit a transaction, a
signature, or a purchase on the device, even on a test wallet.

## Commands

Run them with `yarn` only. Never use `npm` or `npx`.

```bash
yarn oxlint <paths>
yarn eslint <paths>
yarn jest <paths>
yarn test:view:coverage:folder <feature-path>
yarn test:integration:coverage:folder <feature-path>
yarn lint:tsc
yarn circular:deps
yarn knip:check
yarn test:e2e:feature-flag:coverage
yarn audit:ci
```

`yarn lint:tsc`, `yarn circular:deps`, `yarn knip:check`, and `yarn audit:ci`
cover the whole app and take minutes. Run them in the background when the
harness allows it.

For Part 2.1:

- **Reassure:** the baseline needs `main` checked out, and you may not switch
  branches. Ask the person to run `yarn test:reassure:baseline` on `main` and
  then `yarn test:reassure:branch` on the branch, or to tell you a
  `.reassure/baseline.perf` from `main` already exists, in which case run
  `yarn test:reassure:branch` yourself. Read `.reassure/output.json`, never the
  exit code: the gate fails only on `significant` (durations), and render
  counts sit in `countChanged`, `renderIssues`, and `added`.
- **CI performance run:** you may not add labels. When the pull request has no
  `run-performance-<area>-tests` label, ask the person to add it. The
  performance workflow is reusable, so its results sit on the run that called
  it. For the pull request, that is its `ci` run (job
  `run-performance-tests-pr`): `gh run list --workflow ci.yml --branch <branch>`.
  For the last four scheduled runs on `main`:
  `gh run list --workflow run-performance-e2e-manual.yml --branch main --event schedule --status success -L 4`.
  Download the results with `gh run download <id> -n aggregated-reports`.

## The device session at a glance

| Fact                    | Value                                                                                                                                                                                                  |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Package and activity    | `io.metamask`, `io.metamask.MainActivity`                                                                                                                                                              |
| Build                   | `main-exp`: the nightly (`Nightly Build` workflow, Runway) or `Build Mobile App` on the branch. Artifacts `android-apk-main-exp` and `android-sourcemaps-main-exp`                                     |
| Flag switch             | Settings → **Feature flag override**. Overrides are saved (`localOverrides` is persisted), so they hold across restarts                                                                                |
| Release profiler        | Shake → Start. The panel sits top right and catches taps, so shake again to hide it while recording, then shake → Stop. The file lands in `/sdcard/Download/` as `sampling-profiler-trace*.cpuprofile` |
| Build commit            | Nightly: `nightly-build-metadata` artifact of the `Nightly Build` run (7 days). `Build Mobile App`: `built_commit_sha` in the log of its **Emit build metadata** job. Not the run's `headSha`          |
| Version codes           | `Build Mobile App` builds are 4532, nightlies are higher. `adb install -r` cannot go down a version code, and uninstalling erases the wallet                                                           |
| Tap marker              | `pointer_location`. `show_touches` does not mark taps sent with `adb shell input`                                                                                                                      |
| Sentry environment      | `main-exp`. It keeps every trace, including every `Cold Start To Unlock Ready` span                                                                                                                    |
| Sentry consent          | The app enables Sentry only with MetaMetrics consent (`app/util/sentry/utils.ts`). Without Settings → Security and privacy → Participate in MetaMetrics, the phone sends nothing                       |
| Build-only settings     | `builds.yml` sets `MM_*` values per build. A value set for `main-exp` only (for example `MM_PERPS_LIGHTER_PROVIDER_ENABLED`) runs code in every `exp` reading that production doesn't                  |
| Basic functionality off | Remote flags don't load, so Feature flag override lists none. Wallet home shows a banner and a different tab bar (Home, Explore, Trade, Activity, Rewards)                                             |
| Locking                 | The app locks on every restart and each time it comes back from the background; the person unlocks with a fingerprint                                                                                  |
| Back on wallet home     | Closes the activity; reopening leaves the app on the fox screen until force-stopped. Leave the app with Home                                                                                           |
| Fingerprint prompt      | A secure window: black in screenshots and screen recordings                                                                                                                                            |
| Works on this build     | Screen recording, `dumpsys`, `/proc/<pid>/stat`, `am start -W`, `logcat`, Perfetto system traces, the release profiler                                                                                 |
| Does not work           | Heap profilers, Android Studio profilers, and `simpleperf` (the app is not `profileable`); HTTPS proxies (no user certificates); React Native DevTools and the Perf Monitor (debug builds only)        |

## Reading Sentry

Optional: only for request detail, the span cross-check, iPhone times, and
production data. Without the Sentry connector, those items are **Not checked**.

- Organization `metamask`, project `metamask-mobile`.
- Device session data: `environment:main-exp`, plus `device.model`, `release`,
  and the time window of each run. Sentry times come from the phone's clock,
  so log `adb shell date +%s.%N` at every tap and match runs on that. The
  person must have MetaMetrics on in the test wallet, or nothing is sent:
  check for the warm-up's spans before relying on Sentry, as the device
  session's step 3 says.
- Use `search_traces` with a query, `fields`, and a `period`. Open one trace
  with `get_trace_details` to see its child spans.
- Requests are spans with `span.op:http.client`. Sentry records a request only
  while a span is open, so requests outside a screen's transaction, and all
  websocket traffic, are missing. Use the device counters for those.
- Screen transactions come from React Navigation, named after the route, with
  time to initial display, slow and frozen frames, and JS stalls.
- No CPU profiles reach Sentry today. Use the release profiler on the device.
- Wait a minute or two after a run before you query it. When a field name is
  rejected, list the available fields with the connector's attribute search.

## Mobile rules

- **Spans (Part 1.2).** A screen span starts where the user taps, or in the
  deeplink handler, and ends when the data the user came for is on screen,
  never on mount or first render. It ends as `cancelled` when the user leaves
  first, start and end use the same clock, and a unit test covers the end. The
  model is Swaps: `startSwapBridgePageLoadTrace` in
  `app/components/UI/Bridge/utils/swapBridgePageLoadTrace.ts` and
  `useSwapBridgePageLoadTrace` in
  `app/components/UI/Bridge/hooks/useSwapBridgePageLoadTrace/`. A span whose
  duration differs from tap-to-content in the same run's recording by more
  than 100 ms measures the wrong interval, and is a Fail.
- **Performance spec (Part 1.2).** `@Performance` plus an area tag from
  `tests/tags.performance.js`, `TimerHelper` timers with Android and iOS
  thresholds, `testID`s and page objects. A new area needs an entry in
  `PERFORMANCE_AREA_LABELS` in
  `.github/scripts/qa-automation/e2e-ci-orchestration/run-compute-e2e-platform-flags.mjs`.
  Specs read real remote flags from `fetchProductionFeatureFlags` (`rc` by
  default), so the feature's flag must be on there.
- **Network calls.** Review every call with `mms-network-requests` in review
  mode, and its Mobile section: the data service and the `useQuery` import,
  the time limit, the attempts on a dead connection, the service's
  `policyOptions`, and the four states for each screen that waits. A screen
  that stays blank or spins without end when offline or after a failed request
  is a **Fail**. Any other miss is a **Warn**. The device session's step 11
  shows it on the phone. Without the skill installed, use the checklist's
  network items and say so in the report.
- **Polling.** `ReactQueryService` (`app/core/ReactQueryService/`) pauses React
  Query when the app goes to the background, but a screen hidden behind another
  screen stays mounted and keeps polling. `refetchIntervalInBackground: true`
  needs a reason.
- **Basic functionality.** When `selectBasicFunctionalityEnabled` is false,
  the feature calls none of its external services; only the user's network
  RPC may still be used. The app's own telemetry is not the feature's. In the
  device session, a host the flag-off run did not contact is a Fail. Extra
  bytes without Sentry data are a Warn: check the code for the request.
- **Controller state privacy** is set by the `metadata` keys
  `includeInDebugSnapshot` and `includeInStateLogs`. Identifying state
  (addresses, balances, names) is `false` for both.
- **Sentry state** is filtered by `sentryStateMask` in
  `app/util/sentry/utils.ts`. A new identifying key there is a Fail.
- **Migrations.** A persisted state shape change without a numbered migration
  in `app/store/migrations/` is a Fail.
- **Secrets.** A secret stored anywhere but `SecureKeychain` is a Fail.
- **Kill switch.** The feature's remote flag. A flag that does not switch the
  feature off cleanly, or leaves the app unusable when off, is a Fail. When no
  flag gates the feature, the item is a Warn, unless the feature is already
  released.
- **Lint warnings.** `yarn oxlint <paths>` exits 0 with warnings, so count
  them. `typescript(no-deprecated)` names the design-system replacement in its
  message (for example "use `ButtonIcon` from
  `@metamask/design-system-react-native`"): each one in code the feature added
  is a Warn. So is each `react-compiler/react-compiler` warning from
  `yarn eslint <paths>`. Report the counts, and the files.
- **Rollout and rollback.** `mms-feature-flags` holds the flag checks
  (`minimumVersion`, a safe fallback when remote flags are empty, every entry
  point gated). Two checks stay here. Whether a fix could ship over the air
  depends on the Expo fingerprint: a change to native code or native
  dependencies needs a store release (`docs/nightly-ota-updates.md`). And
  saved data must survive a downgrade and the flag turning off: read the
  feature's persisted controller state and storage keys for what an older
  version, or the feature switched off, does with them.
- **In-flight migrations.** The checklist lists them. Apply the In-flight
  migrations section of `mms-performance` (React Compiler, BN.js to native
  `BigInt`, Rive) and, for deeplinks, `mms-deeplink-handler`'s client parity
  rule, which treats a missing extension twin as blocking: a **Fail** here.
- **Error reporting.** Apply the review checklist of `mms-error-reporting` to
  every `catch`, error boundary and reporting call of the feature. Each miss is
  a Warn.
- **Account types.** Read the feature's signing and account code for
  `KeyringTypes`. Ledger and QR accounts cannot sign without the person, Snap
  accounts sign through their Snap, and non-EVM accounts have no EVM address.
  The feature works for each, or hides itself.
- **Bundle share.** The `android-sourcemaps-main-exp` map lists every source
  file with its content: add up the bytes under the feature's paths against
  the whole. Barrel re-exports follow `mms-performance`'s
  `references/bundle-barrel-exports.md`: an `export *` of a package, or of a
  whole feature folder, from a file the startup path imports is a Warn.
