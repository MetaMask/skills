---
repo: metamask-mobile
parent: app-lifecycle
---

# App lifecycle — MetaMask Mobile

Capability PR: [MetaMask/metamask-mobile#42279](https://github.com/MetaMask/metamask-mobile/pull/42279).
Owned by `@MetaMask/mobile-platform`.

The target checkout is the source of truth. Before using the API, read
`app/platform/lifecycle/README.md`, `index.ts`, `types.ts`, `lifecycle.ts` and
`testUtils.ts` in the checkout. If the checkout README, exports or tests are
newer than this overlay or disagree with it, the checkout wins; follow the
checkout and update this overlay in a follow-up skills change.

## Exact imports

```ts
import {
  getAppLifecycleState,
  subscribeAppLifecycle,
  useAppLifecycleState,
  useOnAppBackground,
  useOnAppForeground,
  type AppLifecycleChange,
  type AppLifecycleListener,
  type AppLifecycleState,
} from '#app/platform/lifecycle';

import { createFakeAppLifecycle } from '#app/platform/lifecycle/testUtils';
```

Import from `#app/platform/lifecycle`, never internal files. New and migrated
code must not import `AppState` from `react-native`; untouched legacy callers
remain until their feature migrates them to the capability.

## API at a glance

| Export | Kind | Use |
| --- | --- | --- |
| `getAppLifecycleState()` | Function | Reads the current normalized state (`active`, `background` or `inactive`) synchronously in any JS context. |
| `subscribeAppLifecycle(listener)` | Function | Imperative subscription for services and adapters. Returns an unsubscribe function. The listener receives `{ previous, current }` with `previous !== current`; intermediate `inactive` transitions are emitted as-is. Throws in one listener are logged and isolated. Duplicate registrations of the same function stay independent. |
| `useAppLifecycleState()` | React hook | Returns the normalized state and re-renders on change. Built on `useSyncExternalStore`; the snapshot is available on first render. |
| `useOnAppForeground(handler)` | React hook | Runs `handler()` on resume (`background -> active`, directly or through `inactive`). Does not run on mount or after `active -> inactive -> active`. Keeps the latest handler via `useEffectEvent`. |
| `useOnAppBackground(handler)` | React hook | Runs `handler()` on first entry into `background` from `active` or `inactive`. Ignores repeated background reports and iOS `background -> inactive -> background` peeks. Keeps the latest handler via `useEffectEvent`. |
| `createFakeAppLifecycle(initialState?)` | Test driver | Returns `{ emit, background, foreground, inactive, reset, getState }` from `testUtils`. Call `reset()` before mounting a component or registering a subscriber. |

Types:

```ts
type AppLifecycleState = 'active' | 'background' | 'inactive';

interface AppLifecycleChange {
  previous: AppLifecycleState;
  current: AppLifecycleState;
}

type AppLifecycleListener = (change: AppLifecycleChange) => void;
```

`subscribeAppLifecycle` takes an `AppLifecycleListener`; hooks take `() => void`
handlers. `createFakeAppLifecycle`'s `emit` accepts `active`, `background`,
`inactive`, `extension`, `unknown` and `null`; `reset(initialState?)` defaults
to `'active'`.

## Module lifetime and normalization

The capability seeds its state from `AppState.currentState` on module load and
attaches one `AppState.addEventListener('change', ...)` for the process
lifetime. It tracks transitions even with zero subscribers and has no history
from before module load; if the initial state is `background`, the next
transition to `active` counts as a resume. Repeated reports of the same state
produce no event. There is no synthetic launch event; code that must run on
mount uses `useEffect`.

React Native's pre-bridge `null` / `unknown` values and `extension` normalize to
`active`. The internal test reset/emitter helpers are not exported from the
public entry point; production code must not reset the lifecycle.

## Old pattern -> new pattern

| Old pattern | Replace with |
| --- | --- |
| `AppState.addEventListener('change', handler)` in a component or feature service. | `useOnAppForeground` / `useOnAppBackground` / `useAppLifecycleState` in React; `subscribeAppLifecycle` with its returned unsubscribe in services and adapters. |
| `AppState.currentState` read, or a hand-normalized state. | `getAppLifecycleState()` for a one-off read or `useAppLifecycleState()` for rendering. |
| Feature-local previous-state ref comparing `background`/`inactive` to `active` for resume. | `useOnAppForeground` or `subscribeAppLifecycle` comparing `previous`/`current`. Preserve intentional `inactive` behavior explicitly instead of silently dropping it. |
| Initial-mount boolean or cold-start flag around `AppState`. | `useEffect` for mount work; there is no synthetic launch event. |
| Per-feature React Native listener plus manual `remove()` / last-subscriber bookkeeping. | One capability subscription. Hooks clean up themselves; imperative callers call the returned unsubscribe function once. |
| `inactive` guard that exists only to filter raw `AppState` changes. | Remove it when the chosen hook or subscription already provides the transition; keep it explicitly if the caller intentionally treats `inactive` as background or resume. |
| `AppState` mock in Jest for a touched feature. | `const lifecycle = createFakeAppLifecycle(); lifecycle.reset(); ... lifecycle.background(); lifecycle.foreground();` from `#app/platform/lifecycle/testUtils`. Leave mocks in untouched files alone. |

## Migration rule for touched callers

When editing or reviewing a file that already uses `AppState` directly, migrate
the in-scope caller to `#app/platform/lifecycle` in the same change. Remove the
raw listener, previous-state refs, `inactive` guards handled by the capability,
and feature-local cleanup it leaves behind, preserve the caller's behavior, and
move its tests to `createFakeAppLifecycle`. Do not launch a standalone sweep and
do not touch unrelated callers outside the task's scope.

Name the lifecycle transitions the feature needs and list the raw `AppState`
call sites being migrated in the plan or PR. If the caller intentionally counts
`inactive` as background or resume, keep that behavior explicitly with
`useAppLifecycleState` or `subscribeAppLifecycle`; if the change intentionally
adopts the normalized contract, call out the semantic drift in the PR
description. Never change it silently.

## Ownership and scope

`@MetaMask/mobile-platform` owns `app/platform/lifecycle`. Feature owners own
reactions: refetch, socket reconnect, timers, app lock, network banner and
analytics. `AppStateEventListener` (`App Opened` / deeplink attribution) and
domain lifecycle flows (Perps, Ramps, orders, deposits) are out of scope and
stay where they are.

There is no lint fence for direct `AppState` imports yet. Follow the new-code
rule now; migrate direct callers only when a change already reaches them.
