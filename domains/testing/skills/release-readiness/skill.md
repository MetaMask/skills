---
name: release-readiness
description: >-
  Check whether one whole feature is ready to release, in two parts. Part 1 is
  a code audit: performance, network, security and privacy, and code quality
  problems, plus the measurements the feature must carry. Part 2 is
  measurement: the data that already exists, then a required session on a
  release build on a real device, which the agent drives and compares with the
  feature's flag off. Reports pass, warn, fail, or not checked per item, with
  evidence and a verdict. Use it whenever someone asks whether a feature is
  ready to release, ship, launch, or roll out, whether its flag can be turned
  on in production, or asks for a pre-release, go-live, or release readiness
  check of a feature or feature folder, even if they do not say "release
  readiness". Not for reviewing a single pull request or branch diff: use
  mms-review-pr for that. Not for fixing what it finds.
maturity: experimental
---

# Release readiness

Checks one feature as a whole before it reaches users, and writes a report the
feature owner can sign off. The repository checklist says what to check and
which targets apply. The repository overlay says where to look, which commands
and tools to use, and how to run the device session.

## Ground rules

- Do not edit, commit, or push code. Do not change a remote feature flag or
  any shared configuration. Running lint, type checks, tests, and the
  repository's own profiling or build tools is allowed: they only write caches
  and output files.
- On the test device the person provides, you may launch and stop the app,
  tap, swipe, send key events, record the screen, read device counters, pull
  files the app wrote, and switch local overrides or device settings the
  overlay names. Restore every device setting you changed before you finish.
- Never type a password, Secret Recovery Phrase, private key, or other secret
  on the device. Ask the person to do it.
- Never submit a transaction, a signature, a purchase, or any other action
  that moves funds, even on a test wallet. A flow stops at the confirmation
  screen.
- Report only what you measured. A number without its runs, device, and build
  is not evidence.
- Stop after the report. Do not fix findings in the same task, and do not
  offer to in the report message. The engineer decides what happens next.

## When to use

- "Is `<feature>` ready to release?", "can we ship `<feature>`?", "can we turn on `<flag>` in production?", "pre-release check for `<path>`", "go-live check before we roll out `<feature>`"
- Before a feature's remote flag is turned on, or before the release that ships it unflagged

Out of scope:

- One pull request or branch diff. Use `mms-review-pr`.
- Fixing what the report finds. That is a separate task the engineer starts.

## Workflow

### 1. Resolve and freeze the target

Take a feature path or feature name, and optionally a planning spec path or a
ticket key. For a name, find the feature's folders. When two or more
candidates fit, ask once which one. Record the commit SHA and the paths. Every
later step uses this frozen scope.

### 2. Read the checklist and the targets

Read the repository checklist the overlay names, at the frozen commit. It is
the source of truth for the items, the targets, and what is always a Fail.
When it and this skill disagree, the checklist wins. When it is missing, say
so in the report and use the parts below.

When the engineer gave a planning spec or a ticket, read it. The targets it
sets (spans, budgets per screen and action, critical screens, the data the
feature scales on) replace the checklist's defaults. Cite where each target
came from.

### 3. Read the skills

Read and follow `mms-catalogue` for the feature under review, always
including the skills the repo overlay lists under **Always include**: for
example, "Read and follow `mms-catalogue` for this feature; always include
`mms-ui-development`, `mms-network-requests`, …". The catalogue reads every
installed skill whose area the feature touches plus the named ones, names a
fitting explicit-only skill as available on explicit request without reading
it, and names the skills that are missing.

An **explicit-only** skill is one whose frontmatter sets
`disable-model-invocation: true`. A skill whose description only says to use
it when asked is not explicit-only: read it if the feature touches its area,
and otherwise leave it out.

- **Find the catalogue by its file.** It is explicit-only, so the runner's
  skill list usually hides it. Read its installed file directly:
  `.claude/skills/mms-catalogue/SKILL.md`,
  `.agents/skills/mms-catalogue/SKILL.md` or
  `.cursor/rules/mms-catalogue/mms-catalogue.mdc`.
- **Reading a skill does not start its workflow.** This check changes nothing
  (see Ground rules), so a review or fix workflow the catalogue names stays a
  suggestion in the report.
- **Conditional rows.** Name a row of the overlay's list that carries a
  condition (when installed, when the feature has a deeplink, when it adds a
  package) only when the condition holds. When it does not, list the skill once
  under "Not needed" with the reason.
- **A named section is missing.** When an installed skill lacks a section the
  overlay names, for example because the installed copy is older, say so in
  the report and check those items against the checklist text instead. Do not
  count the section as applied.
- **No catalogue installed:** assess every installed `mms-*` skill by its
  description. Read the body of each skill whose area the feature touches (a
  partial fit is read) and of each skill on the overlay's list, with the
  references and repo files listed beside it. Name a fitting explicit-only skill
  as available on explicit request without reading it, and name
  `mms-catalogue` as missing in the report.

The catalogue reads skill bodies. Also read the references and repo files the
overlay lists with them. For each skill that is missing, give the install
command from the overlay, and do not pretend it was applied. Read each skill
before the part that uses it, and record which part used it.

Read each loaded skill in full, including its review checklist, not in pieces.
A skill used only as background for one checklist line is not applied. When
a skill has a review checklist or a review mode, apply it to the whole
feature in Part 1, item by item, and report each item with its result.

### 4. Map the surface

Use the overlay's map: folders, selectors, controllers and their wiring,
routes, deeplinks, remote flags, analytics events, user-facing strings,
persisted state, network requests, and tests by layer. Report the map first.
A part that ran on half the feature is half done, not passed.

### 5. Agree the flows

Work out which flows the device session measures. Take them from these
sources, in this order, and cite the source of each flow:

1. **The planning spec or ticket**, when given: the screens, the main action,
   the critical screens, and the shared screens it names.
2. **The feature's own measurements:** each span names a screen or an action
   and where it starts. Each performance-test timer is a flow, and its page
   objects show the path to reach it.
3. **The code**, using the overlay's flow sources: the screens the feature
   registers, the entry points and deeplinks that open them, the places
   outside the feature that render its code, and its main action.

Write a flow list with four kinds of flow:

- **Open:** each of the feature's screens.
- **Action:** the feature's main action. When the sources disagree or say
  nothing, name the one you chose and why.
- **Shared:** each screen outside the feature that renders its code, such as a
  section on the home screen. These are measured with the flag off and on.
- **Interaction:** a scroll of the feature's longest list, an account switch,
  and a network switch, on the feature's screens.

For each flow, give how to reach it from the app's home screen, whether it is
critical, and its source. When the feature has no screen of its own, its
flows are the shared screens, and the startup, hidden-screen, and background
checks still run.

### 6. Send the device set-up and the flow list

Before the rest of Part 1, send the person the device session set-up from the
checklist and the overlay (which build, where to get it, which device, which
data, which settings) and the flow list. Ask them to confirm or correct the
list while they prepare the device. Carry on with Part 1. Do not wait idle.

The confirmed list is what you measure. When the person adds a flow you
cannot script, it is **Not checked**. When they remove one, say why in the
report.

### 7. Part 1: Code audit

1. **Run the automated checks** the checklist lists. Start the slow,
   whole-repository ones in the background when the harness allows it.
   Count warnings as well as errors where the checklist says so: an exit
   code of 0 is not a clean result.
2. **Review the code** for each area in the checklist: performance, network,
   security and privacy, rollout, in-flight migrations, and code quality and
   UI. Apply the rules and review checklists of the skills you read in step 3,
   not a summary from memory. For network, follow every call
   past the fast path: what the user sees while it loads, when it fails or
   times out, when the device is offline, and when the connection is slow or
   behind a bad VPN. The `network-requests` skill holds the rules.
3. **Check the measurements the feature must have.** For each one, check it
   exists and is placed correctly. For each missing or misplaced one, say
   exactly what to add or move: the name, the file, and where it starts and
   ends.

### 8. Part 2: Measurements

1. **Read the data that already exists**, as the checklist lists it: render
   tests, CI performance runs, and production data for a feature some users
   already have.
2. **Run the device session** on the confirmed flow list. It is required for
   every feature. Follow the overlay's procedure. Wait for the person to
   confirm the device is ready, then:
   - **Freeze the session.** Record the device model, OS version, memory, the
     build's version, and the commit the build came from. Check that the build
     contains the feature, and note anything it turns on that production
     builds don't: those readings include code users won't run, and the report
     says so.
   - **Ask for one thing at a time.** Each message to the person asks for one
     action or one decision. Two steps in one message get mixed up.
   - **Compare like with like.** The baseline is the same build with the
     feature's flag off. When the feature has no flag, measure the build
     without the feature first, then the build with it.
   - **Prove each tool first.** Before trusting a reading, make the tool show
     a change you caused on purpose, such as a counter moving when you open a
     screen that fetches data. A tool that cannot show a known change gives
     **Not checked**, never a pass.
   - **Check your own picks.** Open the frames you picked from a recording and
     the functions you named from a profile, and confirm them by eye.
   - **Break the network on purpose.** Open the feature's screens offline,
     with requests failing behind a working connection, and on a slow
     connection, as the overlay says. Do it both ways: open the screen with
     the network already broken, and break it with the screen open. A screen
     that stays blank or spins without end is a **Fail**. Restore the
     connection after each run.
   - **Read it idle.** Bytes and CPU on a screen that shows none of the
     feature, over minutes, with the flag off and on. Work that runs whatever
     the screen shows appears there first.
   - **Keep runs clean.** Alternate flag-off and flag-on runs, check the
     device is not hot before each run, and repeat a run that was disturbed by
     a notification, a dialog, or a touch. Say which runs you repeated and why.
   - **Restore the device** settings you changed.

   When the session cannot be done or finished, record it as a **Fail**,
   finish the rest of the report, and say what is missing.

### 9. Write the report

Use the report format below. Then stop.

## Evidence rules

- Every result cites command output, a `file:line`, a recording frame, a
  profile, a trace, or a checklist rule.
- An item that did not run, or a tool that failed or could not be proven, is
  **Not checked**. It is never a pass.
- A whole-repository command counts only for results on feature paths, or on
  packages the feature added. Ignore unrelated failures, but name them in one
  line.
- Every measurement gives the median and the number of runs for both sides,
  and the target with its basis. Timed readings use at least the runs the
  checklist sets. A check the checklist runs once each way uses its stated
  tolerance.
- When a possible secret is found, cite its `file:line` and never print its
  value.
- Do not rate the feature with a score. Report results and a verdict.

## Verdict

- **Ready:** no Fail and no Warn
- **Ready with warnings:** no Fail
- **Not ready:** any Fail

The checklist lists what is always a Fail. List every **Not checked** item
under the verdict. The feature owner makes the release decision. A Ready
verdict is not that decision.

## Report format

Use the checklist's report template. When the checklist has none, use this
one:

```markdown
# Release readiness: <feature>

- Commit: <sha>
- Scope: <paths>
- Build: <version and build number>, from <where>; built from <commit>; contains the feature: <yes or no, and how you checked>
- Device: <model>, <OS version>, <memory>
- Targets: <planning spec or ticket, or "defaults">
- Verdict: Ready | Ready with warnings | Not ready

## Surface map

## Flows

| Flow | Kind | How to reach it | Critical | Source | Measured |
| ---- | ---- | --------------- | -------- | ------ | -------- |

## Part 1: Code audit

| Area | Item | Result | Evidence | Fix or follow-up |
| ---- | ---- | ------ | -------- | ---------------- |

### Measurements the feature must have

| Measurement | Result | Evidence | What to add or move |
| ----------- | ------ | -------- | ------------------- |

## Part 2: Measurements

### Existing data

| Source | Result | Evidence |
| ------ | ------ | -------- |

### Device session

| Measure | Flag off (median) | Flag on (median) | Runs | Target (basis) | Result |
| ------- | ----------------- | ---------------- | ---- | -------------- | ------ |

Session notes: repeated runs and why, masks used on recordings, cooling pauses,
and where the recordings and profiles are kept.

## Not checked

## Skills used and skipped

| Skill | Part | Applied, available on explicit request, or missing (reason, install command) |
| ----- | ---- | ---------------------------------------------------------------------------- |

Not needed: <skills from the overlay's list whose condition does not hold, each with the reason>.
Installed skills with no surface in the feature are not listed.
```

The fix column says in one line what to change. It does not contain a patch.

## Example

```text
/mms-release-readiness app/components/UI/Perps .specs/spec-014-perps-orders.md
```

The agent sends the device set-up, audits the Perps folders while the person
installs the build, then runs the device session and reports, for example:

| Measure                  | Flag off (median) | Flag on (median) | Runs  | Target (basis)           | Result |
| ------------------------ | ----------------- | ---------------- | ----- | ------------------------ | ------ |
| Screen open, wallet home | 640 ms            | 910 ms           | 5 + 5 | Not slower than flag off | Warn   |
| Memory in the background | 610 MB            | 640 MB           | 1 + 1 | Under 1.0 GB (Standard)  | Pass   |

## Troubleshooting

- **The person has no device or build.** Finish Part 1 and Part 2.1, mark the
  device session **Fail**, and say exactly what is needed to run it.
- **A reading does not move when it should.** The tool is not proven on this
  device. Report that item as **Not checked**, with the command you tried.
- **A run was disturbed.** Discard it, repeat it, and note it in the session
  notes.
- **The feature has no flag and no older build is available.** Report the
  flag-off comparisons as **Not checked**, and still check the absolute
  targets.
