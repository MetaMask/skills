---
repo: metamask-mobile
parent: device-permissions
---

# Device permissions — MetaMask Mobile

`#app/platform/permissions` exports `request`, `requestMultiple`, `PERMISSIONS`, `RESULTS`, the `Permission` and `PermissionStatus` types, and `useDevicePermissions()`. The hook returns stable `{ request, requestMultiple }` actions backed by those same functions. Requests preserve native signatures, per-permission batch results, and rejections. This entry point does not expose a status check.

## React: request from a user action

Bind the returned handler to the Android camera action outside Vision Camera. The feature handles the native status and request failure separately.

```ts
import { Platform } from 'react-native';
import {
  PERMISSIONS,
  type PermissionStatus,
  useDevicePermissions,
} from '#app/platform/permissions';

function useRequestCamera(
  handleStatus: (status: PermissionStatus) => void,
  showRequestFailure: () => void,
) {
  const { request } = useDevicePermissions();

  return async function requestCamera() {
    if (Platform.OS !== 'android') {
      return;
    }

    let status: PermissionStatus;
    try {
      status = await request(PERMISSIONS.ANDROID.CAMERA);
    } catch {
      showRequestFailure();
      return;
    }

    handleStatus(status);
  };
}
```

## Adapter: migrate direct native requests

Move existing request imports to `#app/platform/permissions`. For example, in a Ledger BLE adapter, keep the Android and version guards and the check that both Bluetooth permissions were granted. The surrounding flow still handles rejections and recovery.

```ts
import { PERMISSIONS, requestMultiple } from '#app/platform/permissions';

// Call from the existing Android 12+ branch.
function requestLedgerBluetoothAccess() {
  return requestMultiple([
    PERMISSIONS.ANDROID.BLUETOOTH_CONNECT,
    PERMISSIONS.ANDROID.BLUETOOTH_SCAN,
  ]);
}
```
