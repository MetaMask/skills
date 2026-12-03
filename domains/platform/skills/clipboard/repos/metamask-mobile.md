---
repo: metamask-mobile
parent: clipboard
---

# Clipboard — MetaMask Mobile

Import the default export from `app/core/ClipboardManager.js`.

## Presence and paste

See `app/components/Views/TrendingView/search/useHomepageSearchPaste.ts` for
focus checks and subscription cleanup (`subscription?.remove?.()`). If the
presence check fails, treat paste as unavailable. The homepage uses
`getRevision()` to suppress repeat paste prompts, not to detect presence.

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

Find native imports with `git grep -l "@react-native-clipboard/clipboard" -- app`.
See `app/components/UI/SrpInputGrid/index.tsx` for a direct caller.
