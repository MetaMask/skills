---
repo: metamask-mobile
parent: open-link
---

# Open link — MetaMask Mobile

The contract source of truth is `app/platform/links/README.md`. Read it before relying on an option or result detail; this overlay does not restate it.

- `app/platform/links` exports `openLink(url, options)`, `useOpenLink()` and the `OpenLinkMode`, `OpenLinkOptions`, `OpenLinkResult` and `OpenLinkSurface` types. Import from that entry point only.
- `mode` is `'system'` (`Linking.openURL`; `https:`, `mailto:`, `tel:`, `itms-apps:`, `market:`) or `'sheet'` (`react-native-inappbrowser-reborn`; `https:` only). A sheet's `fallback` is `'webview'` (default, accepts `title`), `'system'` or `'none'`.
- `useOpenLink()` returns `{ openLink, isOpening }`. Its `openLink` also accepts `closeSheet`, called once after native dismissal while the hook is mounted.
- `OpenLinkResult` is `opened` (with the `mode`), `rejected` (`invalid-url`, `blocked-scheme`, `metamask-link`, `in-flight`) or `failed` (with a sanitized `error`). The promise always resolves.
- Ownership is `@MetaMask/mobile-platform`. There is no lint rule, so existing direct `Linking.openURL` and `InAppBrowser` callers stay as they are until their feature team migrates them.

## React: open from a bottom sheet

Keep the sheet mounted while the native sheet is open. `closeSheet` runs once after dismissal.

```tsx
import { useOpenLink } from '#app/platform/links';

function useOpenHelpCenter(
  closeSheet: () => void,
  showLinkFailure: () => void,
) {
  const { openLink, isOpening } = useOpenLink();

  async function onOpenHelpCenter() {
    const result = await openLink('https://support.example.com/help', {
      mode: 'sheet',
      fallback: 'system',
      logContext: 'help-center',
      closeSheet,
    });

    if (result.status !== 'opened') {
      showLinkFailure();
    }
  }

  return { onOpenHelpCenter, isOpening };
}
```

## Adapter or service: system link

```ts
import { openLink } from '#app/platform/links';

async function contactSupport(email: string) {
  const result = await openLink(`mailto:${email}`, { mode: 'system' });
  return result.status === 'opened';
}
```

## Tests

Mock `react-native-inappbrowser-reborn` and `Linking.openURL`, or mock `#app/platform/links` in a feature test. Assert the mode and URL passed, and the feature's handling of `opened`, `rejected` and `failed`. Do not assert the platform's internal validation in a feature test.
