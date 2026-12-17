---
repo: metamask-mobile
parent: app-lifecycle
---

# App lifecycle — MetaMask Mobile

Capability PR: [MetaMask/metamask-mobile#42279](https://github.com/MetaMask/metamask-mobile/pull/42279).
Owned by `@MetaMask/mobile-platform`.

## Source of truth

The capability lives in `app/platform/lifecycle/` and documents its own public
contract. Before using or changing lifecycle code, read `README.md`, `index.ts`,
`types.ts`, the implementation and the tests/test utilities in the target
checkout. If the checkout disagrees with this skill or overlay, the checkout
wins; follow the checkout and update only repo-specific guidance here.

Do not duplicate the API, types, transition tables, normalization rules or
test-driver methods in this overlay. They belong to `app/platform/lifecycle/`
and will change there.

## Repo-specific guidance

- Import from the public `#app/platform/lifecycle` entry point, never internal
  files. Read `index.ts`, `types.ts` and `README.md` for the exact current
  exports. Use the test helper from `#app/platform/lifecycle/testUtils`.
- New and migrated code must not import `AppState` from `react-native`;
  untouched legacy callers remain until their feature migrates them to the
  capability.
- Choose the entry point from the checkout documentation based on the need:
  React state rendering, React foreground/background side effects, non-React
  reads/subscriptions, or test lifecycle driving.
- When editing or reviewing a file that already uses `AppState` directly,
  migrate the in-scope caller to `#app/platform/lifecycle` in the same change.
  Remove the raw listener, manual previous-state tracking, guards covered by the
  chosen entry point, and feature-local cleanup it leaves behind. Preserve the
  caller's behavior; if the change intentionally adopts different behavior,
  call out the semantic drift in the PR description. Move touched tests to the
  capability's test helper. Do not launch a standalone sweep and do not touch
  unrelated callers outside the task's scope.
- In the plan or PR, name the lifecycle transitions the feature needs and list
  the raw `AppState` call sites being migrated. Never change lifecycle behavior
  silently.
- There is no lint fence for direct `AppState` imports yet. Follow the
  new-code rule now; migrate direct callers only when a change already reaches
  them.

## Ownership and scope

`@MetaMask/mobile-platform` owns `app/platform/lifecycle`. Feature owners own
reactions: refetch, socket reconnect, timers, app lock, network banner and
analytics. `AppStateEventListener` (`App Opened` / deeplink attribution) and
domain lifecycle flows (Perps, Ramps, orders, deposits) are out of scope and
stay where they are.
