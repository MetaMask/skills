---
repo: metamask-mobile
parent: device-permissions
---

# Device permissions — MetaMask Mobile

`#app/platform/permissions` (`app/platform/permissions`) exports:

- `checkMultiple(permissions)` — checks statuses without prompting; returns `Record<Permission, PermissionStatus>`. Android checks cannot report `blocked`: the native library derives it only from a request result (denied without rationale), so checks never see it. An empty array returns `{}` without calling the native library.
- `request(permission, rationale?)` — requests a single `DevicePermission` and returns `PermissionStatus`. With a `rationale` on a compound permission (Android 12+ `bluetooth`), native requirements are requested in order and stop at the first non-granted status.
- `requestDevicePermissions(permissions)` — requests a batch and returns `DevicePermissionsResult` (`{ allGranted, statuses }`). `allGranted` is `true` only when every requested key resolves to `RESULTS.GRANTED` (`[]` returns `{ allGranted: true, statuses: {} }`). Does not accept a `rationale`.
- `RESULTS` and types `DevicePermission` (`'camera' | 'microphone' | 'bluetooth'`), `DevicePermissionsResult`, `PermissionStatus`, and `Rationale`.

Call the async functions directly from React handlers/hooks or non-React adapters/services.

## Platform mapping and status reduction

Callers do not branch on `Platform.OS` or Android API level to pick native constants:

- **iOS:** `camera` → `IOS.CAMERA`, `microphone` → `IOS.MICROPHONE`, `bluetooth` → `IOS.BLUETOOTH` (`ios/Podfile` registers `Bluetooth`, `Camera`, and `Microphone` handlers).
- **Android:** `camera` → `ANDROID.CAMERA`, `microphone` → `ANDROID.RECORD_AUDIO`, `bluetooth` → `BLUETOOTH_SCAN` + `BLUETOOTH_CONNECT` on API 31+ and `ACCESS_FINE_LOCATION` below API 31.
- **Unsupported platforms:** resolve to `RESULTS.UNAVAILABLE` (`allGranted: false` for batch) without calling the native library.

Legacy example: `ensureLedgerPermissions` (`app/core/HardwareWallet/adapters/shared/ledger-permissions.ts`) branches on `getSystemVersion() >= 12`, which is the same split as `Platform.Version >= 31`. Migrating it drops the version branch. Its `Linking.openSettings()` calls on failure stay caller-owned.

A key is `granted` only when every underlying native requirement is `granted`; a missing native result counts as `unavailable`. Mixed non-granted statuses on a compound permission reduce in order: `unavailable`, `blocked`, `denied`, `limited`, `granted`. Native rejections propagate unchanged across all three functions.

## ESLint boundary

`.eslintrc.js` forbids importing `react-native-permissions` (or its subpaths) anywhere under `app/` via `@typescript-eslint/no-restricted-imports`, except `app/platform/permissions/**` and legacy unmigrated callers (`ImmersveKYCModal`, `ledger-permissions.ts`, `LedgerBluetoothDMKAdapter.test.ts`). When migrating one of those callers, remove its entry from `excludedFiles` in `.eslintrc.js`.

## React: check, then request a batch on user action

Read current access without prompting when needed, and request only when the user triggers the action. Handle native rejections separately from permission statuses.

```ts
import {
  checkMultiple,
  requestDevicePermissions,
  RESULTS,
  type PermissionStatus,
} from '#app/platform/permissions';

async function hasRecordingAccess(): Promise<boolean> {
  const statuses = await checkMultiple(['camera', 'microphone']);
  return (
    statuses.camera === RESULTS.GRANTED &&
    statuses.microphone === RESULTS.GRANTED
  );
}

async function requestRecordingAccess(
  onMissingAccess: (
    statuses: Record<'camera' | 'microphone', PermissionStatus>,
  ) => void,
  onRequestFailure: () => void,
): Promise<boolean> {
  try {
    const { allGranted, statuses } = await requestDevicePermissions([
      'camera',
      'microphone',
    ]);
    if (!allGranted) {
      onMissingAccess(statuses);
    }
    return allGranted;
  } catch {
    onRequestFailure();
    return false;
  }
}
```

## Single permission or adapter migration

For a single permission (with optional Android `rationale`) or when migrating a legacy adapter such as Ledger BLE, drop manual platform/API-level permission constants and call `request`. Keep caller-owned rejection handling and recovery.

```ts
import {
  request,
  RESULTS,
  type PermissionStatus,
  type Rationale,
} from '#app/platform/permissions';

async function requestCameraWithRationale(
  rationale?: Rationale,
): Promise<PermissionStatus> {
  return request('camera', rationale);
}

async function requestLedgerBluetoothAccess(): Promise<boolean> {
  const status = await request('bluetooth');
  return status === RESULTS.GRANTED;
}
```

## Tests

In feature tests, mock `#app/platform/permissions` (preserving `RESULTS`) and assert how the feature handles `granted`, `denied`, `blocked`, `unavailable`, and rejected promises. Do not re-test the capability's internal platform or Android API-level mappings in feature tests.
