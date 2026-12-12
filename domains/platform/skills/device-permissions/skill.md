---
name: device-permissions
description: >-
  Guides MetaMask Mobile device permission requests. Use when adding a native
  permission request or editing an existing permission flow in React or
  non-React code, including direct react-native-permissions requests,
  useDevicePermissions, and permission batch requests.
maturity: stable
base: true
---

# Device permissions

## When To Use

Use for new and existing general device permission requests. Wallet and dApp permissions, Vision Camera permissions, and notification-specific flows keep their own APIs.

## Workflow

1. **Choose the API.** Use `useDevicePermissions` in React components and hooks; use `request` or `requestMultiple` in adapters and services. Follow the repository overlay for imports and examples.
2. **Request explicitly.** The feature selects the permission, guards the platform, and calls the request from the action that needs access. Mounting the hook does not prompt.
3. **Preserve outcomes.** Keep each native status distinct: granted, denied, blocked, unavailable, and limited. A rejection is an error. The feature owns retry and fallback; a blocked result does not automatically launch Settings. Keep existing status checks on their current API; do not re-request just to check access.
4. **Migrate the flow you touch.** Replace direct native requests in the flow being edited. Preserve platform and version guards, prompt timing, status handling, and rejection behavior unless the task changes them. Leave unrelated call sites alone.
