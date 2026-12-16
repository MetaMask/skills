---
repo: metamask-mobile
parent: network-requests
---

# Network requests — MetaMask Mobile

## Where things live

| What                                      | Where                                                                                                                                                      |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shared UI query client                    | `app/core/ReactQueryService/ReactQueryService.ts` (`createUIQueryClient`)                                                                                  |
| Data services the UI may query            | `app/constants/data-services.ts` (`DATA_SERVICES`). Add a new service here.                                                                                |
| A service set up for user-triggered reads | `app/core/Engine/controllers/social-service-init.ts` (`SOCIAL_SERVICE_POLICY_OPTIONS`)                                                                     |
| Services with a policy per read           | `app/components/UI/PredictNext/services/PredictPortfolioService.ts`, `app/components/UI/Collectibles/services/data-services/CollectiblesApiDataService.ts` |
| Data services                             | `app/components/UI/Bridge/services/LimitOrdersDataService.ts`, `app/components/UI/Collectibles/services/data-services/CollectiblesApiDataService.ts`       |
| Query descriptors                         | `app/components/UI/Bridge/queries/limitOrders.ts`, `app/components/UI/PredictNext/queries/marketDataQueries.ts`                                            |
| Connection signals                        | `device-capability`, and `app/util/deviceCapability/README.md`                                                                                             |
| Mocked API responses for end-to-end tests | `tests/api-mocking/` (a mock with `responseCode: 500` shows the failed state)                                                                              |

## Reading a data service

- Import `useQuery` and `useInfiniteQuery` from `@metamask/react-data-query`. They default to `retry: false` and `staleTime: 0`, because the service owns retries and caching.
- `useQuery` from `@tanstack/react-query` with a data-service key takes the shared client's defaults instead (`retry: 2`, `staleTime` 5 minutes, `gcTime` 24 hours). The two UI retries come on top of the service's own. If a hook needs the TanStack import, set `retry: false` on it, as `app/components/UI/PredictNext/hooks/useBalance.ts` does.
- The UI query's `signal` does not cross the messenger. The time limit belongs inside the service's `queryFn`.

## Service policy defaults

`createServicePolicy` in `@metamask/base-data-service`, when `policyOptions` is not set:

- `maxRetries` 3 with exponential backoff, so one call is up to 4 attempts.
- Every error is retried, 4xx included: the default `retryFilterPolicy` is `handleAll`. Only the circuit breaker ignores 4xx (an error with `httpStatus` below 500). To skip 4xx retries, pass a `retryFilterPolicy`.
- The circuit opens after 12 failed attempts in a row (`maxConsecutiveFailures`), and every attempt counts, retries included. It stays open for 30 minutes (`circuitBreakDuration`). While it is open, every call to the service fails at once and sends no request.
- `onDegraded` fires when a call succeeds after more than 5 s (`degradedThreshold`) or when the retries give up.

One policy serves every query of a service. A screen that makes three queries to one service on a dead connection reaches 12 failed attempts on its first open. The service then fails every call until 30 minutes after that, even once the connection is back. For data a user waits on, pass `policyOptions` when the service is created: `SOCIAL_SERVICE_POLICY_OPTIONS` retries once and never opens the circuit, so "Try again" always sends a new request. A short `circuitBreakDuration` is another choice. A third is a policy per read, as `PredictPortfolioService` and `CollectiblesApiDataService` do: the service policy passes calls through, and each read has its own, so one failing endpoint cannot open the circuit for the others. A per-read policy still keeps the 30-minute break unless it sets one. Name the choice where the service is created.

## Timeouts

- `AbortSignal.timeout(ms)` works: `shim.js` adds it.
- `AbortSignal.any` does not exist. React Native's AbortController comes from the `abort-controller` package, which does not have it. To combine the `queryFn`'s `signal` with a time limit, abort one local controller from both:

  ```ts
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const onAbort = () => controller.abort();
  signal.addEventListener('abort', onAbort);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', onAbort);
  }
  ```

## Offline and no internet

- In airplane mode MetaMask covers every screen with its own "You're offline" screen within seconds, and returns to the screen underneath once the network is back. A feature's own offline state therefore shows only when requests fail behind a working connection: test that with the no-internet run in `references/simulating-bad-networks.md`.
- The shared client's `onlineManager` follows NetInfo `isConnected`. Offline, queries pause: `fetchStatus` is `'paused'`, `isPending` stays true and `isLoading` is false. A screen that checks only `isLoading` and `data` renders nothing, and one that checks only `isPending` shows its skeleton forever. Treat `fetchStatus === 'paused'`, or `useNetworkTier()` returning `'NONE'`, as the offline state.
- The online state is `setOnline(!!state.isConnected)` (`app/core/ReactQueryService/ReactQueryService.ts`), so NetInfo's unknown state (`isConnected: null`, for example just after launch) also pauses queries. A paused query while `useNetworkTier()` is `null` is not offline: keep the loading state, and show the offline state only when the tier is `'NONE'`. Unknown is not bad.
- A data service's own query client is never mounted, so a fetch it pauses offline may never resume. `CollectiblesApiDataService` sets `networkMode: 'always'` on it, so offline requests fail at once and its read policies retry them.
- Behind Wi-Fi with no internet, such as a captive portal or a dead VPN, NetInfo still reports connected, so queries run and fail. The time limit and the attempt count decide how long the user waits for the failed state.
- `focusManager` follows `AppState`, so queries refetch when the app returns to the foreground.

## Connection signals

Read `useNetworkTier()`, `useNetworkLatency()` and `useSettledNetworkLatency()` as `device-capability` says. Measured latency samples `global.fetch` only: XHR, axios and WebSocket traffic are not sampled, so a stream reads `useNetworkTier()` itself.

## Testing

Follow `mobile-testing`. A component view test that renders `useQuery` needs a `QueryClientProvider`; the component view reference shows how. Mock `useNetworkTier` and `useNetworkLatency` for the offline and slow states.
