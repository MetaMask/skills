---
name: clipboard
description: >-
  Use ClipboardManager for clipboard work in MetaMask Mobile. Use when adding
  or reviewing copy/paste, checking clipboard text presence, updating a
  ClipboardManager caller, or considering an import from
  @react-native-clipboard/clipboard.
maturity: stable
base: true
---

# Clipboard

Use the existing `ClipboardManager` for new clipboard code. Leave unrelated
legacy native clipboard callers in place.

## When To Use

- Adding or reviewing clipboard presence, paste, or copy in Mobile.
- Updating a `ClipboardManager` caller or considering a native clipboard import.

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
