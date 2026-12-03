---
name: data-egress-diligence
maturity: experimental
description: >-
  Triage a change to what user data leaves the device — the Sentry state masks in
  `app/scripts/constants/sentry-state.ts`, new MetaMetrics/Segment event properties, and
  error or breadcrumb strings that interpolate user values. Detection is mechanical (the
  mask diff), so the deliverable is not "is each field listed" but what each newly
  unmasked field actually holds at runtime: a bounded enum is not an account address, and
  the mask cannot tell them apart. Sorts findings into bounded / needs-narrowing /
  must-not-egress with the evidence for each, and hands the accept decision to the people
  who own it. Use when a PR touches sentry-state, adds a tracked event or property, or
  widens what an error message includes.
---

# Privacy egress diligence

`app/scripts/constants/sentry-state.ts` decides what leaves the user's machine. At
[`85cd60abdd`](https://github.com/MetaMask/metamask-extension/blob/85cd60abddfd60c2b26e5ddd6884862f5648e315/app/scripts/constants/sentry-state.ts)
it is ~11KB of per-controller masks with **115 fields set to `true`**, and it is edited
inside ordinary feature PRs — onboarding, swaps, rewards, the analytics controller — with
**no CODEOWNERS entry**, so no privacy reviewer is automatically tagged.

This skill reviews that egress surface the way `lavamoat-policy` reviews
capability grants: the diff is mechanical, the judgement is what each grant *means*.

## When to use

- A PR touches `app/scripts/constants/sentry-state.ts` (either mask).
- A PR adds or widens a MetaMetrics / Segment event property.
- A PR adds an error message, breadcrumb, or log line that interpolates runtime values.
- A new controller lands and its state gets a mask entry.

## Do not use when

- The change only *removes* fields or narrows a mask — that shrinks egress; note it and move on.
- The PR is a pure rename with no change to which values are copied.

## The mechanic, and the trap

`maskObject` (`shared/lib/object.utils.ts`) walks the mask:

| Mask value | Effect on the field |
|---|---|
| `true` | **the real value is copied and sent** |
| `false`, `[]`, absent | leaf replaced with its `typeof` string |
| nested object | recurse |
| `[AllProperties]` | applies to dynamic keys — **the field names are not known at review time** |

Unlisted is masked by default, so the risk direction is one-way: **a field promoted to
`true`.** That is the whole review surface, and `git diff` finds it exactly.

**The trap:** "the field is in the mask, so someone decided it was fine." The mask *is* the
decision — appearing in it is not evidence that anyone weighed it. Every `true` was typed by
someone, usually while shipping an unrelated feature. Presence proves authorship, not review.

## Procedure

`scripts/egress-delta.py <patch-file>` reads the whole diff for added sends and for removed
consent gates, sanitizers and redactions, so run it on the PR's patch and work from its output
rather than from recall. It does not read the Sentry mask, which steps 1 to 3 cover.

1. **Extract the newly-`true` set.**

   ```bash
   git diff origin/main...HEAD -- app/scripts/constants/sentry-state.ts | grep -E '^\+.*:\s*true'
   ```

   Also flag any new `[AllProperties]`, which admits keys nobody has seen.

2. **Resolve each field to its runtime type.** The mask names a path, not a type. Find the
   controller field and read what it actually holds — the declaration, and a real value if
   the state fixtures have one:

   ```bash
   grep -rn "<fieldName>" app/scripts/controllers/ shared/ --include=*.ts
   grep -rn "<fieldName>" test/e2e/default-fixture.js app/scripts/../test/**/mock-state.json 2>/dev/null
   ```

3. **Sort into three buckets.** This is the deliverable.

   | Bucket | What it looks like | Action |
   |---|---|---|
   | **Bounded** | bounded enum, boolean, count, duration, feature-flag name, error code | note the type that bounds it |
   | **Needs narrowing** | object whose *shape* is useful but whose *leaves* are not — a tx object, a quote, a network config | propose the nested mask that keeps the shape and drops the values |
   | **Must not egress** | account address, ENS name, balance, token amount, private RPC URL, free text a user typed, anything keyed by address | propose `false`, or a derived non-identifying substitute (a count, a boolean, a hash) |

4. **Check the sibling surfaces** the same PR may have widened:
   - **Event properties** — a new MetaMetrics/Segment property carrying an address or amount
     is the same defect on a different pipe. `analytics` covers whether the
     event is *correct*; this covers whether its payload is *sendable*.
   - **Error strings** — `throw new Error(\`... ${someValue}\`)` reaches Sentry as the message.
     Interpolating an address or a balance leaks it regardless of the mask.

5. **Report, do not rule.** Give each field its bucket, the evidence (declaration site, an
   observed value), and a proposed mask. **Do not render an accept/reject verdict** — whether
   a given field is acceptable to collect is a call for the privacy and legal owners, and a
   confident-sounding "this is fine" from a reviewer is exactly the artifact that lets an
   unreviewed field through.

## What this does not cover

This reviews **what** a field carries. It does not review whether the send is permitted at all —
consent state, basic functionality, compliance and region gates, and what happens to data
buffered before a user decided. A correctly masked field sent without consent is the worse
failure of the two, and nothing here can see it.

That axis is `consent-gate-diligence`. Run both on a change that adds collection; either alone
leaves half the question open.

## Common pitfalls

| Mistake | Correct approach |
|---|---|
| Treating mask membership as review | Presence proves someone typed it, not that anyone weighed it |
| Reading the mask path as a type | Resolve the field to its declaration; `selectedAddress` and `selectedTab` look alike in a mask |
| Ignoring `[AllProperties]` | Dynamic keys are unreviewable by construction — say so, and ask what generates them |
| Approving because a value is "usually" small | Report the worst case the type admits, not the common case |
| Rendering a verdict | Sort and evidence; the accept decision belongs to privacy/legal |
| Reviewing only `sentry-state.ts` | Event properties and interpolated error strings egress on other pipes |

## Related

- `lavamoat-policy` — same shape for capability grants; read it for the
  diff-is-mechanical-judgement-is-not pattern.
- `analytics` — whether an event is correctly built, registered and identified, with
  `platform/knowledge/metametrics-identity.md` for which events drop the user's analytics ID.
  This skill is about whether the payload is *sendable*.
- `consent-gate-diligence` — whether a send is permitted at all, for this user, right now.
  This skill assumes it is and asks what the send carries.
- `supply-chain-audit` — the third diligence lane, for dependency capability.
