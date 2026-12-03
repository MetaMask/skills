---
name: clipboard
description: >-
  Use ClipboardManager for clipboard work in MetaMask Mobile. Use when adding
  or reviewing copy/paste, checking clipboard text presence, replacing a direct
  @react-native-clipboard/clipboard call, or reviewing an existing clipboard
  caller.
maturity: stable
base: true
---

# Clipboard

Use the existing `ClipboardManager` for clipboard code, new and existing.

## When To Use

- Adding, updating, or reviewing Mobile clipboard presence, paste, or copy.
- Editing a file that directly imports `@react-native-clipboard/clipboard`.

## Workflow

- **Text presence:** Use `await ClipboardManager.hasString()`. For UI that stays
  in sync, refresh presence when the view gains focus and when the clipboard
  listener fires. Remove the subscription during cleanup.
- **Explicit paste:** Call `await ClipboardManager.getString()` inside the
  user's paste handler. Handle empty text and validate it for the destination.
  Never read clipboard contents just to decide whether to show a paste control.
- **Ordinary copy:** Use `await ClipboardManager.setString(text)` in the copy
  handler. Show success feedback only after the write resolves.
- **Existing approved sensitive copy:** Prefer
  `await ClipboardManager.setStringExpire(text)`. Expiry is best effort. Keep
  the existing approval and access checks; do not add credential-copy flows.

## Existing Direct Callers

When editing a caller that imports the native library directly, move `hasString`,
`getString`, `addListener`, and `setString` to the same methods on
`ClipboardManager`. `setString` also increments the manager revision.
Preserve listener cleanup, write handling, and clipboard lifetime.
Leave untouched callers, the manager's native import, and shared native mocks in place.
