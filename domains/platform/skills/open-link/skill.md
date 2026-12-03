---
name: open-link
description: >-
  Opens external links from MetaMask Mobile through the shared open-link
  platform API. Use when adding or editing a help, support, legal, provider
  or app-store link, a mailto or tel action, or any code that calls
  Linking.openURL, Linking.canOpenURL or InAppBrowser. Covers choosing the
  system or sheet mode, hook versus imperative use, bottom sheet lifetime,
  handling the result, and caller-owned analytics. Not for OAuth, inbound
  deeplinks, WalletConnect, payments or the dapp browser.
maturity: experimental
---

# Open link

## When To Use

Use this skill when a flow opens a link outside the app, or edits code that does, even if the task does not name the API. Follow the repository overlay for imports and the contract source of truth.

Keep these on their existing entry points: OAuth and auth sessions, inbound or MetaMask deeplinks, WalletConnect, payment flows, and the dapp browser. Do not recommend a blanket deeplink handler for a rejected link.

## Workflow

1. **Choose the mode explicitly.** The mode is required, and the feature decides it. `system` hands the link to the OS (browser, mail, phone, app store). `sheet` shows a native in-app browser sheet and is for `https:` pages the user should return from. Do not default to either.
2. **Choose the entry point.** Use the hook in React components, so repeat taps are gated and a calling bottom sheet can be closed. Use the imperative function in adapters and services. The hook's pending state is for the UI only.
3. **Pick the sheet fallback deliberately.** Use the in-app WebView fallback only for destinations the feature approves, with a known redirect chain: fixed links or verified partner URLs. The WebView does not apply the dapp browser's phishing checks. Use the OS fallback or none for anything the caller cannot justify loading inside the app, and never for arbitrary user input.
4. **Keep the calling sheet mounted.** The hook closes the caller's bottom sheet once, after the native sheet is dismissed. Do not close it yourself before opening, and do not expect a close on a fallback or a failure.
5. **Handle every result.** `opened` means the link was handed to a surface, not that a page loaded. `rejected` and `failed` need feature-owned recovery or copy; the API shows nothing and does not retry or reroute.
6. **Own analytics in the caller.** The API tracks nothing. Use the attempt callback for events and pass only a static feature identifier for logging, never URL data.

## Troubleshooting

- **iOS tap does nothing:** the link was rejected or a sheet is already open. Read the result; do not call the OS directly to work around it.
- **Partner universal link opens in the browser:** the OS decides. A mocked test cannot show device behavior; check on a device.
- **MetaMask link rejected:** MetaMask hosts and schemes are not external links. Route them through the feature's existing in-app handling.
- **Two browsers at once:** a second sheet open is rejected as already in progress. Wait for the first result.
