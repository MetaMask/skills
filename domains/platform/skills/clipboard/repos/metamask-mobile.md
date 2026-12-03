---
repo: metamask-mobile
parent: clipboard
---

# Clipboard — MetaMask Mobile

Import the default export from `app/core/ClipboardManager.js`. Use the manager
instead of importing `@react-native-clipboard/clipboard`.

## Presence and paste

For an example of focus checks and listener cleanup, see
`app/components/Views/TrendingView/search/useHomepageSearchPaste.ts`. Use
`hasString()` for presence and `getString()` only in the paste handler. If the
presence check fails, treat paste as unavailable.

`addListener` returns the native subscription. In an effect, use
`const subscription = ClipboardManager.addListener(refreshPresence)` and return
`() => subscription?.remove?.()` for cleanup. The homepage also uses
`getRevision()` to suppress repeat paste prompts for a consumed revision.
The revision counts successful writes through the manager in this process.
Native writes bypass that counter; presence still comes from `hasString()`
and listener updates.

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

## Migrating a direct caller

Use `git grep -l "@react-native-clipboard/clipboard" -- app` to locate native
imports, including the manager and test mocks. For example,
`app/components/UI/SrpInputGrid/index.tsx` uses `hasString`, `addListener` with
`.remove()` cleanup, and `getString` on paste. When editing that caller, move
all three calls to `ClipboardManager` and keep the same cleanup and paste
behavior.
