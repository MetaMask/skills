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

- Adding or reviewing clipboard presence, paste, or copy in Mobile.
- Updating a `ClipboardManager` caller.
- Touching a file that imports `@react-native-clipboard/clipboard` directly.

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

Many files still import `@react-native-clipboard/clipboard` directly. Replace
that import when the change you are already making edits the file. Do not sweep
untouched files in the same change, and do not report them as fixed.

The swap is mechanical, because the manager wraps the same library:

| Direct native call | Use instead | Difference |
|--------------------|-------------|------------|
| `Clipboard.setString(text)` | `ClipboardManager.setString(text)` | Also bumps the manager revision |
| `Clipboard.hasString()` | `ClipboardManager.hasString()` | None |
| `Clipboard.getString()` | `ClipboardManager.getString()` | None |
| `Clipboard.addListener(fn)` | `ClipboardManager.addListener(fn)` | None; keep `.remove()` cleanup |

Keep existing write handling and clipboard lifetime when migrating. Never
switch a copy to `setStringExpire()` as part of a mechanical migration. Leave
the manager's own native import and shared native test mocks in place.
