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

Use the shared `#app/platform/lifecycle` capability for app foreground,
background, inactive and resume signals on MetaMask Mobile. The capability's
own documentation and source in the target checkout are the source of truth for
its API and transition behavior; this skill covers when to use it, migration
and repo workflow.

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

1. **Read the capability in the checkout first.** Open
   `app/platform/lifecycle/README.md`, `index.ts`, `types.ts`, the
   implementation, and its tests/test utilities before choosing an entry point
   or relying on lifecycle behavior. Do not rely on remembered signatures,
   export names, normalization rules or transition tables from this skill. If
   the checkout differs from this skill or its overlay, the checkout wins.

2. **Choose the public entry point from the current docs.** Pick the documented
   API that matches the need: React state rendering, React foreground/background
   side effects, non-React reads/subscriptions, or test lifecycle driving.
   Import from the public `#app/platform/lifecycle` entry point, never internal
   files, and use the test helper from `#app/platform/lifecycle/testUtils`.

3. **Migrate in-scope manual `AppState` callers as you go.** When editing or
   reviewing a file or feature that already uses `AppState` directly, actively
   migrate that in-scope caller to `#app/platform/lifecycle` in the same change
   or PR. Do not touch unrelated files outside the task's scope, and do not run
   a standalone sweep.
   - Replace `AppState.currentState` reads with the documented capability read
     or state hook.
   - Replace `AppState.addEventListener('change', ...)` with the documented
     hook or subscription that matches the caller's need.
   - Remove manual previous-state tracking and `inactive` guards only when the
     checkout documents that the chosen entry point already handles them.
   - Preserve the caller's current product behavior. If it intentionally treats
     `inactive` differently from the default contract, preserve that explicitly
     and state any intentional semantic drift in the PR description.
   - Preserve cleanup (hook cleanup or returned unsubscribe), and migrate the
     caller's tests to the documented test helper.

4. **Do not recreate lifecycle tracking.** In new or migrated code, never
   import `AppState` from `react-native`; import from
   `#app/platform/lifecycle` instead. Never add a second listener, per-feature
   subscriber counts, manual previous-state refs, or mount/cold-start flags
   around `AppState`. Read the checkout docs for how mount work and transitions
   are handled.

5. **Test through the capability's test helper.** Read the checkout's testing
   section and `testUtils.ts` for the current driver and reset pattern. Use that
   helper instead of mocking `react-native`'s `AppState` in touched files, and
   leave existing `AppState` mocks only in files left untouched.

6. **Keep the contract in the checkout.** Do not copy API signatures, type
   definitions, state normalization tables or transition rules into this skill
   or its overlay. When the capability changes, follow the checkout; update
   only workflow or repo-specific guidance here when that guidance changes.

## Troubleshooting

- **Refetch storms on Control Center:** check whether the feature treats
  `inactive` as background or resume, or compares raw previous states itself.
  Use the documented foreground entry point and confirm its behavior in the
  checkout.
- **Double lock prompts or loops:** check for duplicate subscriptions, raw
  `AppState` listeners or repeated background handling. Use one documented
  background entry point and verify its semantics against the checkout and its
  tests.
- **Socket churn:** check whether reconnect logic reacts to `inactive` or
  duplicate reports instead of the documented foreground signal, and remove
  per-feature raw listeners in favour of the shared capability.
- **Timers resuming early:** check whether timers are paused/resumed on raw
  `AppState` changes or started by a manual cold-start flag. Use the documented
  foreground/background entry points and handle mount work without a synthetic
  launch event; verify the current contract in the checkout.
