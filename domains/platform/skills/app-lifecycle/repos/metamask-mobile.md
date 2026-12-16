---
repo: metamask-mobile
parent: app-lifecycle
---

# App lifecycle — MetaMask Mobile

Capability PR: [MetaMask/metamask-mobile#42279](https://github.com/MetaMask/metamask-mobile/pull/42279). Owned by `@MetaMask/mobile-platform`.

The target checkout is the source of truth. Before using the API, read `app/platform/lifecycle/README.md` in the checkout: it is the canonical API and transition contract. If the checkout README, exports or tests are newer than this overlay or disagree with it, the checkout wins; follow the checkout and update this overlay in a follow-up skills change.

## Exact imports

```ts
import {
  getAppLifecycleState,
  subscribeAppLifecycle,
  useAppLifecycleState,
  useOnAppBackground,
  useOnAppForeground,
  type AppForegroundReason,
  type AppLifecycleChange,
  type AppLifecycleListener,
  type AppLifecycleState,
  type UseOnAppForegroundOptions,
} from '#app/platform/lifecycle';

import { createFakeAppLifecycle } from '#app/platform/lifecycle/testUtils';
```

Import from `#app/platform/lifecycle`, never internal files. The only module allowed to import `AppState` from `react-native` is `app/platform/lifecycle` itself.

## API at a glance

| Export | Kind | Use |
| --- | --- | --- |
| `getAppLifecycleState()` | Function | Reads the current normalized state (`active`, `background` or `inactive`) synchronously in any JS context. |
| `subscribeAppLifecycle(listener)` | Function | Imperative subscription for services and adapters. Returns an unsubscribe function. The listener receives `{ previous, current, reason? }`; `reason` is `resume` on `background -> active` and `cold-start` on the synthetic initial event. Throws in one listener are logged and isolated. |
| `useAppLifecycleState()` | React hook | Returns the normalized state and re-renders on change. The snapshot is available on first render; no cold-start event is needed. |
| `useOnAppForeground(handler, options?)` | React hook | Runs `handler(reason)` on `resume` (`background -> active`). `inactive -> active` does not call it. `options.includeColdStart` defaults to `false`; set `true` only for launch work. |
| `useOnAppBackground(handler)` | React hook | Runs when entering `background` from `active` or `inactive`. Repeated background reports are ignored. |
| `resetAppLifecycleForTests(initialState?)` | Function | Clears the shared listener, subscribers and cold-start phase for module-level tests. Prefer the fake driver in feature tests. |
| `createFakeAppLifecycle(initialState?)` | Test driver | Returns `{ emit, background, foreground, inactive, reset, getState }` from `testUtils`. Call `reset()` before mounting a component or registering a subscriber. |

Types: `AppLifecycleState = 'active' | 'background' | 'inactive'`; `AppForegroundReason = 'cold-start' | 'resume'`; `AppLifecycleChange = { previous, current, reason? }`; `AppLifecycleListener`; `UseOnAppForegroundOptions = { includeColdStart?: boolean }`.

One shared React Native `AppState` subscription is attached when the first capability subscriber registers and removed when the last unsubscribes. React Native's pre-bridge `null` / `unknown` and `extension` normalize to `active`.

## Old pattern -> new pattern

| Old pattern | Replace with |
| --- | --- |
| `AppState.addEventListener('change', handler)` in a component or feature service. | `useOnAppForeground` / `useOnAppBackground` / `useAppLifecycleState` in React; `subscribeAppLifecycle` with its returned unsubscribe in services and adapters. |
| `AppState.currentState` read, or a hand-normalized state. | `getAppLifecycleState()` for a one-off read or `useAppLifecycleState()` for rendering. |
| Feature-local previous-state ref comparing `background`/`inactive` to `active` for resume. | `useOnAppForeground` (`resume` only) or `subscribeAppLifecycle` checking `reason === 'resume'`. Preserve any intentional `inactive` behavior explicitly instead of silently dropping it. |
| Initial-mount boolean or cold-start flag around `AppState`. | `useOnAppForeground(..., { includeColdStart: true })` if launch work is required; otherwise keep the default `resume`-only handler. Imperative listeners should handle or ignore `reason === 'cold-start'`. |
| Per-feature React Native listener plus manual `remove()` / last-subscriber bookkeeping. | One capability subscription. Hooks clean up themselves; imperative callers call the returned unsubscribe function once. |
| `AppState` mock in Jest for a touched feature. | `const lifecycle = createFakeAppLifecycle(); lifecycle.reset(); ... lifecycle.background(); lifecycle.foreground();` from `#app/platform/lifecycle/testUtils`. Leave mocks in untouched files alone. |

## Migration rule for touched callers

Before editing or planning a feature, find its raw `AppState` call sites. Migrate the ones inside the scope of the change in the same PR; do not run a standalone sweep and do not touch unrelated callers.

Preserve the caller's current product behaviour, especially whether it counts `inactive` as background or resume. The capability treats `inactive` as state only. If the caller's old behavior intentionally counts `inactive`, keep that behavior explicitly with `useAppLifecycleState` or `subscribeAppLifecycle`; if the task intentionally adopts the normalized contract, state the semantic drift in the PR description. Never change it silently.

When migrating a caller, delete the raw listener, previous-state refs, cold-start flags and feature-local cleanup it leaves behind, and move its tests to the fake lifecycle driver. In the plan or PR, name the lifecycle transitions the feature needs and list the raw `AppState` call sites being migrated.

## Ownership and scope

`@MetaMask/mobile-platform` owns `app/platform/lifecycle`. Feature owners own the reactions: refetch, socket reconnect, timers, app lock, network banner and analytics. `AppStateEventListener` (App Opened / deeplink attribution) and domain lifecycle flows are out of scope and stay where they are.

There is no lint fence for direct `AppState` imports yet. Follow the new-code rule now; migrate direct callers only when a change already reaches them.
