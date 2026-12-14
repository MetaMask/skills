---
name: device-permissions
description: >-
  Guides MetaMask Mobile device permission checks and requests through the
  shared platform permissions API. Use when checking or requesting camera,
  microphone, or Bluetooth access, editing an existing permission flow in React
  or non-React code, or migrating direct react-native-permissions imports
  (checkMultiple, request, requestDevicePermissions).
maturity: stable
base: true
---

# Device permissions

## When To Use

Use for new and existing general device permission checks and requests (`camera`, `microphone`, `bluetooth`) in React and non-React code. Wallet and dApp permissions, Vision Camera permissions, and notification-specific flows keep their own APIs.

If a flow needs a general device permission outside the supported keys, extend the shared platform permissions module (and native iOS handler/plist configuration if required) instead of importing `react-native-permissions` directly.

## Workflow

1. **Choose the operation.** Use `checkMultiple` for prompt-free status checks, `request` for a single permission (with an optional Android `rationale`), and `requestDevicePermissions` for a batch request with an aggregated `allGranted` decision. All three are async functions usable from both React handlers/hooks and non-React adapters/services. Follow the repository overlay for imports, contracts, and examples.
2. **Use logical keys and prompt explicitly.** Pass semantic `DevicePermission` keys (`'camera' | 'microphone' | 'bluetooth'`); the capability resolves platform mappings and Android API-level splits internally. Trigger requests from the user action or flow step that needs access — never call `request` or `requestDevicePermissions` just to check status.
3. **Preserve outcomes and errors.** Keep each native status distinct (`granted`, `denied`, `blocked`, `unavailable`, `limited`). Android prompt-free checks cannot report `blocked`. For batch requests, proceed only when `allGranted` is `true` and inspect `statuses` to explain missing access. Native rejections propagate unchanged — handle them separately from permission outcomes. The feature owns retry, fallback, and offering a Settings action; a `blocked` result does not automatically open Settings.
4. **Migrate the flow you touch.** Replace direct `react-native-permissions` calls and manual platform/API-level permission branching in the flow being edited. Preserve product-level guards, prompt timing, status handling, and error behavior unless the task changes them. If migrating a legacy lint-exempt file, remove its exception from the lint config. Leave unrelated call sites alone.
