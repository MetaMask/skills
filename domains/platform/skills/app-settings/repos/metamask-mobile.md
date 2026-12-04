---
repo: metamask-mobile
parent: app-settings
---

# App settings — MetaMask Mobile

`#app/platform/settings` exports `useOpenAppSettings(): () => Promise<boolean>` and `openAppSettings(): Promise<void>`. The hook returns a stable callback and does no native work on render. Its callback resolves to `true` on launch success and `false` on failure. The imperative function resolves on success and rejects with the native error on failure. Both handle synchronous native throws under those same contracts.

## React: migrate an existing Settings button

For a button like the one in `DeviceSecurityToggle`, keep the explicit press and replace the direct `Linking.openSettings` call. If the old handler caught a launch failure to show feedback, check the hook result for `false` instead.

```ts
import { useOpenAppSettings } from '#app/platform/settings';

function useSettingsAction(showSettingsFailure: () => void) {
  const openSettings = useOpenAppSettings();

  return async function onOpenSettings() {
    const didOpen = await openSettings();
    if (!didOpen) {
      showSettingsFailure();
    }
  };
}
```

## Adapter or service: preserve rejection handling

Replace the direct launch with `openAppSettings`. Keep the existing caller's rejection handling and any failure feedback.

```ts
import { openAppSettings } from '#app/platform/settings';

async function openSettingsForRecovery(showSettingsFailure: () => void) {
  try {
    await openAppSettings();
  } catch {
    showSettingsFailure();
  }
}
```
