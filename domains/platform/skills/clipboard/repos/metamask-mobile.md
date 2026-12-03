---
repo: metamask-mobile
parent: clipboard
---

# Clipboard — MetaMask Mobile

Import the default export from `app/core/ClipboardManager.js`. Use the manager
instead of importing `@react-native-clipboard/clipboard` in new callers.

## Presence and paste

Follow `useHomepageSearchPaste.ts` under
`app/components/Views/TrendingView/search/`: use `hasString()` for initial and
refocus checks, refresh it from `addListener`, and call `getString()` only from
the paste handler. If the presence check fails, treat paste as unavailable.

`addListener` returns the native subscription. In an effect, use
`const subscription = ClipboardManager.addListener(refreshPresence)` and return
`() => subscription?.remove?.()` for cleanup. `getRevision()` counts successful
writes through the manager in this process; it does not track external changes
or clipboard clears. Use the listener to refresh presence.

## Copy and expiry

`app/components/UI/TokenDetails/hooks/useCopyTokenContractAddress.ts` shows an
ordinary copy: await `setString(contractAddress)` before showing the copy toast.
`app/components/Views/RevealPrivateCredential/RevealPrivateCredential.tsx` shows
`setStringExpire` in an existing approved flow.

On iOS, `setStringExpire` tries the native expiring write and falls back to
ordinary, non-expiring `setString` if it fails. On Android, the manager writes
normally and schedules a best-effort clear after 60 seconds. That timer checks
for text at expiry and may clear newer clipboard text; it does not verify that
the original value is still present. Do not promise removal on either platform.
