---
name: app-lifecycle
description: >-
  Use MetaMask Mobile's shared app lifecycle signal from
  `#app/platform/lifecycle` for new code and for edits or reviews of raw
  `AppState` callers. Covers `AppState`, `AppState.addEventListener`,
  `AppState.currentState`, `getAppLifecycleState`, `subscribeAppLifecycle`,
  `useAppLifecycleState`, `useOnAppForeground`, `useOnAppBackground`, and
  `createFakeAppLifecycle`, plus foreground/background transitions, `inactive`
  interruptions, resume after background, state normalization, incremental
  migration, and lifecycle tests. Not for domain lifecycle flows, screen focus,
  network transport, or the extension service-worker lifecycle
  (`extension-lifecycle-decoupling`).
maturity: stable
base: true
---

# App lifecycle

Use the shared `#app/platform/lifecycle` capability for every foreground,
background, inactive and resume signal on MetaMask Mobile. It owns the single
process-lifetime React Native `AppState` subscription, normalizes states once
and exposes one signal for React and non-React code.

The target checkout is the source of truth. Read
`app/platform/lifecycle/README.md`, `index.ts` and `types.ts` in the checkout
before using the API; if the checkout disagrees with this skill or its overlay,
the checkout wins.

## When To Use

Use this skill for new lifecycle behavior and for edits or reviews of existing
manual `AppState` callers that are in scope of the change.

Triggers include:

- Adding or changing app foreground/background behavior, resume side effects,
  background cleanup, or rendering from the app lifecycle state.
- Editing or reviewing a file that imports `AppState` from `react-native`,
  calls `AppState.addEventListener('change', ...)`, or reads
  `AppState.currentState`.
- Using or reviewing `#app/platform/lifecycle` APIs: `getAppLifecycleState`,
  `subscribeAppLifecycle`, `useAppLifecycleState`, `useOnAppForeground`,
  `useOnAppBackground`, or `createFakeAppLifecycle`.
- Writing or migrating tests for any of the above.

Do not use this skill for:

- Untouched legacy `AppState` callers outside the current task, or the
  capability itself, which owns the shared native `AppState` subscription.
- `AppStateEventListener` (`App Opened` / deeplink analytics).
- Domain or business lifecycle flows such as Perps, Ramps, orders or deposits,
  or feature-owned `*Lifecycle` state machines.
- Feature-owned policies such as refetch, socket reconnect, timer pause or
  app-lock behavior. This capability only supplies the lifecycle signal.
- Screen or route focus and blur; that belongs to `navigation`.
- Network transport, offline detection or reconnect policy; that belongs to
  `device-capability`.
- The MetaMask Extension service-worker lifecycle; use
  `extension-lifecycle-decoupling`.

## Workflow

1. **Choose the entry point from `#app/platform/lifecycle`.** Import from the
   public entry point, never internal files:
   - `useAppLifecycleState()` in React components that render from the
     normalized state. It uses `useSyncExternalStore` and the snapshot is
     available on the first render.
   - `useOnAppForeground(handler)` in React components for side effects on
     resume after `background`, directly or through an intermediate `inactive`.
     It does not run on mount or after `active -> inactive -> active`
     interruptions such as Control Center or system alerts.
   - `useOnAppBackground(handler)` in React components for side effects on the
     first entry into `background` from `active`, including through an
     intermediate `inactive`. It ignores duplicate `background` reports and iOS
     `background -> inactive -> background` peeks that never return to `active`.
   - `getAppLifecycleState()` and `subscribeAppLifecycle(listener)` in
     non-React services, adapters and controllers. Use
     `getAppLifecycleState()` for a one-off read and `subscribeAppLifecycle` for
     transitions. The listener receives `{ previous, current }` with
     `previous !== current`; intermediate `inactive` transitions are emitted as
     is, throwing listeners are logged and isolated so the other listeners
     still run, and duplicate registrations of the same function stay
     independent. Call the returned unsubscribe function on cleanup.

2. **Migrate in-scope manual `AppState` callers as you go.** When editing or
   reviewing a file or feature that already uses `AppState` directly, actively
   migrate that in-scope caller to `#app/platform/lifecycle` in the same change
   or PR. Do not touch unrelated files outside the task's scope, and do not run
   a standalone sweep.
   - Replace `AppState.currentState` reads with `getAppLifecycleState()` or
     `useAppLifecycleState()` when the UI must render the state.
   - Replace `AppState.addEventListener('change', ...)` with
     `subscribeAppLifecycle`, `useOnAppForeground` or `useOnAppBackground`, as
     appropriate.
   - Remove manual `prevState` refs or state, `inactive` guards handled by the
     capability, and feature-local listener bookkeeping. Keep the caller's
     current product behavior; if it intentionally treats `inactive` as
     background or resume, preserve that explicitly through state instead of
     silently changing behavior, and state any intentional semantic drift in
     the PR description.
   - Preserve cleanup (hook cleanup or the returned unsubscribe), and migrate
     the caller's tests to `createFakeAppLifecycle`.

3. **Do not recreate lifecycle tracking.** In new or migrated code, never
   import `AppState` from `react-native`; import from
   `#app/platform/lifecycle` instead. Never add a second listener, per-feature
   subscriber counts, manual previous-state refs, or mount/cold-start flags.
   There is no synthetic launch event: use `useEffect` for mount work.

4. **Respect normalized states and transition rules.** States are `active`,
   `background` and `inactive`. React Native's pre-bridge `null`/`unknown` and
   `extension` normalize to `active`. The capability seeds from
   `AppState.currentState` on module load and attaches its single
   `AppState` listener once for the process lifetime. It tracks transitions
   even with zero subscribers, has no history from before module load, and
   ignores repeated reports of the same state. If the seeded state is
   `background`, the next transition to `active` counts as a resume.

5. **Test through the capability's fake driver.** Use
   `createFakeAppLifecycle` from `#app/platform/lifecycle/testUtils` instead of
   mocking `react-native`'s `AppState`. Call `reset()` before mounting a
   component or registering hooks or imperative subscribers, then drive
   transitions with `background()`, `foreground()` and `inactive()`, or pass a
   raw state to `emit()`. Read the current normalized state with `getState()`.
   Keep existing `AppState` mocks only in files left untouched.

## Transition contract

| Platform     | Event                                 | Change                                   | `useOnAppForeground` | `useOnAppBackground` |
| ------------ | ------------------------------------- | ---------------------------------------- | -------------------- | -------------------- |
| both         | mount / initial active                | no synthetic event                       | no                   | no                   |
| iOS          | Control Center / system alert         | `active -> inactive`                     | no                   | no                   |
| iOS          | app leaves foreground                 | `inactive -> background`                 | no                   | yes                  |
| iOS          | interruption ends without background  | `inactive -> active`                     | no                   | no                   |
| iOS          | app returns via inactive              | `background -> inactive -> active`       | once, on `active`    | no                   |
| iOS/Android  | app returns directly from background  | `background -> active`                   | yes                  | no                   |
| Android      | app leaves foreground                 | `active -> background`                   | no                   | yes                  |
| iOS          | peeks and returns to background       | `background -> inactive -> background`   | no                   | no                   |
| both         | duplicate state report                | no event                                 | no                   | no                   |

`useOnAppForeground` runs only when the app becomes `active` after being in
`background` since it was last `active`, including via an intermediate
`inactive`. `useOnAppBackground` runs once when entering `background` from
`active` or `inactive`, and ignores further background reports until the app
returns to `active`. Entering `inactive` fires neither hook.

## Testing example

```ts
import { createFakeAppLifecycle } from '#app/platform/lifecycle/testUtils';

const lifecycle = createFakeAppLifecycle();

beforeEach(() => {
  lifecycle.reset('active');
});

it('refetches on resume', () => {
  // render the component or register the subscriber after reset()
  lifecycle.background();
  lifecycle.foreground(); // emits background -> active
  expect(fetchMock).toHaveBeenCalled();
});
```

The fake driver exposes `emit(state)`, `background()`, `foreground()`,
`inactive()`, `reset(initialState?)` and `getState()`. `emit` accepts
`active`, `background`, `inactive`, `extension`, `unknown` and `null`. Call
`reset()` before mounting components or subscribing so subscriptions start from
the desired state and no stale listeners remain.

## Troubleshooting

- **Refetch storms on Control Center:** the feature is treating `inactive` as
  background or resume, or comparing raw previous states itself. iOS opens
  Control Center as `active -> inactive -> active`; use `useOnAppForeground` so
  only a return from `background` triggers refetch.
- **Double lock prompts or loops:** the lock handler runs on every raw
  `AppState` change, including `inactive`, or both a hand-written listener and
  the capability are registered. Use one `useOnAppBackground` handler; it
  ignores repeated background reports and does not fire on `inactive`.
- **Socket churn:** sockets reconnect on `inactive -> active` or a duplicate
  foreground report, or tear down on `inactive`. Reconnect on
  `useOnAppForeground` / a `background -> active` transition only, and keep the
  shared subscription instead of adding a listener per feature owner.
- **Timers resuming early:** timers resume on `inactive -> active` or are
  started by a manual cold-start flag around `AppState`. Pause with
  `useOnAppBackground`, resume with `useOnAppForeground`, and use `useEffect`
  for mount work; there is no synthetic launch event.
