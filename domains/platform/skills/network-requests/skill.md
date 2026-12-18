---
name: network-requests
description: >-
  Use when adding, changing or reviewing code that talks to the network: a
  call to an external HTTP API, a data service (BaseDataService) or the
  useQuery that reads it, fetch, polling, prefetch, a WebSocket or other
  stream, or any screen that waits on one. Also use when adding loading,
  error, retry, timeout, offline or slow-connection states; when a screen
  stays blank or spins without end on a bad connection, behind a VPN or with
  high latency; or when testing a feature offline or on a slow or failing
  network. Gives every request a time limit and a bounded retry count, a
  screen state for loading, failure, offline and slow, streams that run only
  while shown, and device runs that break the network on purpose.
maturity: experimental
---

# Network requests

## Purpose

Every call the app makes can be slow, can fail, or can never return. Users are on weak signals, captive portals, metered data and VPNs that drop traffic. Make each call bounded in time and in attempts, show the user what is happening in every state, keep the cost low on a constrained connection, and prove it by breaking the network on purpose.

## When To Use

- Adding or changing a call to an external API, a data service, or the query that reads it.
- Adding or changing polling, prefetch, a WebSocket or another stream.
- Building a screen, or a section of one, that waits on the network.
- Adding loading, error, retry, timeout, offline or slow-connection states.
- Reviewing a PR or a feature for any of the above, or checking it on a bad network.

## Why it matters

Use this section as input for your judgement. Do not recite it to the engineer.

- **No time limit means no end.** A request with no timeout turns a dead connection into a spinner that never stops. The user cannot tell a slow server from a broken app, and force-quits.
- **Data first, then the network.** A screen that renders nothing until data arrives is blank offline. Cached data with an offline note keeps the wallet usable.
- **Retries multiply.** A client retry around a service retry around a reconnect loop can send tens of requests for one screen open. They all land at once when the connection returns, and a circuit breaker that counts each one can stay open long after the connection is back.
- **Wi-Fi is not internet.** A captive portal, a dead VPN or a firewall leaves the transport reading Wi-Fi while every request fails. Only a failed request or measured latency shows it.
- **A stream nobody sees still costs.** A socket or poll that runs while no screen shows its data spends data, battery and CPU on every screen of the app.
- **Data costs money.** Polling and prefetch on a slow cellular link spend the user's data plan.

## Rules

1. **One path for API calls.** Calls to an external HTTP API go through a data service (`BaseDataService` from `@metamask/base-data-service`). The UI reads it with `useQuery` or `useInfiniteQuery` from `@metamask/react-data-query`, with the service's messenger action as the first item of `queryKey`. The service owns caching, retries, the circuit breaker and the `onDegraded` and `onAvailable` events, so features do not each rebuild them. A direct `fetch` or a custom client needs a comment that says why. Background: [data services](https://github.com/MetaMask/core/blob/main/docs/legacy/data-services-announcement.md).
2. **Every request has a time limit.** `BaseDataService` sets no timeout. Inside the service's `queryFn`, pass the `signal` it receives to the request and add a time limit, so a hung request fails and the policy counts it. Name the limit as a constant.
3. **Count every attempt.** The attempts a user waits through multiply across layers: the UI query's `retry`, the service policy's `maxRetries`, and any loop of your own. On a dead connection, the time to an error is every attempt's timeout plus its backoff. Aim for an error or cached data within about 10 s, retries included. Retry in one layer only, never on a timer with no backoff and no cap, and never on a 4xx response, which repeating will not fix.
4. **Know the circuit breaker.** The service policy opens its circuit after a run of failed attempts, and while it is open every call fails at once with no request sent, "Try again" included. For data a user waits on, set the policy so the circuit cannot outlast the outage: a short break, or a breaker that stays closed for user-triggered reads. The repository overlay names the defaults.
5. **Four states on every screen that waits.** For each screen, and each section of it that waits on the network:
   - **Loading:** a skeleton in the shape of the content. Never a blank area.
   - **Failed:** a message in plain words and a retry control. Keep cached data on screen when there is some, and say it may be out of date.
   - **Offline:** cached data with an offline note, or an offline state. When the connection returns, the screen refreshes on its own.
   - **Slow:** when the service reports degraded or measured latency is slow, say the connection is slow, and show cached data first.
6. **Core actions are never blocked.** Send, sign, confirmations and security warnings stay visible and usable in every network state. They show their own errors.
7. **Streams and polls run only while shown.** Subscribe when a screen that shows the data mounts or gains focus. Unsubscribe when it loses focus and when the app goes to the background. Subscribe to the narrowest set the screen shows, not the whole market. Reconnect with backoff, jitter and a cap, and mark data as stale while disconnected.
8. **Use the shared connection signals.** Read the transport tier and measured latency from `device-capability`. Do not build a second classifier. Unknown is not bad: an unknown tier or latency gets the normal experience, never the offline path. On a slow cellular link, poll less, skip prefetch and send smaller requests. Measured latency samples HTTP only, so a socket reads the tier itself.

## Workflow

This skill never pauses the task and never asks the engineer to confirm. Pick the mode from the phase you are in.

**Planning mode** (plan, spec, brief or design question): add one "Network" line to the plan, naming each call, the data service it goes through, its time limit, and the four states for each screen. Do not ask a separate question.

**Editing mode** (code change):

1. List every network call the change adds or touches, streams and polls included. If there are none, stop using this skill.
2. Apply rules 1 to 4 to each call, inside the files the task already touches.
3. For each screen that waits on a call, give each of the four states its code and make sure it can be reached.
4. Apply rule 7 to each stream and poll.
5. Add the tests below.
6. List anything outside the task's files, such as a shared client default, another screen, or a policy change for a service other features use, as a follow-up. Do not make it.
7. In the final summary, give one line per call: the data service, the time limit, the total attempts on a dead connection, and the states covered.

**Review mode** (a PR review or a release check): for every call, find the code for each rule and each state, and report each miss with its file and line. The most serious miss is a screen that stays blank or spins without end when the device is offline or a request fails.

## Tests

- **Each state has a test.** Follow `mobile-testing` to pick the layer. Cover loading, failed (with the retry), offline and slow, as well as success. Mock the query result and the connection signals; never call the real network.
- **A failing response end to end.** A mocked error response in an end-to-end test shows the failed state on a real build.
- **Break the network on a device before release.** Open the feature offline, with no internet behind a working Wi-Fi, and on a slow connection. [references/simulating-bad-networks.md](references/simulating-bad-networks.md) gives the commands and what to record.

## Forbidden patterns

- A request with no time limit.
- A blank screen, or a spinner with no end, when a request fails or the device is offline.
- A retry loop with no backoff or cap, or retries stacked in more than one layer.
- A circuit breaker that keeps failing a screen long after the connection is back.
- A stream or poll that runs while no screen shows its data, or in the background.
- A second connectivity classifier or latency cutoff instead of the shared signals.
- Treating an unknown connection as offline.
- Hiding or blocking a core wallet action because of the connection.

## Related skills

- `device-capability` for the connection tiers, measured latency and the UX matrix.
- `mobile-testing` to pick the test layer.
- `performance` to measure a claimed gain.
- `release-readiness` to check a whole feature before release.
