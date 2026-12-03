---
name: data-egress-diligence
maturity: experimental
description: >-
  Triage a change to what user data leaves the device — the telemetry state mask, new
  MetaMetrics/Segment event properties, and error or breadcrumb strings that interpolate
  user values. Detection is mechanical (the mask diff), so the deliverable is not "is each
  field listed" but what each newly unmasked field actually holds at runtime: a bounded enum is not an account address, and
  the mask cannot tell them apart. Sorts findings into bounded / needs-narrowing /
  must-not-egress with the evidence for each, and hands the accept decision to the people
  who own it. Use when a PR touches the mask, adds a tracked event or property, or widens
  what an error message includes.
---

# Privacy egress diligence

A client's telemetry state mask decides what leaves the user's machine, and it is edited
inside ordinary feature PRs rather than in a review anyone owns. The repo overlay names the
mask file, how it is walked, and the commands for steps 1 and 2 below.

This skill reviews that egress surface the way `lavamoat-policy` reviews
capability grants: the diff is mechanical, the judgement is what each grant *means*.

## When to use

- A PR touches the telemetry state mask.
- A PR adds or widens a MetaMetrics / Segment event property.
- A PR adds an error message, breadcrumb, or log line that interpolates runtime values.
- A new controller lands and its state gets a mask entry.

## Do not use when

- The change only *removes* fields or narrows a mask — that shrinks egress; note it and move on.
- The PR is a pure rename with no change to which values are copied.

## The trap

The overlay says how the mask is walked. What every walk shares: a field set to `true` is
copied and sent as-is, anything else is replaced with its type, and unlisted is masked by
default. So the risk direction is one-way — **a field promoted to `true`** — and that is the
whole review surface, which `git diff` finds exactly.

**The trap:** "the field is in the mask, so someone decided it was fine." The mask *is* the
decision — appearing in it is not evidence that anyone weighed it. Every `true` was typed by
someone, usually while shipping an unrelated feature. Presence proves authorship, not review.

## Procedure

`scripts/egress-delta.py <patch-file>` reads the whole diff for added sends and for removed
consent gates, sanitizers and redactions, so run it on the PR's patch and work from its output
rather than from recall. It does not read the telemetry mask, which steps 1 to 3 cover.

1. **Extract the newly-`true` set** from the mask diff, with the command the overlay gives.
   Also flag any new dynamic-key marker, which admits keys nobody has seen.

2. **Resolve each field to its runtime type.** The mask names a path, not a type. Find the
   controller field and read what it actually holds — the declaration, and a real value if the
   state fixtures have one. The overlay names where both live.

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
| Reading the mask path as a type | Resolve the field to its declaration; a selected address and a selected tab look alike in a mask |
| Ignoring the dynamic-key marker | Dynamic keys are unreviewable by construction — say so, and ask what generates them |
| Approving because a value is "usually" small | Report the worst case the type admits, not the common case |
| Rendering a verdict | Sort and evidence; the accept decision belongs to privacy/legal |
| Reviewing only the mask | Event properties and interpolated error strings egress on other pipes |

## Related

- `lavamoat-policy` — same shape for capability grants; read it for the
  diff-is-mechanical-judgement-is-not pattern.
- `analytics` — whether an event is correctly built, registered and identified, with
  `platform/knowledge/metametrics-identity.md` for which events drop the user's analytics ID.
  This skill is about whether the payload is *sendable*.
- `consent-gate-diligence` — whether a send is permitted at all, for this user, right now.
  This skill assumes it is and asks what the send carries.
- `supply-chain-audit` — the third diligence lane, for dependency capability.
