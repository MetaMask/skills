---
name: app-lifecycle
description: >-
  Uses MetaMask Mobile's shared app lifecycle signal for AppState, foreground
  and background transitions, inactive, resume, cold start, pausing or resuming
  timers, refetching on resume, reconnecting sockets on foreground, app lock on
  background, and migrating existing AppState usage. Use when adding or
  changing app foreground/background behavior or reviewing raw AppState
  listeners. Not for business or domain lifecycles, or the extension
  service-worker lifecycle (extension-lifecycle-decoupling).
maturity: stable
base: true
---

# App lifecycle

Use the shared `#app/platform/lifecycle` capability for every foreground,
background, inactive, cold-start and resume signal. It owns the single React
Native `AppState` subscription and normalizes transitions once.

## When To Use

Use this skill for OS app lifecycle behavior on MetaMask Mobile, including
existing code that still imports `AppState` from `react-native`.

- **New code:** In React, use `useOnAppForeground`, `useOnAppBackground` and
  `useAppLifecycleState`. In imperative code, use `subscribeAppLifecycle` and
  `getAppLifecycleState`. Never import `AppState` from `react-native` outside
  `app/platform/lifecycle`.
- **Existing code (migration over time):** Before editing or planning work in
  a file or feature that still uses raw `AppState`, find those call sites and
  migrate the ones in scope of the change to the capability in the same PR.
  Preserve the caller's current product behaviour, including whether `inactive`
  counts as background or resume. Call out semantic drift explicitly instead of
  silently changing it, and delete the raw listener, previous-state flags and
  cold-start flags left behind. Do not launch a standalone sweep or touch
  unrelated callers; adoption spreads through normal work.

Do not use this skill for:

- Screen or route focus and blur; that belongs to `navigation`.
- Network transport, offline detection or reconnect policy; that belongs to
  `device-capability`. This capability only supplies the lifecycle signal.
- Business or domain lifecycles, order/deposit/perps flow states, or any
  feature-owned `*Lifecycle` state machine. Those keep their own lifecycle.
- The extension service-worker lifecycle; use
  `extension-lifecycle-decoupling` for MetaMask Extension.
- `App Opened` / deeplink attribution (`AppStateEventListener`) and feature
  reactions such as refetch, reconnect, pause or app-lock policy. Those stay
  with their owners; this capability only reports the transition.

## Workflow

1. **Name the transitions first.** In the plan or PR, state which lifecycle
   transitions the feature needs (for example `background -> active` only, or
   entering `background`) and list any existing raw `AppState` call sites the
   change will migrate.
2. **Choose the reactive entry point.** Use `useOnAppForeground` for resume
   work (refetch, reconnect, resume timers), `useOnAppBackground` for leaving
   the foreground (pause timers, disconnect sockets, lock the app), and
   `useAppLifecycleState` when the UI must render the current state. Use
   `subscribeAppLifecycle` from services and adapters that are not React
   components.
3. **Handle the foreground reason deliberately.** `useOnAppForeground`
   defaults to `resume` only. Pass `{ includeColdStart: true }` only when the
   feature also needs launch work; otherwise it would duplicate the initial
   mount effect. Imperative `subscribeAppLifecycle` listeners receive a
   `cold-start` event as well, so handle or ignore `reason` explicitly.
4. **Treat `inactive` as state only.** `inactive -> active` is not a resume,
   and `inactive` is not background. Use `useOnAppBackground` for leaving the
   foreground; it fires once when entering `background` from `active` or
   `inactive`. Use `useAppLifecycleState` or `subscribeAppLifecycle` for
   state-only changes.
5. **Migrate only what the change reaches.** Replace raw `AppState` listeners
   and `AppState.currentState` reads in the touched file or feature. Keep the
   caller's existing product behaviour first. If the caller currently counts
   `inactive` as background or resume, do not silently drop or change that:
   preserve it explicitly with a state subscription where the behaviour is
   intentional, or call out the semantic drift in the PR description when the
   change is meant to adopt the normalized contract.
6. **Let the capability own subscription lifetime.** Use the hook cleanup or
   the unsubscribe function returned by `subscribeAppLifecycle`. Do not add a
   second React Native `AppState` listener, keep your own previous-state or
   cold-start flags, or duplicate listener removal.
7. **Test through the capability's test helper.** Drive
   `#app/platform/lifecycle` with `createFakeAppLifecycle()` from
   `#app/platform/lifecycle/testUtils` instead of mocking React Native's
   `AppState`. Call `reset()` before mounting a component or registering an
   imperative subscriber, then use `background()`, `foreground()` and
   `inactive()` to emit transitions. Do not re-test React Native. Keep existing
   `AppState` mocks only in files left untouched; migrate the tests of any
   caller you migrate.

## Transition Contract

| Platform    | Event                         | Change                                       | Foreground handler | Background handler |
| ----------- | ----------------------------- | -------------------------------------------- | ------------------ | ------------------ |
| both        | initial active / cold start   | `active -> active`, `reason: 'cold-start'`   | opt-in only        | no                 |
| iOS         | Control Center / system alert | `active -> inactive`                         | no                 | no                 |
| iOS         | app leaves foreground         | `inactive -> background`                     | no                 | yes                |
| iOS         | app switcher bounce           | `inactive -> active`                         | no                 | no                 |
| iOS/Android | app returns from background   | `background -> active`, `reason: 'resume'`   | yes (`resume`)     | no                 |
| Android     | app leaves foreground         | `active -> background`                       | no                 | yes                |
| both        | duplicate state report        | no event                                     | no                 | no                 |

### Cold start vs resume

- **Cold start** is the synthetic initial active event, delivered only while
  the app has not entered background since process start. `subscribeAppLifecycle`
  delivers it with `reason: 'cold-start'`; `useOnAppForeground` delivers it
  only when `includeColdStart: true`. It is for launch work that is not already
  handled by initial code.
- **Resume** is exactly `background -> active`, with `reason: 'resume'`. It is
  the default event for `useOnAppForeground`. `inactive -> active` is never a
  resume.

### Forbidden patterns

- Importing `AppState` from `react-native` outside `app/platform/lifecycle`.
- Keeping feature-local previous-state refs, initial-mount flags or other
  cold-start flags alongside the capability.
- Treating `inactive` as background or `inactive -> active` as resume.
- Registering per-feature React Native listeners or duplicating the shared
  subscription.
- Duplicating subscription cleanup by removing a native listener or tracking
  subscriber counts in the feature.
- Re-testing React Native's `AppState` behavior in feature tests.

## Troubleshooting

- **Refetch storms on Control Center:** the feature is treating `inactive` as
  background/resume, or is comparing raw previous states itself. iOS opens
  Control Center as `active -> inactive -> active`; use `useOnAppForeground`
  so only `background -> active` triggers refetch.
- **Double lock prompts or lock prompt loops:** the lock handler runs on every
  raw `AppState` change, including `inactive`, or both a hand-written listener
  and the capability are registered. Use one `useOnAppBackground` handler; it
  ignores repeated background reports and does not fire on `inactive`.
- **Socket churn:** sockets reconnect on `inactive -> active` or on cold start,
  or tear down on `inactive`. Reconnect on `resume` only, and keep the shared
  subscription instead of adding a listener per socket owner.
- **Timers resuming early:** timers resume on `inactive -> active` (for example
  after Control Center or a system alert) or on a duplicate foreground event.
  Pause with `useOnAppBackground` and resume with `useOnAppForeground`'s
  `resume`, excluding cold start unless the feature owns launch time.
