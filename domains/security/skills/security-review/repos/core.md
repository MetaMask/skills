---
repo: core
parent: security-review
---

# Security review — core

Read at `MetaMask/core` `29b68c3b0` (`origin/main`). Core has no telemetry of
its own: each client decides what is logged and sent, so the client overlays
say where data ends up. Core decides what the clients receive.

## State metadata

`StatePropertyMetadata` (`packages/base-controller/src/BaseController.ts`)
requires four fields for every state property:

- `includeInDebugSnapshot`: false for anything that could identify a user (and
  for large or unhelpful data). Debug snapshots are meant for Sentry.
- `includeInStateLogs`: false for secrets and for personal data that is not
  on-chain. The doc allows on-chain data such as addresses and transaction
  hashes, limited to what helps support.
- `persist`: whether the value is saved between sessions.
- `usedInUi`: whether the UI reads it.

`anonymous` was renamed to `includeInDebugSnapshot` in base-controller 9.0.0;
older docs that still use it are stale. Each controller's test file snapshots
its debug-snapshot state (`'includes expected state in debug snapshots'`):
update it with the metadata, and read the diff.

The clients do not read every field (see their overlays), but set all four
correctly: core's metadata is what each client's tooling is meant to follow.
Debug-snapshot metadata that marks identifying data is a Warn under the skill's
rule; when reviewing it, check whether either client's Sentry allowlist sends
that controller's state too, which makes it a Fail there.

## Basic functionality

Services and controllers that call external APIs, open sockets or poll take an
`isBasicFunctionality` hook and a `subscribeToBasicFunctionalityChange` hook
(see `BackendWebSocketService` and `AssetsController`). Stop the work when it
turns off mid-session as well as at start. A missing hook must fail closed:
`BackendWebSocketService` defaults it to `() => true`, so a client that forgets
it stays connected. Do not copy that default.

## Signing

- The approved path: `SignatureController` sends the request to
  `ApprovalController:addRequest` and signs only after approval;
  `TransactionController` requires approval unless `requireApproval: false`.
- `KeyringController` exposes signing (`signMessage`, `signPersonalMessage`,
  `signTypedMessage`, `signTransaction`, `signEip7702Authorization`,
  `signUserOperation`), secrets (`exportSeedPhrase`, `exportAccount`,
  `exportEncryptionKey`, `decryptMessage`) and raw keyring access
  (`withKeyring*`) through the messenger. Calling them skips approval.
- A controller that calls one of these documents, in its code and README, what
  it signs, who controls the content, and where the user approves it, so each
  client can review the delegation.

## Hosts

Services take an `env` option and map it to hosts (for example
`money-account-api-data-service` and `bridge-controller` constants). The map
must not fall back to a development or UAT host for an unknown value.

## Logging and errors

Package loggers (`createProjectLogger`, `createModuleLogger`) are silent unless
enabled, but a client may enable them. Never log secrets, and keep data out of
error messages: the client may send them to Sentry.
