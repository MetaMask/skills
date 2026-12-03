---
repo: metamask-extension
parent: data-egress-diligence
---

# Privacy egress diligence — MetaMask Extension

`app/scripts/constants/sentry-state.ts` is the telemetry state mask. At
[`85cd60abdd`](https://github.com/MetaMask/metamask-extension/blob/85cd60abddfd60c2b26e5ddd6884862f5648e315/app/scripts/constants/sentry-state.ts)
it is ~11KB of per-controller masks with **115 fields set to `true`**, and it is edited
inside ordinary feature PRs — onboarding, swaps, rewards, the analytics controller — with
**no CODEOWNERS entry**, so no privacy reviewer is automatically tagged.

## How the mask is walked

`maskObject` (`shared/lib/object.utils.ts`) walks it:

| Mask value | Effect on the field |
|---|---|
| `true` | **the real value is copied and sent** |
| `false`, `[]`, absent | leaf replaced with its `typeof` string |
| nested object | recurse |
| `[AllProperties]` | applies to dynamic keys — **the field names are not known at review time** |

`[AllProperties]` is the dynamic-key marker step 1 asks about.

## Commands

Step 1, extract the newly-`true` set:

```bash
git diff origin/main...HEAD -- app/scripts/constants/sentry-state.ts | grep -E '^\+.*:\s*true'
```

Step 2, resolve a field to its runtime type and to an observed value:

```bash
grep -rn "<fieldName>" app/scripts/controllers/ shared/ --include=*.ts
grep -rn "<fieldName>" test/e2e/default-fixture.js app/scripts/../test/**/mock-state.json 2>/dev/null
```

## Mask entries worth reading first

`selectedAddress` and `selectedTab` look alike in a mask and are not alike at runtime. A
controller that stores anything keyed by address puts every key in the mask's reach, so read
the key type as well as the value type.
