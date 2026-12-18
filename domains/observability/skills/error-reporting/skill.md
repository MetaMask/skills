---
name: error-reporting
description: >-
  Decide whether a caught error goes to Sentry, to Segment, or nowhere, and
  write the report so it groups, can be searched and carries no user data. Use
  when adding, changing or reviewing a try/catch or .catch, Logger.error,
  captureException, messenger.captureException, trackErrorAsAnalytics, an
  error boundary or an error screen; when a catch only logs, returns a default
  or swallows; when a retry, poll, reconnect or subscription reports on every
  attempt; when a Sentry issue is noisy, split into many issues or missing
  context; or when asked whether a failure would be noticed at all. Covers
  expected vs unexpected errors, reporting once at the boundary, normalizing
  thrown values, wrapping with a cause, stable messages, tags vs context, and
  keeping addresses, keys and URLs out of reports.
maturity: experimental
---

# Error Reporting

An error report is often the only sign that something failed on a user's
device. Too few, and a bug ships unseen. Too many, and the real ones drown:
error events are billed and capped, so a call site that reports on every poll
uses up budget that other teams' errors need, and an issue with a million
events stops being read. This skill decides where each failure goes and how to
write the report so whoever reads it can act.

The repo overlay names the entry points, what the client filters or scrubs
before sending, and when nothing is sent at all.

The steps and the checklist are for doing the work, not the outline of the
reply. Answer at the depth the person asked for: a request for a short answer
gets the routing decision, the code, and the one or two risks that would change
the plan.

## When to use

- Writing a `catch`, a `.catch`, or an error boundary
- Adding or reviewing `Logger.error`, `captureException`,
  `messenger.captureException`, `captureMessage` or `trackErrorAsAnalytics`
- Reviewing a change for silent failures, or answering "would we know if this
  broke?"
- A Sentry issue is noisy, splits into many issues, or lacks what you need to
  act on it

## Do not use when

- Designing a Segment event, or moving an expected error from Sentry to Segment
  step by step: `analytics` ("Error Reporting: Sentry vs Segment" has the move
  procedure and its tests)
- Performance spans and their quota: `sentry-spans`, `sentry-quota`
- Reading issue counts or a specific issue in Sentry: `sentry-mcp-queries`
- Wording the error message the user sees: `content-guidelines`

## Workflow

### 1. Route the failure

Ask two questions about a single occurrence:

1. Would an engineer change code after reading it? Then it goes to **Sentry**.
2. If not, would a change in how often it happens tell someone something (a
   provider is down, a flow got worse after a release)? Then it goes to
   **Segment**.

If neither, report **nothing**. A breadcrumb at most, so it shows up in the
trail of a later report.

| Failure | Goes to | Why |
|---|---|---|
| A bug: an invariant broke, a value the types say cannot be missing is missing, a state the code does not handle | Sentry | Someone has to fix code |
| An error you cannot classify yet | Sentry | Unknown is not expected. Move it once you know what it is |
| A dependency failed and the app handled it: provider 5xx, timeout, rate limit, RPC error, offline | Segment if someone watches the rate, otherwise nothing | It measures a service, not our code. One outage would send an event from every open app |
| A user-facing outcome the product tracks: a trade failed, no quote was available | The feature's own Segment event | The product owns that rate |
| The user's own action or input: rejected a request, cancelled, wrong password, input that validation caught | Nothing. Segment only when a spike would mean a bug (a wrong-password spike can mean broken decryption) | It is not a failure |
| A failure that a retry recovered from | Nothing. A breadcrumb per failed attempt | The user never saw it |
| An error already reported lower down, or rethrown to a caller that reports | Nothing here | One report per failure |
| Handling the failure failed: the fallback threw, the error state crashed | Sentry | That is a bug, whatever the first error was |

The line between expected and unexpected moves with evidence. An "expected"
error whose rate jumps after a release is a bug again, and the Segment rate is
how you see it.

**Classify by a stable marker.** Route on an HTTP status, an error code or an
error class, not on message text, wherever the error carries one. Network
stacks often give only a message, and each platform words it differently, so
use the repo's shared matcher (see the overlay) and check that it covers every
platform. A matcher written from one platform's message sends the other
platform's offline errors to Sentry as bugs. Keep the match narrow: a broad
`instanceof TypeError` also catches real bugs.

**Better than classifying an offline error: do not make the request.** When the
repo exposes a connectivity signal, skip or pause the work while the device is
offline (`device-capability` on Mobile). Then the error never happens.

### 2. Report once, where the failure is decided

Report at the boundary: the place that knows the operation has failed for good.
That is usually the last retry, the top of an operation (a controller method, a
saga, an event handler, a screen action), or the code that turns the error into
what the user sees. Code below the boundary throws or rethrows and leaves the
report to it.

Every layer that reports turns one failure into several events, in different
issues, and none of them tells the whole story.

- **Retries, polls, reconnects and subscriptions.** Add a breadcrumb for each
  failed attempt and report when you give up. For a poll that keeps failing,
  report the first failure of each kind when it appears, then stay quiet about
  that kind until a success resets the streak. For an expected failure, a kind
  can be a status family such as 5xx. For one that goes to Sentry, use the
  exact status or error class, since a 400 and a 404 are different bugs. A report on every tick turns one outage into thousands of
  events per user. One latch for every kind is the opposite mistake: a streak
  of expected failures then hides a real bug that starts during it.
- **Keep the `try` around the call that can fail.** Code that uses the result
  (updating state, parsing, mapping) goes in its own `try`, which reports a
  throw as the bug it is, or after the `try` where a caller or boundary still
  catches it. Otherwise a bug in your own handling is classified, latched or
  swallowed as if the dependency had failed. In a poll or an event loop, check
  that a throw from that code cannot stop the loop for good.
- **Report and rethrow** loses a report when the caller also reports. The
  Sentry SDK marks an `Error` object when it is captured and silently drops a
  second capture of the same object, so the caller's report, often the one
  with the better context, never arrives. If either side wraps or re-creates
  the error instead, the failure counts twice. Either report here and handle
  the failure, or rethrow (wrapped with a cause, if you have context to add)
  and let the caller report.
- **Uncaught errors are already reported.** Uncaught throws and unhandled
  rejections reach Sentry through the SDK's global handlers, and render errors
  through the nearest error boundary (the overlay lists which exist). A `catch`
  added only to log adds nothing, and one that logs to the console removes the
  report (step 3).
- **Error boundaries** report once per crash of their subtree. Put one around a
  section that can fail on its own, so the rest of the screen survives, and
  give the user a fallback they can see.

### 3. Do not swallow

A `catch` does one of three things: rethrow, report, or handle the failure in a
way the user can see (an error state, a retry, a fallback that says it is a
fallback). A catch that only logs to the console, returns a default, or is
empty deletes the only signal. Nothing crashes, no test fails, no issue opens.

- When doing nothing is right (the expected cases in step 1), say so in a
  comment, so a reviewer knows it was chosen.
- `promise.catch(() => {})` on fire-and-forget work is a swallow. Report or
  handle instead.
- Returning `[]`, `null`, `0` or a cached value from a catch looks like success
  to everything downstream. If the failure was unexpected, report before
  returning. If the UI shows the default, make it distinguishable from real
  data: an empty list is not "could not load".
- A reported-but-swallowed path is still quiet: nothing goes red when it starts
  failing more often. For a path that degrades a feature, pair the report with a
  state the user can see, or a test of the degraded path.

### 4. Write a report someone can act on

#### Report an `Error`, not a string or an object

Normalize the caught value with the repo's helper (see the overlay) before
reporting it. A thrown string or plain object has no stack trace, so Sentry
cannot group it by where it came from, and the issue page shows
`[object Object]` or a JSON blob.

#### Keep the message stable and put the variables elsewhere

With a usable stack trace, Sentry groups events by their stack frames. Without
one (a non-`Error` throw, an error from bundled third-party code, a native
error, a `captureMessage`), it falls back to the exception type and message. A
message with an address, amount, ID or status code in it then creates one issue
per value. Alerts, search and the issue list all read the message too.

```ts
// One issue per address, and the address is sent to Sentry
throw new Error(`Failed to fetch balance for ${address} on ${chainId}`);

// One issue. Report it with tags: { operation: 'fetchBalance', chainId },
// and leave the address out of the report entirely
throw new Error('Failed to fetch balance', { cause: error });
```

#### Wrap to add meaning, and keep the original as the cause

`new Error('Stable message', { cause: error })` keeps the original error and
its stack, and Sentry's linked-errors integration, which is on by default,
sends the chain. Do not copy `error.message` into the new message: it brings
the original's variable text, and anything it echoed from its input, into the
grouping key.

The cause is sent in full, message included. Before attaching one, ask what its
message can contain (step 5). When it can carry user data, leave the cause off,
and put the safe parts (status, error code, error name) in tags or context. The
wrapper's own stack still points at your boundary, which is usually enough.

#### Tags for what you filter on, context for what you read

Tags are indexed and searchable. Keys and values can be up to 200 characters,
and values cannot contain a newline. Context and extras are shown on the event
but cannot be searched.

- **Tags:** low-cardinality dimensions you will filter, group or alert on, such
  as `feature`, `provider`, `operation`, the network or chain, and an error
  code.
- **Context:** what you read once you are on the event, such as IDs, counts,
  status codes, which step failed, and timings.

A unique value as a tag gives a filter that matches one event. A dimension kept
in context cannot be filtered at all.

#### Name the operation

Say what was being attempted (`operation: 'placeOrder'`) in a tag or in
context. A stack frame inside a shared helper, or in minified code, often does
not.

### 5. Keep user data out

Reports go to a third party and are stored. Nothing that identifies a user or
their funds belongs in the message, tags, context, extras, breadcrumbs or the
`cause` chain:

- Secret Recovery Phrase, private keys, passwords, or any key material, in any
  encoding, whole or in part
- Account addresses and anything that maps to one: transaction hashes, signed
  messages, balances or amounts tied to an account
- Full URLs (query strings carry tokens and addresses), request and response
  bodies, headers, auth tokens and API keys
- Email, phone number, name, IP address

Three traps:

- **Library messages echo their input.** Wrapping a parse or validation error
  from code that handled a key or a phrase (`Invalid hex data: 0x…`) puts the
  secret in the cause's message. On those paths, report a stable message and a
  sanitized code, and leave the raw error out. MetaMask's
  [secure coding guidelines](https://github.com/MetaMask/contributor-docs/blob/main/docs/secure-coding-guidelines.md)
  ("Error Handling") use this example.
- **Request errors carry the request.** HTTP and RPC errors often include the
  URL, query string, request body or the server's reply, and those hold
  addresses, amounts and tokens. Treat such an error's message, and any
  properties on it, as user data: do not attach it as a cause or copy it into
  context unless you know what it contains.
- **Client scrubbers are partial.** Each client rewrites some fields before
  sending, and none covers every field (the overlay says what yours does).
  Write the report as if nothing scrubs it.

### 6. Check that it works

- Unit-test the boundary: the failure reports once, with the tags you expect;
  an expected failure does not report and still shows its UI; a different error
  still reports. Mock the reporting entry point the way the overlay shows.
- Nothing is sent without the user's metrics consent, and development builds
  may only log to the console. So Sentry cannot be the only place a user-facing
  failure is handled, and a new report is verified in a build that sends (the
  overlay says how).

## Review checklist

For each `catch`, `.catch`, error boundary and reporting call in the change:

1. **Routed:** a bug goes to Sentry; a handled dependency or environment
   failure goes to Segment or nowhere; a user action goes nowhere.
2. **Reported once:** at the boundary, not in every layer, and not on every
   retry, poll or reconnect.
3. **Not swallowed:** it rethrows, reports, or shows the failure. A deliberate
   no-op has a comment.
4. **An `Error`:** normalized with the repo's helper. A wrapper keeps the
   original as `cause`.
5. **Stable message:** no IDs, amounts, addresses, URLs or status codes in it.
6. **Tags and context:** filter dimensions (`feature`, `provider`,
   `operation`) are tags; per-event detail is context.
7. **No user data** in any field or in the cause chain: no secrets, addresses,
   hashes, balances, URLs, bodies or tokens. A cause whose message can carry
   the request or the user's input is left off.
8. **Tested:** it reports once with the expected tags; the expected case stays
   quiet and still updates the UI.

## Common pitfalls

| Mistake | Instead |
|---|---|
| `catch (e) { console.log(e) }` | Report, rethrow, or show the failure |
| Reporting in the service, the hook and the component | Report once, at the boundary. A second capture of the same `Error` is dropped, with its context |
| One "already reported" flag for every kind of failure in a poll | One latch per kind, so a new kind of failure is still reported |
| Reporting each retry attempt | A breadcrumb per attempt, one report on giving up |
| `` new Error(`Order ${orderId} failed`) `` | A stable message, with `orderId` in context |
| `throw 'failed'`, or reporting a response object | Throw and report an `Error`; normalize unknown values |
| Copying `error.message` into a wrapper's message | Pass the original as `cause` |
| Reporting a user's rejected signature to Sentry | Report nothing |
| Reporting every provider timeout to Sentry | A Segment rate, or nothing; Sentry only when the handling breaks |
| Adding a client-side filter to hide a noisy error | Stop reporting it at the call site. A client filter hides it from everyone, and can hide crashes from release health |
| An address in a tag, "because the message is scrubbed" | Nothing identifying in any field |
| Attaching an HTTP error as `cause` when its message holds the request URL | Leave the cause off; put the status in a tag |
| Treating every `TypeError` as offline, or matching one platform's offline message | Match the repo's shared network-error patterns; a real bug can be a `TypeError` too |

## Related

- `analytics`: the Segment side of an expected error, with the step-by-step
  move from Sentry
- `sentry-spans` and `sentry-quota`: performance spans and their budget
- `sentry-mcp-queries`: reading issues and counts in Sentry
- `spotlight`: a local Sentry viewer for Mobile development builds (the Mobile
  overlay says which reports reach it)
- `content-guidelines`: wording the error the user sees
- `device-capability`: the connectivity signal that lets Mobile skip a request
  while offline
- `tsc-blindspots`: "Silent failure modes deserve their own pass" when
  reviewing a diff
- `observability` domain `knowledge/error-reporting-paths.md`: what already
  reaches Sentry when the extension throws, and why a catch that only logs
  removes the report
