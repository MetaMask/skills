---
name: security-review
description: >-
  Review a MetaMask client feature or change for security and privacy: anything
  signed without the user's approval, identifying data in state logs, debug
  snapshots, Sentry state, analytics, logs, URLs or third-party requests,
  external calls with Basic functionality off, secrets in plain storage,
  untrusted input (deeplinks, remote config, API responses, WebView messages),
  external URLs and WebViews, test hosts in production builds, and bundled
  credentials. Use when adding or reviewing a controller or its state metadata,
  a signing or account flow, a new third-party API, a deeplink, a WebView,
  analytics events, logging or storage; when asked whether a change is safe or
  private; and for the security part of a release check.
maturity: experimental
---

# Security review

A wallet holds money and identifies people. This skill reviews what a feature
does with the user's funds, keys and identity: what it signs, what it stores,
what it sends and to whom, what it logs, and what input it trusts. It reads
the code; it does not attack anything.

The repo overlay names each client's storage, logging, telemetry and signing
paths, and the settings a feature must respect.

## When to use

- Adding or changing a controller, its state or its state metadata
- A flow that signs a message or a transaction, or touches accounts or keys
- A new call to a third-party API, a new host, or a change to which host a
  build talks to
- A deeplink handler, a WebView, or code that opens an external URL
- New analytics events, logging, error context or persisted storage
- "Is this safe?", "does this leak anything?", or the security and privacy part
  of a release check

## Do not use when

- A dependency is added, upgraded or patched: `supply-chain-audit` (and
  `lavamoat-policy` for LavaMoat grants)
- Only the routing or wording of error reports is in question:
  `error-reporting` owns what goes into a report
- Designing a Segment event: `analytics`. This skill still checks that the event
  carries no identifying data
- Deeplink parity with the other client: `deeplink-handler`
- Kill-switch rollout and fallbacks: `feature-flags`. This skill still checks
  that switching the feature off stops its requests

## Ground rules

- **Read only.** Review code and configuration. Do not send crafted requests to
  production services, sign anything, or test against real user data.
- **Describe the risk and the fix, not an exploit.** A finding says what can
  leak or be signed, where, and what to change. It never gives attack steps,
  payloads, or a recipe that would work against users.
- **Keep secrets and real identifiers out of the review.** Quote code, not
  values: no real addresses, keys, tokens or URLs with user data.
- **Say what was checked and how.** Mark each finding as confirmed in code,
  confirmed at runtime, or inferred.
- **Escalate what needs the security team.** Changes to cryptography, key
  derivation, the keyring or vault, authentication, or a new permission model
  go to the security team, not only to this review.

## Workflow

### 1. Map what the change touches

Before judging anything, list:

- **What it signs or sends:** messages, typed data, transactions, approvals.
- **What it stores:** controller state, persisted state, plain storage, secure
  storage, caches.
- **What leaves the device:** each host it calls, and what each request
  carries; telemetry (state logs, debug snapshots, error reports, analytics);
  logs.
- **What input it trusts:** user input, dApp requests, deeplinks, remote
  config and flags, API responses, WebView messages.

Each item on the list gets a check below. An item you could not trace is
reported as not checked, never as a pass.

### 2. Signing and funds

- **The user sees and confirms everything that is signed or sent.** Signing
  goes through the client's approval flow. A direct call to a keyring signing
  method skips the approval screen; treat it as a Fail unless the user just
  approved that exact payload.
- **Nothing is signed automatically:** not at init, on a read, on a poll, or as
  a side effect of another action. A setup signature (an approval, a referral,
  an account-mode switch) is still a signature and needs its own confirmation.
- **Amounts, recipients and chain IDs come from verified state,** not from
  display strings, deeplink parameters or unvalidated remote data.
- **The signed payload has a fixed shape.** Its type, domain, chain and
  verifying contract are set by the feature, and caller or remote data cannot
  override them; an object spread placed after the fixed fields can.
- **Setup state is tracked per account and chain.** A one-time approval or
  "ready" flag held once for the whole app signs for the wrong account after a
  switch, or signs twice when two reads race.
- **Every account type is handled.** Hardware (Ledger, QR), Snap and non-EVM
  accounts cannot sign silently. The flow works for them or is hidden for them.

### 3. Identifying data

Classify the data first:

- **Secret:** Secret Recovery Phrase, private keys and other key material,
  passwords, auth tokens, session keys. Never leaves secure storage except to
  sign.
- **Identifying:** account addresses and anything that maps to one (balances,
  amounts tied to an account, transaction hashes, positions), names, emails,
  phone numbers, IP-revealing requests.
- **Non-sensitive:** public market data, theme settings, feature flags.

Then check every exit for identifying data:

| Exit | Check |
|---|---|
| State logs (downloaded by the user, shared with support) | No secrets and no off-chain personal data (names, emails, phone numbers, free text). On-chain data such as addresses, balances and transaction hashes may appear, limited to what helps support, as core's metadata guidance allows |
| Debug snapshots and error-reporting state | Nothing potentially identifying, addresses included. Check both the controller metadata and the client's Sentry state allowlist; the overlay says which one the client actually reads. A whole slice marked as included sends every key a later change adds to it |
| Error reports | Messages, tags, context and breadcrumbs carry no identifying data (`error-reporting`) |
| Analytics | Event properties carry no addresses, balances or amounts tied to an account (`analytics`) |
| Logs | No secret is logged at any level; identifying data stays out of logs that ship |
| Requests to third parties | No address or identifier in a URL or query string, and no more identifying data in a body than the service needs |
| Persisted plain storage | Secrets never; identifying data only where the feature needs it, and cleared when the wallet is reset |

Rate each exit by what reaches it today. Metadata that marks identifying
data for debug snapshots but that no client reads yet is a **Warn**: it becomes
a leak as soon as a client starts honouring it. It is a **Fail** when the
client's own Sentry state allowlist, or any other path, sends the same data.
The overlay says which metadata each client reads.

A client scrubber is not a fix. Scrubbers cover some fields, not all; the
overlay says which.

### 4. Secrets and storage

- Secrets live only in the client's secure storage, never in controller state,
  persisted state, plain key-value storage, caches or logs.
- Key material a feature derives or creates is scoped to the account and
  cleared when the wallet is reset or the account removed.
- No API token, private key or credential is bundled in the client unless it is
  meant to be public. Configuration comes from the build's environment, and
  every variable the code reads is documented in the repo's example env file.

### 5. Network and external services

- **Basic functionality off means no external calls.** With the setting off,
  the feature calls none of its external services; only the user's own network
  RPC may still be used. Check the controller's init and background work, not
  only the screens.
- **HTTPS only, hosts from configuration.** No host comes from user input or
  remote data.
- **Production builds talk to production hosts.** A host resolver that falls
  back to a test or staging host for an unknown or misnamed environment is a
  finding. Check each build variant the repo ships.
- **Switching the feature off stops its requests.** The kill switch closes its
  connections and polls, not only its screens (`feature-flags` for the rollout
  rules).

### 6. Untrusted input

Validate everything that does not come from the app's own code:

- **Type, range and format.** A string is a string, an amount is non-negative,
  hex is 0x-prefixed. Accept only values from a known set where one exists.
- **Remote API responses** pass a schema before use, and a missing or
  malformed field fails safely instead of reaching the UI or a signature.
- **Remote config and flags** that become URLs, handles or routes are
  allowlisted and scheme-checked.
- **Deeplink parameters** are validated one by one; a handler never navigates
  to, or loads, a URL it was given (`deeplink-handler` for parity).
- **WebView and dApp messages** check the sender's origin, the permission and
  the message schema before acting.
- **No dynamic code from data:** no `eval`, `new Function`, or `javascript:`
  URLs built from untrusted input.

### 7. External URLs and WebViews

- A URL the feature opens has an expected scheme (`https`), and a host from an
  allowlist when it comes from remote data.
- Decide where it opens: the system browser, an in-app browser that can reach
  wallet features, or a WebView. Untrusted content does not open where it can
  request signatures.
- A WebView limits navigation (an origin allowlist and a navigation guard),
  file access and new windows, and inline HTML carries a Content Security
  Policy.

### 8. Permissions

- dApps, Snaps and integrations get the least privilege they need, and nothing
  by default.
- The user consents to every permission, and can see and revoke it.

## Rating

Rate each item Pass, Warn or Fail, with file and line evidence.

These are a **Fail**:

- Anything signed or sent without the user seeing and confirming it
- A secret logged, stored outside secure storage, or sent anywhere
- A secret or off-chain personal data in state logs, or any identifying data
  (addresses included) that reaches error-reporting state, analytics, logs
  that ship, or a third-party URL
- An external request with Basic functionality off
- A URL or route taken from untrusted input and loaded or navigated to without
  an allowlist
- A production build that can reach a test or staging host
- A bundled credential that is not meant to be public

Other gaps are a **Warn**: missing validation with a safe failure, debug
snapshot metadata that is wrong but not read by any client yet, an
undocumented env variable, a WebView without a navigation guard that loads only
local content, plain-storage data that is not identifying but is never cleared.

A Fail blocks release unless the feature owner and the code owners of the
affected paths accept it in writing.

## Review checklist

1. Every signature and transaction goes through the approval flow; nothing is
   signed at init, on a read or in the background.
2. Amounts, recipients and chain IDs come from verified state; the signed
   payload's shape is fixed; setup state is per account; hardware, Snap and
   non-EVM accounts are handled.
3. State logs hold no secrets or off-chain personal data; debug snapshots and
   the error-reporting state allowlist hold nothing identifying.
4. No identifying data in error reports, analytics, logs or third-party URLs.
5. Secrets only in secure storage; derived keys scoped and cleared on reset; no
   bundled credentials; env variables documented.
6. Basic functionality off stops every external call, init and background
   included.
7. HTTPS, hosts from configuration, production hosts in production builds.
8. Remote responses, remote config, deeplink parameters and WebView messages
   are validated; no dynamic code from data.
9. External URLs are scheme-checked and allowlisted, and open where untrusted
   content cannot request signatures; WebViews limit navigation.
10. Permissions are least-privilege and consented.

## Related

- `supply-chain-audit` and `lavamoat-policy`: dependencies and LavaMoat grants
- `error-reporting`: what may go into an error report
- `analytics`: designing events and Segment governance
- `deeplink-handler`: deeplink handlers and parity
- `feature-flags`: rollout and the kill switch
- `release-readiness`: runs this review as its security and privacy part
- MetaMask's public
  [secure coding guidelines](https://github.com/MetaMask/contributor-docs/blob/main/docs/secure-coding-guidelines.md)
