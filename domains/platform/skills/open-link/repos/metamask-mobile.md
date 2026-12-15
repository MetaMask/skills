---
repo: metamask-mobile
parent: open-link
---

# Open link — MetaMask Mobile

Use `app/platform/links` in the target checkout as the contract reference: `index.ts` for the public exports, `types.ts` for options and results, and `openLink.test.ts` for the behavioral contract. For details, read `openLink.ts` and `useOpenLink.ts` in the same directory.

- Import from `#app/platform/links`. The public exports are `openLink(url, options, onSheetDismissed?)`, `useOpenLink()` and the `OpenLinkMode`, `OpenLinkOptions`, `OpenLinkResult` and `OpenLinkSurface` types.
- `mode` is `'system'` (`Linking.openURL` without a preflight; `https:`, `mailto:`, `tel:`, `itms-apps:`, `market:`) or `'sheet'` (Safari View Controller on iOS, Custom Tabs on Android; `https:` only). Use complete URLs; the API validates without rewriting them.
- Sheet fallback is `'webview'` (default; accepts `title` and requires ready navigation), `'system'` or `'none'`. The API validates only the initial URL; SimpleWebview does not apply the dapp browser's phishing checks. Use WebView only for feature-approved destinations. For untrusted destinations, choose `'system'` or `'none'`.
- The imperative third argument `onSheetDismissed` is optional and runs once on native cancel or dismiss, before the promise resolves. It has no React mount guard. `useOpenLink()` returns `{ openLink, isOpening }`; its two-argument `openLink` takes `closeSheet` in the options and calls it only if the hook is still mounted. Neither runs for system dispatch or fallback.
- Both entry points resolve to `opened` (with the actual `mode`: `'system'`, `'sheet'` or `'webview'`), `rejected` (with `reason`: `'invalid-url'`, `'blocked-scheme'`, `'metamask-link'` or `'in-flight'`) or `failed` (with a sanitized `error`). Sheet opens share an in-flight guard across both entry points.
- `onOpen({ mode, urlDomain })` runs at most once, before the first dispatch. `mode` describes that attempt; a fallback after a failed native dispatch does not emit a second callback. `urlDomain` is the normalized hostname (empty for hostless URLs). Track attempts or outcomes in the feature; pass a static `logContext`.
- Ownership is `@MetaMask/mobile-platform`. There is no lint rule, so existing direct `Linking.openURL` and `InAppBrowser` callers stay as they are until their feature team migrates them.

## React: open from a bottom sheet

Keep the caller sheet mounted and use `isOpening` to disable the trigger. `closeSheet` runs after native dismissal; an OS fallback leaves the caller sheet mounted.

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

    if (result.status === 'rejected' && result.reason === 'in-flight') {
      return;
    }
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

async function contactSupport() {
  const result = await openLink('mailto:support@example.com', {
    mode: 'system',
    logContext: 'contact-support',
  });
  return result.status === 'opened';
}
```

## Non-React presenter: observe native dismissal

Pass the optional callback as the third argument. The presenter owns its lifetime; use the hook when dismissal needs to update a mounted React caller.

```ts
import { openLink } from '#app/platform/links';

function openProviderHelp(onSheetDismissed: () => void) {
  return openLink(
    'https://provider.example.com/help',
    { mode: 'sheet', fallback: 'none', logContext: 'provider-help' },
    onSheetDismissed,
  );
}
```

## Tests

Mock `react-native-inappbrowser-reborn` and `Linking.openURL`, or mock `#app/platform/links` in a feature test. Assert the mode and URL passed, and the feature's handling of `opened`, `rejected` and `failed`. Do not assert the platform's internal validation in a feature test.
