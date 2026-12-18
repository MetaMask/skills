---
name: app-lifecycle
description: >-
  Use when adding, testing, or reviewing MetaMask Mobile app lifecycle code:
  foreground, background, resume, `inactive` interruptions, or migration of
  direct React Native `AppState` usage to `#app/platform/lifecycle`. Not for
  screen focus, network connectivity, domain lifecycle, or the Extension
  service-worker lifecycle.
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
- Editing or reviewing `AppState` usage in scope (`AppState` imported from
  `react-native`, `AppState.addEventListener('change', ...)`, or
  `AppState.currentState`).
- Using or reviewing code that imports from `#app/platform/lifecycle` or its
  test utilities.
- Writing or migrating tests for any of the above.

Do not use this skill for:

- Untouched legacy `AppState` callers outside the current task, or changes to
  the shared lifecycle capability itself.
- `AppStateEventListener` (`App Opened` / deeplink analytics).
- Domain or business lifecycle flows such as Perps, Ramps, orders or deposits,
  or feature-owned `*Lifecycle` state machines.
- Feature decisions about refetching, pausing timers, or locking the app.
- Screen or route focus and blur.
- Network transport, offline detection, or reconnect policy.
- The MetaMask Extension service-worker lifecycle.

## Workflow

1. **Read the capability in the checkout first.** Open
   `app/platform/lifecycle/README.md`, `index.ts`, `types.ts`, the
   implementation, and its tests/test utilities before choosing an entry point
   or relying on lifecycle behavior. Use the checkout to verify exports and
   transition semantics. If `app/platform/lifecycle/` is absent in the
   checkout, keep existing `AppState` usage until the capability is available.

2. **Choose the public entry point from the current docs.** Pick the documented
   API that matches the need: React state rendering, React foreground/background
   side effects, non-React reads/subscriptions, or test lifecycle driving.
   Import from the public `#app/platform/lifecycle` entry point, never internal
   files, and use the test helper from `#app/platform/lifecycle/testUtils`.

3. **Migrate in-scope manual `AppState` callers as you go.** When the task
   touches or reviews a caller's direct `AppState` usage, actively migrate
   that in-scope caller to `#app/platform/lifecycle` in the same change or PR.
   Do not migrate unrelated `AppState` callers (even in the same file) and do
   not run a standalone sweep.
   - Replace `AppState.currentState` reads with the documented capability read
     or state hook.
   - Replace `AppState.addEventListener('change', ...)` with the documented
     hook or subscription that matches the caller's need.
   - Remove manual previous-state tracking and `inactive` guards only when the
     checkout documents that the chosen entry point already handles them.
   - Preserve the caller's current product behavior. If it intentionally treats
     `inactive` differently from the default contract, preserve that
     explicitly; if you intentionally change behavior to adopt the default
     contract, state that semantic drift in the PR description.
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

## Troubleshooting

- **Refetch storms on Control Center:** check whether the feature treats
  `inactive` as background or resume, or compares raw previous states itself.
  Use the documented foreground entry point.
- **Double lock prompts or loops:** check for duplicate subscriptions, raw
  `AppState` listeners or repeated background handling. Use one documented
  background entry point.
- **Socket churn:** check whether reconnect logic reacts to `inactive` or
  duplicate reports instead of the documented foreground signal, and remove
  per-feature raw listeners in favour of the shared capability.
- **Timers resuming early:** check whether timers are paused/resumed on raw
  `AppState` changes or started by a manual cold-start flag. Use the documented
  foreground/background entry points and handle mount work without a synthetic
  launch event.
