---
name: app-settings
description: >-
  Guides MetaMask Mobile app settings launches. Use when adding an Open Settings
  action or editing an existing app Settings launch or recovery flow in React
  or non-React code, including direct Linking.openSettings calls,
  useOpenAppSettings, and openAppSettings.
maturity: stable
base: true
---

# App settings

## When To Use

Use for new and existing launches of this app's system settings. Notification-specific settings flows keep their own APIs.

## Workflow

1. **Choose the API.** Use `useOpenAppSettings` in React components and hooks; use `openAppSettings` in adapters and services. Follow the repository overlay for imports and examples.
2. **Keep launch explicit.** Bind new launches to a user action. A blocked permission can justify offering a Settings button; it does not automatically open Settings.
3. **Keep launch and access separate.** Launch success does not grant access or indicate that a setting changed. If needed, re-read state through the feature's existing flow when the app returns. Do not re-request a permission just to check access.
4. **Migrate the flow you touch.** Replace direct `Linking.openSettings` calls in the flow being edited. Preserve its trigger and failure feedback unless the task changes them. Leave unrelated call sites alone.
