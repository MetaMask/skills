---
name: device-permissions
description: >-
  Guides MetaMask Mobile native device permission checks, requests, and
  validation, including camera, microphone, Bluetooth, location, and other
  react-native-permissions keys. Use when adding or editing any permission
  request, prompt, status check, or grant handling in React or non-React code,
  when migrating direct react-native-permissions imports, or when choosing
  between checkMultiple, request, and requestDevicePermissions. Not for wallet
  or dApp permissions, Vision Camera, or notification-specific flows.
maturity: stable
base: true
---

# Device permissions

## When To Use

Use for any native device permission check or request in React and non-React code, new or existing. Wallet and dApp permissions, Vision Camera permissions, and notification-specific flows keep their own APIs.

Supported keys (`camera`, `microphone`, `bluetooth`) go through the shared capability. For any other react-native-permissions key (for example location), do not extend the shared module inside a flow edit and do not add a direct `react-native-permissions` import to a file the lint rule covers. Keep the existing call where it is, and report the capability extension as a follow-up.

## Workflow

1. **Choose the operation.** Use `checkMultiple` for prompt-free status checks, `request` for a single permission (with an optional Android `rationale`), and `requestDevicePermissions` for a batch request with an aggregated `allGranted` decision. Only `request` takes a `rationale`; batch requests do not. All three are async functions usable from both React handlers/hooks and non-React adapters/services. Follow the repository overlay for imports, contracts, and examples.
2. **Use logical keys and prompt explicitly.** Pass semantic `DevicePermission` keys (`'camera' | 'microphone' | 'bluetooth'`); the capability resolves platform mappings and Android API-level splits internally. Trigger requests from the user action or flow step that needs access — never call `request` or `requestDevicePermissions` just to check status.
3. **Preserve outcomes and errors.** Keep each native status distinct (`granted`, `denied`, `blocked`, `unavailable`, `limited`). Android prompt-free checks cannot report `blocked`. For batch requests, proceed only when `allGranted` is `true` and inspect `statuses` to explain missing access. Native rejections propagate unchanged — handle them separately from permission outcomes. The feature owns retry, fallback, and offering a Settings action; a `blocked` result does not automatically open Settings.
4. **Migrate the flow you touch.** Replace direct `react-native-permissions` calls and manual platform/API-level permission branching in the flow being edited. Preserve product-level guards, prompt timing, status handling, and error behavior unless the task changes them. If the existing call passes a rationale to a batch, keep the rationale path or report the gap before migrating. If migrating a legacy lint-exempt file, remove its exception from the lint config. Leave unrelated call sites alone.
