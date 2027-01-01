# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- `recipe-cook`: dev and fix-bug finish with `artifacts/review.html`, one page with every acceptance criterion, its recorded verdict, screenshots and recordings. `scripts/review-page.mjs` writes it and prints the `mm-harness status --html <run-dir>` command that steps through the run.
- `recipe-qa`: a recording with a verified timeline has subtitles in `report.html` that name the running step and its result, with no script. `coverageState` accepts `awaiting-review`.
- Add the Mobile-only `platform/open-link` base skill, installed by default as `mms-open-link`, for choosing an external link mode and fallback, handling native sheet dismissal and results, and tracking attempts in the caller. ([#342](https://github.com/MetaMask/skills/pull/342))
- Add the explicit-only `general/catalogue` base skill, installed as `mms-catalogue`, to route a task across installed `mms-*` skills (default, always-include named skills). `mms-planning` and `mms-planning-spec` now call it instead of repeating the rule. ([#396](https://github.com/MetaMask/skills/pull/396))
- Add `assets/explain-video`: a skill that turns a PR, branch, or product/technical doc into a short narrated explainer video with a local Kokoro voice, a source-traced facts ledger, Whisper closed-loop caption validation, a bundled zero-dependency renderer, and a renderer layout and contrast check (`--check`, with non-failing spacing notes) with per-theme safe areas, readable colour tokens, and a small layout kit, MetaMask design-system type roles and dark colour tokens synced from `@metamask/design-tokens`, and an opt-in Tailwind-style class sheet. ([#198](https://github.com/MetaMask/skills/pull/198))
- `recipe-qa`: start a QA run at a new head from an earlier run's drafts. `scripts/stage-prior-qa.mjs` copies the prior scope, recipe, task actions, coverage and learnings into `inputs/prior-qa/` with a manifest, and never copies captures, logs or credentials. `resolve-scope.mjs` accepts `priorQa` (from `--prior-qa` or a dispatched `inputs/qa.json`) and records how the head moved since then in `qa-scope.json`. `qa-proof.json` and the HTML report summarize that delta. Every selected case still runs again at the new head. ([#387](https://github.com/MetaMask/skills/pull/387))

### Changed

- `recipe-cook`: dev and fix-bug mark checklist steps 1 and 2 before the sandbox starts, so `mm-harness status --watch` no longer shows step 1 during a 5 to 10 minute cold start. The skill runs `prepare-sandbox` at step 3 instead of passing `--prepare`. `init-template --prepare` still works; it matches only Cook's own setup rows by exact title, stops before preparing when the harness targets another client, records `--acceptance` criteria and marks steps 1 and 2 before preparing. The skill also says when to read it by path in a runner that will not load an explicit-only skill. ([#410](https://github.com/MetaMask/skills/pull/410))
- `recipe-cook`: fix-bug UI templates and `proof-rules.md` keep step 9 reproduction-marker commits when commits are authorized, and require clean `dirty: false` baselines when commits are forbidden by reverting or skipping any uncommitted step 9 marker before step 11. ([#410](https://github.com/MetaMask/skills/pull/410))
- `recipe-cook`: dev and fix-bug work from invocation to the terminal mark without mid-run questions, returning early only for a template choice, a numbered preparation choice (harness install, Mobile target, wallet fixture), a preparation recovery that fails twice, a blocked cause or a supplied-plan stop. A stale base is recorded and reported instead of asked about. On headless Core only, preparation creates the disposable public test wallet when a missing fixture is the only failure, and the final reply says so; an existing fixture is never replaced. When doctor fails, `prepare-sandbox` prints its recovery steps and numbered fixture options, which it previously dropped. `recipe-dev` and `recipe-fix-bug` name the usual next step and stop without asking. ([#410](https://github.com/MetaMask/skills/pull/410))
- `recipe-cook`: dev and fix-bug templates write regression tests before changed-file CI. Step 2 cannot be marked until `scripts/record-acs.mjs` finds the ACs in TASK.md, `scripts/domain-diff.mjs` replaces the domain checklist with one N/A line when the diff touches nothing of the domain, and commits never carry AI attribution. ([#410](https://github.com/MetaMask/skills/pull/410))
- `recipe-cook`: direct dev and fix-bug runs can finish without a recorder, a commit or a reviewer. Preparation prints `NO RECORDER:` with the capture-helper install command before the build and accepts harness screenshots; `record-acs.mjs` prints `NO REVIEWER:` and lists ACs about the change itself at plan time; `scripts/no-rerun.mjs` records uncommitted proof as valid while the source is unchanged. The domain review prints a `NOTICE:` when a review skill is installed but no `--domain` was given. ([#410](https://github.com/MetaMask/skills/pull/410))
- `recipe-qa`: `finalize-qa.mjs --verdict FAIL` or `--verdict "PASS WITH GAPS"` seals a failing or partial run, and a direct run can then close instead of staying open. The case list is frozen once per task, so a retry cannot drop a failed case. A smoke case counts as a product failure only when one of its assertions failed, and a partial result can be reselected once its missing case passes. ([#410](https://github.com/MetaMask/skills/pull/410))
- `recipe-cook`: `domain-diff.mjs` no longer asks for the Perps checklist when MetaMask Pay or Confirmations files only name Perps transaction types such as `TransactionType.perps*`, and domain docs such as `docs/perps` are read only after it prints `REVIEW:`. ([#410](https://github.com/MetaMask/skills/pull/410))
- `recipe-cook`: checklists say to mark the recipe-run step again after any rerun, which completion otherwise refuses with `TASK_ARTIFACT_CONTRACT_FAIL`, and show the exact Learnings v1 fields of each kind at the learnings step. ([#410](https://github.com/MetaMask/skills/pull/410))
- `recipe-cook`: dev and fix-bug check every registered worker AC's verdict right after the recipe run instead of at the coverage step, say that `ui.wait_for` proves an AC only after an earlier input action, and never rewrite or rerun a passing recipe for a shape score warning once every AC is covered. ([#410](https://github.com/MetaMask/skills/pull/410))
- `recipe-cook`: Perps proof uses testnet by default. Mainnet order nodes, reads and app switches apply only when the task or dispatch explicitly requests mainnet and the operator opted in with `PERPS_ALLOW_MAINNET_WRITES=1` (Core also accepts `CORE_PERPS_ALLOW_MAINNET_WRITES=1`). ([#410](https://github.com/MetaMask/skills/pull/410))
- `perps-review-pr`, `recipe-cook`: an isolated or blind eval task never reads sibling `*-ref/` checkouts or other product repositories; cross-client comparisons are recorded as `NOT_CHECKED`. ([#410](https://github.com/MetaMask/skills/pull/410))
- `recipe-cook`, `review-pr`, `perps-review-pr`: every AC cites the exact recipe and trace fields that show its outcome and is classified `observed_behavior`, `controlled_probe`, `tests_only` or `unverified`. Cook's self-review on every client, `review-pr` and the Perps review block claims that rest on a health or proxy check, a silent Jest fallback or no observable proof. ([#410](https://github.com/MetaMask/skills/pull/410))
- `recipe-cook`: an AC is `PROVEN` only when a cited node asserts the claimed value or order, every AC gets its own baseline before the first edit, and the templates show a valid `intent` next to the `workflow.invalid_intent` rule. Workers read one contact sheet per proof run, and a review round with only doc findings needs no app run. ([#410](https://github.com/MetaMask/skills/pull/410))
- `perps-review-pr`: in a blind trial (`FARMSLOT_BLIND_SEATBELT=1`), `review-task.mjs` writes a checklist without the reference-checkout instructions. ([#410](https://github.com/MetaMask/skills/pull/410))
- `mobile-testing`, `recipe-cook`: Mobile Jest commands add `--watchman=false --forceExit`, so a denied Watchman or an open handle no longer stalls a run. ([#410](https://github.com/MetaMask/skills/pull/410))
- `recipe-cook`: fix-bug saves the fix, as a commit or in the git index, before the revert check, so an interruption cannot lose it. When a dev build hides the bug, a recorded and reverted build-mode change or a failing test can serve as the baseline. Each AC needs a regression test or a recorded reason. ([#410](https://github.com/MetaMask/skills/pull/410))
- `recipe-cook`: dev and fix-bug take fewer turns. Workers look up actions and proof rules in the harness docs instead of its source, refresh the app, run the recipe and print only failures in one command, open screenshots only once a run passes and only for changed screens on a rerun, and chain each mark with the next command. ([#410](https://github.com/MetaMask/skills/pull/410))
- `recipe-setup`: `setup-check` sends the mainnet RPC request that Cook's Mobile sandbox gate depends on, so a placeholder or refused `MM_INFURA_PROJECT_ID` is no longer reported as `SETUP OK`. It prints the install command when `mm-harness` is missing. ([#410](https://github.com/MetaMask/skills/pull/410))
- `recipe-cook`, `recipe-dev`, `recipe-fix-bug`, `recipe-setup`: document the Pi command form, `/skill:mms-recipe-*`. ([#410](https://github.com/MetaMask/skills/pull/410))
- Explain in the README and `--help` that `--include` adds to the selected domains, and that `--domain none --include <list>` installs only the base skills plus the named ones. ([#410](https://github.com/MetaMask/skills/pull/410))
- `yarn skills` uses a standalone clone on a detached commit as it is instead of failing on `git pull`. ([#410](https://github.com/MetaMask/skills/pull/410))
- `review-pr`: self-review works in a checkout without an `origin` remote, and accepts `--base <ref-or-sha>` or `FARMSLOT_CI_BASE_REF`. ([#410](https://github.com/MetaMask/skills/pull/410))
- `recipe-cook`: dev and fix-bug templates declare `[PROOF: <path>]` on the steps that write one fixed artifact (`approach.md`, `recipe-decision.json`, `recipe-baseline.json`, `recipe.json` and Mobile fix-bug `evidence-manifest.json`), so the task marker refuses those steps until the file exists and is non-empty. ([#406](https://github.com/MetaMask/skills/pull/406))
- `perps-review-pr`: a docs-only wording gap on correct behavior and lint-suppression entries moved, split or re-keyed with no net new suppression are `suggestion` / `nitpick` findings, never `must_fix` or `REQUEST_CHANGES`. ([#406](https://github.com/MetaMask/skills/pull/406))
- Remove local Storybook and story-scaffolding references for `metamask-mobile` and `metamask-extension` across `coding-guidelines`, `component-structure`, `ui-development`, `content-guidelines`, and `mobile-testing`, while keeping all MMDS Storybook and manifest references intact.
- `recipe-cook`: when a task registers no ACs, proof targets use `kind: "qa-check"` (`qa-case` in QA) with claims mapped in `recipe-coverage.md`; `acceptance` targets are refused. ([#402](https://github.com/MetaMask/skills/pull/402))
- Update `testing/mobile-testing` Appium E2E reference to the current Mobile framework: the real `resolve()` selector shapes and `PlatformDetector` replace the removed `encapsulated()` and `detoxTestID` APIs, `Gestures` take `elemDescription`, the `Appium*` classes are banned, the spec template imports match the repo, and notes point to the condensed Bugbot copies in `tests/.cursor/BUGBOT.md`, `.cursor/bugbot/component-view.md`, and `.cursor/BUGBOT.md`. ([#368](https://github.com/MetaMask/skills/pull/368))
- Remove remaining `twClassName` references across `testing/mobile-testing`, `testing/knowledge/testing-layers.md`, `performance/check-nesting`, and `coding/coding-guidelines` so Mobile guidance refers only to `className` (and notes checking installed types before moving `className` onto a child in `check-nesting`).
- `recipe-setup`: recommend harness 0.107.10, up from 0.101.4. Its `mm-harness checklist mark` accepts the `--skip` that the fix-bug checklist uses. ([#385](https://github.com/MetaMask/skills/pull/385), [#395](https://github.com/MetaMask/skills/pull/395), [#410](https://github.com/MetaMask/skills/pull/410))

### Fixed

- `recipe-cook`: `resolve-harness` hashes the `HEAD` commit of an untracked nested Git repository instead of reading the directory as a file, fixing `EISDIR` errors during source-checkout provenance hashing. ([#410](https://github.com/MetaMask/skills/pull/410))
- Install the public skills when `CONSENSYS_SKILLS_DIR` cannot be used. A wrong path, a failed or stalled `git pull`, or an overlay skill the installer rejects used to stop the whole install, so `yarn install` exited 0 with no skills. The overlay is now skipped and named in the error, private skills already installed, including `scope: user` ones in the home directory, are kept and nothing is pruned. `yarn skills` exits 3 and `postinstall` warns. An overlay version of a public skill is now rejected when its frontmatter is unclosed or its `name`, `description`, `maturity` or `base` is invalid, and one that omits `base` takes it from the public version. ([#410](https://github.com/MetaMask/skills/pull/410))
- `recipe-cook`: detect the client from its `package.json` repository URL or name when the checkout has no `origin` remote. ([#410](https://github.com/MetaMask/skills/pull/410))
- Install `assets/explain-video` again. Its layout test fixture linked from `scripts/` to `assets/`, which `tools/install` refuses, so any install with `--maturity experimental` stopped before writing a file. The tests now copy those directories into a temporary fixture. ([#410](https://github.com/MetaMask/skills/pull/410))
- Recognize unedited 0.6.0 installs when the skills source is a Windows checkout with `core.autocrlf=true`, explain `--force` in `metamask-skills --help`, and stop cutting `metamask-skills list --json` off at 64 KiB when it is piped on macOS. ([#387](https://github.com/MetaMask/skills/pull/387))

## [0.7.0]

### Added

- Add a step to every `recipe-cook` execution template that finds the harness recipes, actions and test accounts already loaded, after the sandbox is ready and before planning. ([#371](https://github.com/MetaMask/skills/pull/371))
- Accept the standalone `@metamask/metamask-harness` and `@metamask/experimental-metamask-harness` packages in `recipe-setup`, `recipe-cook`, `recipe-pretty-pr` and `recipe-qa`, loading their engine modules from `dist/engine/`. `recipe-cook` templates that change code end with a post-run debrief in the Learnings v1 format, and `perps-review-pr` runs a preflight scanner over the diff before the review starts. ([#363](https://github.com/MetaMask/skills/pull/363))
- Add the `security` domain. `supply-chain-audit` reviews a dependency change, including what the repo does to the package after it is published: yarn patches, `resolutions`, suppressed advisories, CI actions on mutable tags and install-time yarn plugins. `lavamoat-policy` checks whether each LavaMoat policy grant is needed. ([#330](https://github.com/MetaMask/skills/pull/330))
- Add a `metamask-extension` overlay to `platform/feature-flags`, so the skill installs for Extension. It recommends `remote-feature-flag-utils.ts` over `version-gating.ts` for new code. ([#324](https://github.com/MetaMask/skills/pull/324))
- Add the `stability` domain with `memory-leak` and `race-condition`, which find a leak or a race in a diff and prove or refute it at runtime. ([#323](https://github.com/MetaMask/skills/pull/323))
- Add `performance/benchmark-design` and `performance/benchmark-admission`, with six knowledge files and Extension and Mobile overlays. They settle what a benchmark result means: how much of a difference is run-to-run noise, and whether a series can catch a regression of known size before it joins post-merge detection. ([#321](https://github.com/MetaMask/skills/pull/321))
- Validate cross-skill references in `lint-skill-entry`, and fail the `Lint skill entries` workflow when a repository named anywhere in the tree does not resolve for an anonymous reader. ([#327](https://github.com/MetaMask/skills/pull/327))
- Add `perps/perps-manual-cpu-profile-audit`: a step-by-step workflow that takes a Perps slowdown from complaint to proven fix using a Hermes CPU profile recorded by hand in the shake-menu profiler, with a MetaMask Mobile overlay and a standalone `.cpuprofile` analyzer script (fixed metric table, baseline noise band, capture check, time windows). ([#205](https://github.com/MetaMask/skills/pull/205))
- Add a `ci` domain with `pr-comment-workflows` (build and test `issue_comment` command workflows, and read bot review threads), `ci-run-triage` (watch a GitHub Actions run and find why it failed with `gh`, including paginated job lists and log filtering) and `workflow-fork-testing` (test a workflow or action change on a fork by running the committed file with minimal fork-only edits, using control and fixed runs and reporting what was not covered). ([#373](https://github.com/MetaMask/skills/pull/373))

### Changed

- **BREAKING:** Refuse to overwrite an installed skill whose files no longer match what the installer last wrote. Each install records a content hash to `.mms-install-manifest` and a later run compares against that record, so a routine update still applies however far source has moved and only a local edit refuses. `--force` restores the previous behavior. An install predating the manifest (0.6.0 and older) counts as unedited when it matches source, what the 0.6.0 package shipped, or any version in the Git history of the source or of the old `.skills-cache`. This covers `knowledge/` and the bundled directories; generated files such as `SKILL.md` are rewritten on every install. ([#327](https://github.com/MetaMask/skills/pull/327), [#383](https://github.com/MetaMask/skills/pull/383))
- **BREAKING:** Install skill content from the release tag matching the CLI's own package version, and resolve `tools/bootstrap` to the newest release tag, rather than tracking `main`. Both fail closed when no tag resolves instead of widening back to a branch, and `SKILLS_REF` still overrides. A skill merged today ships on the next tagged release rather than immediately; checkouts through `METAMASK_SKILLS_DIR` are unaffected. ([#327](https://github.com/MetaMask/skills/pull/327))
- `visual-testing`: document how to reset a one-time screen (splash, intro, tooltip or popover) in `references/state-manipulation.md`. ([#366](https://github.com/MetaMask/skills/pull/366))
- `recipe-setup`: recommend harness 0.101.4, up from 0.96.56. ([#367](https://github.com/MetaMask/skills/pull/367))
- `content-guidelines`: MetaMask Money copy uses earn and APY wording, never "interest"; the MetaMask Card benefit paid in mUSD is "mUSD back", never "cashback"; access-to-funds promises are narrowed; and a note says how agents apply the skill. ([#347](https://github.com/MetaMask/skills/pull/347))
- Cover Sentry data that no `trace()` call shows in the `observability` skills. `instrumentation` is renamed `sentry-spans` and starts from the `http.client` span already timing an interval, `sentry-quota` counts the spans SDK integrations emit, and the new `error-reporting-paths` knowledge file lists which Extension failures already reach Sentry. ([#320](https://github.com/MetaMask/skills/pull/320))
- `pr-guidelines`: add rules for resolving review threads to the Extension overlay and to a new `core` overlay. On `MetaMask/core` the skill now installs with that section only. ([#340](https://github.com/MetaMask/skills/pull/340))
- `avoid-widening`: make `as const satisfies` the default for every immutable object, array or config, and keep a literal argument literal with a type parameter. ([#355](https://github.com/MetaMask/skills/pull/355))
- `perps/perps-review-pr`: record each checklist row and mark it in one call, `mark <n> --outcome PASS|FINDING|NOT_APPLICABLE|NOT_CHECKED --evidence '<text>'` (or `--evidence-file <path>`), which writes the row's section of `artifacts/review-ledger.md`; the reviewer no longer edits the ledger separately. Needs `@deeeed/metamask-harness` 0.101.15 or later. ([#376](https://github.com/MetaMask/skills/pull/376))
- Ask a new skill's contributor for its **Domain** rather than a **Provider Name** in the pull request template, matching the `domains/<domain>/skills/<name>/` layout that `tools/install` addresses. ([#327](https://github.com/MetaMask/skills/pull/327))
- Update `testing/visual-testing` for `@metamask/client-mcp-core` 0.17.0. The CLI reference no longer calls session events (`mm events`, `mm logs`, `mm network`) browser only, since `mm events` and `mm logs` also run on mobile; Extension behaviour is unchanged. ([#349](https://github.com/MetaMask/skills/pull/349))
- Update `testing/mobile-visual-testing` for `@metamask/client-mcp-core` 0.17.0 and `@metamask/device-mcp` 0.11.0. `--testid` and refs match the whole identifier, case-sensitively (Android: the whole `resource-id`), and fail instead of acting on a longer ID that contains the value. The skill explains the `warnings` field (`ax-tree-fallback`, `ax-tree-truncated`): the tree is partial, so confirm the screen with a control that is present and tap a missing element with `mm tap-coordinates`. Wallet home is confirmed with `account-picker` on both platforms. `mm events` and `mm logs` (Hermes console errors and uncaught JS errors) replace the console interceptor in `references/runtime-monitoring.md`; the fetch interceptor stays, because `mm network` is browser only. ([#350](https://github.com/MetaMask/skills/pull/350))
- Settle budget-racy component-view waits on the mock's event in `testing/mobile-testing`: count the served signal where the app consumes the body (inside `json()`), yield one macrotask inside `act` before sync reads, and keep `findBy*`/`waitFor` without that guarantee. Require event waiters to fail fast with a deadline under the Jest timeout and a diagnostic naming the missed event, arm waits off counter baselines instead of single-slot resolvers, and match mocked URLs with an anchored regex rather than `endsWith` (reference: metamask-mobile#41079). ([#372](https://github.com/MetaMask/skills/pull/372))
- Cut a repeat `metamask-skills postinstall` from between 6 and 9 seconds to under 0.2 seconds. `tools/install` now runs on Node in one process (`tools/install.mjs`) instead of starting about 3,000 shell commands, and leaves unchanged bundles in place, while a changed bundle is replaced as a unit; it still hashes every installed file on each run, so local edits are refused as before. Running `tools/install` directly now needs Node on `PATH`. ([#380](https://github.com/MetaMask/skills/pull/380))
- Stop `tools/install` before it writes anything when a source skill has an invalid `name`, or a symlink in a bundled directory or `knowledge/` is absolute, dangling or leaves that directory. A symlink changed in an installed copy now counts as a local edit. ([#380](https://github.com/MetaMask/skills/pull/380))
- Install skills from the `@metamask/skills` package itself, which is the pinned release, instead of cloning the same release tag into `.skills-cache`. The cache is now used only when `SKILLS_REF` is set. Packing drops executable bits, so bundled files that start with `#!` are installed as executable. ([#380](https://github.com/MetaMask/skills/pull/380))
- Pull a standalone Git checkout configured through `METAMASK_SKILLS_DIR` or `CONSENSYS_SKILLS_DIR` at most once a day during `postinstall`. `yarn skills` still pulls it every time. Linked Git worktrees are still never pulled. ([#380](https://github.com/MetaMask/skills/pull/380))

### Fixed

- `recipe-cook`: for a standalone look at a screen that was already verified, use a matching read action instead of opening the screen again, which can reset the state being inspected. `scripts/acceptance-cli` looks for the acceptance CLI inside the resolved harness first. ([#378](https://github.com/MetaMask/skills/pull/378))
- `perps-validate-multiproject`: check the ESM build of `@metamask/perps-controller` (`dist/index.js`), build its workspace in `build --full`, report the controller version each client pins next to the one pushed with a warning on a major mismatch, and resolve `.nvmrc` aliases such as `lts/*`. ([#369](https://github.com/MetaMask/skills/pull/369))
- `recipe-qa`: find the standalone harness engine modules when a task keeps its own harness pin. ([#365](https://github.com/MetaMask/skills/pull/365))
- Add When To Use cues to the descriptions of nine skills, so an agent loads them for a matching request. ([#322](https://github.com/MetaMask/skills/pull/322))
- `ab-testing` Extension overlay: use `withRemoteFeatureFlagController` on `FixtureBuilderV2` instead of `FixtureBuilder.withRemoteFeatureFlags`, which Extension removed. ([#339](https://github.com/MetaMask/skills/pull/339))
- `perps-review-pr`: use the ticket context a task provides before looking up Jira, and record the lookup as `NOT_CHECKED` when Jira cannot be reached. Speculative and unreachable edge cases are `Minor`, so later review rounds focus on unresolved findings. `recipe-cook` states that headless Core runs need controller-level proof and tests, not UI evidence. ([#352](https://github.com/MetaMask/skills/pull/352))
- Accept `--force` in `yarn skills`. When an install refuses to overwrite local changes it says to re-run with `--force`, but `tools/sync` rejected the flag as unknown. ([#381](https://github.com/MetaMask/skills/pull/381))
- Resolve every `knowledge/…` citation in an installed skill on disk. The installer scans each emitted skill body and its `repos/…` overlay and copies in a cited file the skill's own domain does not ship, failing on an ambiguous filename rather than choosing one. Previously a repo-relative citation resolved in this repository and 404'd once installed, and a skill citing another domain's file received nothing at all. ([#327](https://github.com/MetaMask/skills/pull/327))
- Let `SKILLS_REF` change between runs. The CLI moved the cache to the new ref, then `tools/sync` pulled the ref it was first cloned from and stopped with an error. A ref that cannot be fetched now stops the install rather than installing whatever the cache held. ([#380](https://github.com/MetaMask/skills/pull/380))
- Finish an interrupted install on the next run. Bundles and generated files are now renamed into place, so a half-written bundle is no longer refused as a local edit. ([#380](https://github.com/MetaMask/skills/pull/380))
- Stop `tools/install` quitting after the first skill on machines without a `sha256sum` command. ([#380](https://github.com/MetaMask/skills/pull/380))
- Find Bash on Windows. `metamask-skills` only probed `$BASH` and three Unix paths, so on Windows it reported that Bash was missing even with Git for Windows installed. It now also probes the Git for Windows install locations and the Bash next to the `git` on `PATH`. It also puts that Git's own directories on the PATH it hands to Bash, because Bash started without a login shell does not add them and `tools/sync` failed with `git: command not found` from a CMD window. ([#375](https://github.com/MetaMask/skills/pull/375))
- Stop `tools/sync` hanging for 300 seconds on Windows when it updates a git checkout of the skills source. It took its update lock with `mkdir -m 700`, which creates the directory but then fails on the chmod under Git for Windows, so the script mistook its own lock for one held by another process. It now creates the directory first and applies the mode on a best-effort basis. ([#375](https://github.com/MetaMask/skills/pull/375))

## [0.6.0]

### Added

- Add a reuse and duplicated-code check to `mobile-testing`. ([#341](https://github.com/MetaMask/skills/pull/341))
- Add the `agentic` domain with the `/agent-run-cost` skill. ([#91](https://github.com/MetaMask/skills/pull/91))
- Add Terminal support to `recipe-cook`: overlays, detection and a dev template. ([#307](https://github.com/MetaMask/skills/pull/307))
- Generate one `perps-review-pr` checklist per review round. ([#305](https://github.com/MetaMask/skills/pull/305))
- Let any team generate its own `perps-review-pr` review, and clarify the checklist rows. ([#299](https://github.com/MetaMask/skills/pull/299))

### Changed

- Document in `observability/instrumentation` when an error belongs in Sentry versus Segment: keep Sentry for unexpected failures, and track expected, already-handled errors with `trackErrorAsAnalytics` (reference: metamask-extension#48523). ([#346](https://github.com/MetaMask/skills/pull/346))
- Migrate existing Appium scenarios down in `testing/mobile-testing` when writing or fixing tests: an in-scope spec in the touched feature with no device/native boundary moves to component-view or integration in the same change, without asking (`references/placement/e2e-to-lower-layer.md`). Specs outside the touched feature stay as they are. ([#216](https://github.com/MetaMask/skills/pull/216))
- Update `testing/mobile-visual-testing` for `@metamask/client-mcp-core` 0.16.1 and `@metamask/device-mcp` 0.10.0. Refs of unnamed or `ambiguous` nodes only work with `mm click`, which taps them at their bounds (`target` ends in ` (bounds)`); other target commands refuse them with `MM_TARGET_NOT_FOUND` and a `hint`. An unknown command or a bad `launch` value exits 2 before any daemon starts, and a non-integer numeric flag such as `--timeout abc` exits 2 instead of being dropped. iOS `mm type <field> ""` exits 0, `mm cdp` and `mm hermes-targets` keep the Metro port the launch resolved from `MM_METRO_PORT`, and daemon log lines name the call's target. ([#329](https://github.com/MetaMask/skills/pull/329))
- Update `testing/visual-testing` for `@metamask/client-mcp-core` 0.16.1. `mm screenshot --selector` or `--frame` with `--timeout` waits that long for a missing element (without it, the command still fails after 2 s with `MM_TARGET_NOT_FOUND`), and the TradingView chart notes say that its canvas is in a nested iframe that `--frame` does not enter. ([#328](https://github.com/MetaMask/skills/pull/328))
- Update `testing/visual-testing` for `@metamask/client-mcp-core` 0.16.0. An unknown command or a bad `launch` value exits 2 with `MM_INVALID_INPUT`, a target that matches several elements fails with `MM_TARGET_NOT_FOUND`, `mm screenshot --selector` takes `--timeout` and fails after 2 s with `MM_TARGET_NOT_FOUND` when nothing matches, a `--frame` wrapper with one iframe resolves to that iframe, `mm mock-network requests` redacts URLs, and daemon log lines name the call's target. ([#316](https://github.com/MetaMask/skills/pull/316))
- Update `testing/visual-testing` for `@metamask/client-mcp-core` 0.15.0. Add `mm events mark`, `mm logs` and `mm network` with a per-flow recipe in place of `console.error` hooks and CDP network capture, `mm cdp --target sw` and `--fresh`, iframe refs and `--frame`, `mm screenshot --selector`, mock-network request bodies and service-worker, offscreen and snap matching, the hidden-checkbox `clickedLabel` click, the `ref` shorthand in `run-steps`, and the one timeout budget with `MM_QUEUE_TIMEOUT`. ([#297](https://github.com/MetaMask/skills/pull/297))
- Update `testing/mobile-visual-testing` for `@metamask/client-mcp-core` 0.15.0 and `@metamask/device-mcp` 0.9.0. Android taps on a covered target now fail with `MM_TARGET_OBSCURED`, `visible: false` now marks off-screen elements on Android too, `mm type <field> ""` clears a field, and `mm cdp` reuses the launch Metro port over one persistent connection. The "Android `visible` is always `true`", "pass `--metro-port` on every `cdp` call" and `press-button back` keyboard workarounds are removed. The skill adds the slow-first-screen recipe (`wait-for` the new screen, do not tap again), the `run-steps` `ref` shorthand, the shared timeout budget with `MM_QUEUE_TIMEOUT`, the iOS tab bar that is not in the tree, and a warning that a mobile ref is resolved again at tap time and can tap another element with the same test ID or label. ([#298](https://github.com/MetaMask/skills/pull/298))
- Run the `mm` CLI in `testing/mobile-visual-testing` as `node_modules/.bin/mm <command>` from the repository root: the Mobile overlay states the invocation rule once in its prerequisites, writes commands as `mm <command>`, and uses the full form in the first Launch block. `yarn mm <command>` is noted as also working but slower, and `yarn mm:doctor` is unchanged. ([#309](https://github.com/MetaMask/skills/pull/309))
- Run `mm` as `node_modules/.bin/mm` from the repository root in `testing/visual-testing`: the Extension overlay states the rule in its prerequisites and uses the full path in its launch and cleanup commands. `yarn mm` also works but is slower, because Yarn starts on every call. ([#308](https://github.com/MetaMask/skills/pull/308))
- Prefer `className` over `Box` utility props in the mobile overlay. ([#348](https://github.com/MetaMask/skills/pull/348))
- Improve fiber walk guidance and note matchMedia scuttling. ([#343](https://github.com/MetaMask/skills/pull/343))
- Stop teaching `expect(await findBy*)` and fix the sibling-read race in `mms-mobile-testing`. ([#317](https://github.com/MetaMask/skills/pull/317))
- Use `className` instead of the deprecated `twClassName` in skills. ([#314](https://github.com/MetaMask/skills/pull/314))
- Recommend mm-harness 0.96.48 in recipe setup, and add Terminal overlays for `recipe-harness` and `recipe-pretty-pr`. ([#296](https://github.com/MetaMask/skills/pull/296))

### Fixed

- Write Cursor rules as `.mdc` files, the only extension Cursor reads. ([#133](https://github.com/MetaMask/skills/pull/133))
- Clarify `recipe-cook` proof claims, controlled-input readback and domain review steps. ([#313](https://github.com/MetaMask/skills/pull/313))
- Align `recipe-cook` fix-bug wording with what the gates enforce. ([#312](https://github.com/MetaMask/skills/pull/312))
- Drop the hosted child checklist wording from `perps-review-pr`. ([#306](https://github.com/MetaMask/skills/pull/306))
- Name installed testing skills in `perps-review-pr` and treat a missing checkout as `NOT_CHECKED`. ([#304](https://github.com/MetaMask/skills/pull/304))
- Keep Recipe Cook's final PR proof on the clean commit proposed for publication, and preserve the selected attempt's screenshot paths when Pretty PR packages evidence. Recipe Cook now uses the task-bound Harness for compact tool discovery, verifying the adapter and checkout at setup and looking up only the recipe or action needed, and answers a dev or fix-bug debrief requested in chat with the instruction or tool output that would have saved the most time. ([#311](https://github.com/MetaMask/skills/pull/311))

## [0.5.0]

### Added

- Add `coding/knowledge/extension-deep-links.md`, covering how the Extension processes a deep link, what reads it outside the signature, what a signature pins, file ownership, review checks and boundary testing, and extend `deeplink-handler`'s Extension guide with how to write a handler. ([#293](https://github.com/MetaMask/skills/pull/293), [#301](https://github.com/MetaMask/skills/pull/301))
- Add the stable `spotlight` skill for viewing Sentry events (transactions, spans, errors, logs) locally in the Spotlight browser UI. It installs in MetaMask Mobile with `yarn skills` and ships a `spotlight.sh` script (`on`, `status`, `mcp`, `off`) that sets the env flag, starts the sidecar and opens the UI. ([#294](https://github.com/MetaMask/skills/pull/294))
- Add the `device-capability` base skill for adapting UI to the hardware tier, network transport tier and measured latency, with a MetaMask Mobile overlay. ([#276](https://github.com/MetaMask/skills/pull/276))
- Add experimental `component-structure` skill for laying out React and React Native components and screens (one component per file, body order, screen hooks, effects, state shape, memoization under React Compiler, subscription isolation), with a review checklist and Mobile and Extension overlays. ([#277](https://github.com/MetaMask/skills/pull/277))
- Add the experimental, explicit-only `assets/epic-decomposer` skill for splitting tech-debt, cleanup and quality work into an epic of super-atomic Jira tickets (one small PR each, headless verification only) that cloud agents can land. It pilots one ticket, files only after approval, never adds the `ai-agent` label, and ships `md2adf` and `file-tickets` scripts. ([#286](https://github.com/MetaMask/skills/pull/286), [#287](https://github.com/MetaMask/skills/pull/287), [#291](https://github.com/MetaMask/skills/pull/291))
- Add experimental `assets/dependency-bump-audit` skill for proving a dependency bump in any JS/TS repo safe against the repo's own code: lockfile inventory, upstream notes for every intermediate version, usage mapping and branch-vs-base checks. ([#275](https://github.com/MetaMask/skills/pull/275))
- Add a Terminal fix-bug checklist to `recipe-cook` and the `va-mmcx-terminal` overlay to `review-pr`. ([#281](https://github.com/MetaMask/skills/pull/281), [#282](https://github.com/MetaMask/skills/pull/282))

### Changed

- **BREAKING:** Install `ui/content-guidelines` by default as a `base` skill, and route UI component changes in Mobile and Extension reviews to `ui-development`. A routed preference skill that is skipped is now reported as a coverage gap instead of being skipped silently. ([#270](https://github.com/MetaMask/skills/pull/270))
- `review-pr` now requires fetching and quoting the hosted `components.json` manifest entry for every MMDS component a PR adds or changes. Reading the installed package types does not replace this, and an entry that was not read is reported as a coverage gap. ([#302](https://github.com/MetaMask/skills/pull/302))
- Update `ui/content-guidelines`: periods depend on context, add a currency amounts section, name MetaMask Money and its access wording, and write "lockup" as one word. ([#257](https://github.com/MetaMask/skills/pull/257))
- Update the `assets/react-compiler-migration` skill (still `maturity: experimental`) and make it team-agnostic: drop assets file paths and ticket ids, label metamask-mobile specifics in a repo-notes section, and move compiler-forced helper context from code comments to the commit and PR. Add guidance for a failing `yarn lint:react-compiler` burndown baseline and validated recipes for `useEffectEvent`, render-body helpers, mount-only effects behind `exhaustive-deps` suppressions, sync-effect ordering, render-time refs and TypeScript narrowing after `failRequest`. ([#278](https://github.com/MetaMask/skills/pull/278))
- Stop testing skills from prompting unit tests for static styling: component-library defaults and logic-free prop overrides (`twClassName`, `className`, `style`, color props) are GAP / ACCEPT, and presentation is tested only when JS logic chooses between styles (asserting what the user sees). ([#182](https://github.com/MetaMask/skills/pull/182))
- Extend `testing/mobile-testing` component-view writing guidance: mock every request the screen makes, wait for the settled screen, do not sleep or time off `Date.now()`, do not add per-test `{ timeout }` bumps, and run the test checking for `NetConnectNotAllowedError` before opening the PR. ([#269](https://github.com/MetaMask/skills/pull/269))
- Consolidate the `testing/mobile-testing` component-view run commands and done-gates, and add a pre-PR flakiness repeat with `yarn test:view:repeat` (randomized order, two repetitions by default, five for tests that share Engine or messenger mocks). Cloud agents can skip it because CI runs the repeat. ([#290](https://github.com/MetaMask/skills/pull/290), [#300](https://github.com/MetaMask/skills/pull/300))
- Defer heavy sections on the push transition with `useScreenTransitionComplete` in the `performance` guidance. ([#268](https://github.com/MetaMask/skills/pull/268))
- Flag polling for stream-owned data, client-local stream managers, React Query polling of controller data in Terminal, and Core APIs shaped for a single client in `perps-review-pr`. ([#289](https://github.com/MetaMask/skills/pull/289))
- Recommend mm-harness 0.96.44 in the recipe skills. ([#266](https://github.com/MetaMask/skills/pull/266), [#267](https://github.com/MetaMask/skills/pull/267), [#273](https://github.com/MetaMask/skills/pull/273), [#279](https://github.com/MetaMask/skills/pull/279), [#280](https://github.com/MetaMask/skills/pull/280), [#288](https://github.com/MetaMask/skills/pull/288))

### Fixed

- Narrow the `ui-development` Tailwind arbitrary-value ban to padding, margin, gap, color, border radius and typography, and allow fixed `h-[..]`, `w-[..]` and `size-[..]` values when the design calls for a specific dimension. ([#302](https://github.com/MetaMask/skills/pull/302))
- In Mobile fix-bug, `recipe-cook` now freezes a clean candidate before final CI and after proof. ([#272](https://github.com/MetaMask/skills/pull/272))
- Gate the `recipe-cook` Terminal step 3 on the doctor rather than `sandbox.json`. ([#283](https://github.com/MetaMask/skills/pull/283))
- Require Jira keys in `recipe-cook` PR bodies to be links. ([#285](https://github.com/MetaMask/skills/pull/285))

## [0.4.0]

### Added

- Add recipe planning and cooking skills (`recipe-plan-and-dispatch`, `recipe-library-audit`, `recipe-performance`, `recipe-cook`, and setup), pinned to a single mm-harness version with an install-time version check, titled checklist steps, proof artifacts on proof steps, and a recommended mm-harness 0.96.33. ([#262](https://github.com/MetaMask/skills/pull/262), [#258](https://github.com/MetaMask/skills/pull/258), [#256](https://github.com/MetaMask/skills/pull/256), [#251](https://github.com/MetaMask/skills/pull/251), [#244](https://github.com/MetaMask/skills/pull/244), [#233](https://github.com/MetaMask/skills/pull/233), [#228](https://github.com/MetaMask/skills/pull/228), [#227](https://github.com/MetaMask/skills/pull/227), [#225](https://github.com/MetaMask/skills/pull/225), [#215](https://github.com/MetaMask/skills/pull/215), [#214](https://github.com/MetaMask/skills/pull/214), [#206](https://github.com/MetaMask/skills/pull/206))
- Add a shared, MCP-free `ui-development` baseline for looking up MetaMask Design System components, with thin Mobile and Extension overlays that do not pin a component inventory or require Storybook MCP. ([#242](https://github.com/MetaMask/skills/pull/242), [#213](https://github.com/MetaMask/skills/pull/213), [#212](https://github.com/MetaMask/skills/pull/212))
- Add mobile planning skills (`planning`, `planning-spec`, and `jira-brief`). ([#200](https://github.com/MetaMask/skills/pull/200))
- Add `notifications-category-sync` for syncing a client with the backend notifications category manifest, with a MetaMask Mobile overlay. ([#188](https://github.com/MetaMask/skills/pull/188))
- Add a PR review base skill. ([#184](https://github.com/MetaMask/skills/pull/184))
- Add generated Perps review checklists, composed from the Perps library and repository overlays rather than copied knowledge. ([#183](https://github.com/MetaMask/skills/pull/183), [#163](https://github.com/MetaMask/skills/pull/163), [#159](https://github.com/MetaMask/skills/pull/159))
- Generate `perps-review-pr/references/pack.json`, a machine-readable rule pack listing each criterion family with its areas, class, status and rules. Client-only families name their client, so a hosted review of one client never expects another client's rows. A direct invocation does not read the pack. ([#264](https://github.com/MetaMask/skills/pull/264))
- Add a profiling regression proposal skill that suggests follow-up actions after MetaMask Mobile CI has classified a Hermes CPU-profile regression. ([#179](https://github.com/MetaMask/skills/pull/179))
- Add activity mapper guidance, including cross-client advice. ([#187](https://github.com/MetaMask/skills/pull/187), [#177](https://github.com/MetaMask/skills/pull/177))
- Add check-nesting and component-view rules migrated from Consensys/skills. ([#175](https://github.com/MetaMask/skills/pull/175))
- Support explicit-only skill invocation, preserve repository overlays, and prune managed retired skill names during sync. ([#174](https://github.com/MetaMask/skills/pull/174))
- Extend the `performance` domain with measurement, anti-pattern scanning, and React Compiler error-triage and coverage antipattern skills. ([#170](https://github.com/MetaMask/skills/pull/170), [#169](https://github.com/MetaMask/skills/pull/169), [#165](https://github.com/MetaMask/skills/pull/165))
- Add a `typescript` domain with authoring and migration skills. ([#167](https://github.com/MetaMask/skills/pull/167))
- Add a `platform` domain covering Extension runtime architecture and failure modes. ([#166](https://github.com/MetaMask/skills/pull/166))
- Add a Mobile `selector-patterns` skill. ([#153](https://github.com/MetaMask/skills/pull/153))
- Add a `navigation` skill with a repo-agnostic base and a MetaMask Mobile overlay for `Routes` and `NavigationService`, marked `base: true` so it installs even when its domain is filtered out. ([#148](https://github.com/MetaMask/skills/pull/148))
- Add a `feature-flags` skill with a repo-agnostic base and a MetaMask Mobile overlay for version-gated remote flags, marked `base: true` so it installs even when its domain is filtered out. ([#147](https://github.com/MetaMask/skills/pull/147))
- Add an `analytics` skill (`platform/analytics`) with a repo-agnostic base and a MetaMask Mobile overlay for the canonical tracking API, marked `base: true` so it installs even when its domain is filtered out. ([#140](https://github.com/MetaMask/skills/pull/140))
- Add an `observability` domain with Sentry, Tempo, and telemetry cost-control skills. ([#76](https://github.com/MetaMask/skills/pull/76))
- Add skill rules that previously existed only in Farmslot fixtures. ([#238](https://github.com/MetaMask/skills/pull/238))

### Changed

- **BREAKING:** Install `planning`, `planning-spec`, and `jira-brief` by default as stable `base` skills for MetaMask Mobile and Extension (Core stays out of scope). They run when scope is ambiguous, the change is large, or the work is security-sensitive, performance-sensitive, or a contract or API change; `planning` calls `jira-brief` only when a Jira ticket is already identified; revert yes/no prompts and brief gates are tighter. Opt out with `yarn skills --exclude planning/planning,planning/planning-spec,planning/jira-brief --save`. An installed copy keeps its previous trigger until the next sync. ([#254](https://github.com/MetaMask/skills/pull/254), [#219](https://github.com/MetaMask/skills/pull/219), [#204](https://github.com/MetaMask/skills/pull/204))
- **BREAKING:** Update `testing/mobile-visual-testing` for `@metamask/client-mcp-core` 0.13.x and 0.14.0 and `@metamask/device-mcp` 0.7.0 and 0.8.0. The knowledge store commands, the knowledge-reuse step, and the `--goal` and `--flow-tags` launch flags are removed. Failures are now one-line JSON on stdout with `error.code`, `hint`, `retryable`, and per-class exit codes, and the Android guidance is corrected from a live emulator run. ([#249](https://github.com/MetaMask/skills/pull/249), [#211](https://github.com/MetaMask/skills/pull/211), [#164](https://github.com/MetaMask/skills/pull/164))
- **BREAKING:** Update `testing/visual-testing` for `@metamask/client-mcp-core` 0.13.1 and 0.14.0. The knowledge store commands, the mandatory knowledge-reuse step, and the `--preset` launch example are removed, and `yarn build:test` replaces the removed `yarn build:test:webpack` script. Failures are now one-line JSON on stdout with structured error codes, and the 0.14.0 commands (`mm inspect`, `mm hover`, `mm set-viewport`, `mm reload`, `mm stop`, and browser `mm scroll-to-element`) are documented. ([#248](https://github.com/MetaMask/skills/pull/248), [#210](https://github.com/MetaMask/skills/pull/210))
- Update `perps-review-pr` so shared checks are delegated, reports are shorter, checklist rows render as titles with detail lines, blocking checks are enforced, Core owns shared logic (advanced orders, Core root causes, Mobile parity), and formatters reuse Intl caching and client-utils; review requests can target a branch or a commit range, and the review rules were regenerated from the current Perps library. ([#261](https://github.com/MetaMask/skills/pull/261), [#260](https://github.com/MetaMask/skills/pull/260), [#253](https://github.com/MetaMask/skills/pull/253), [#239](https://github.com/MetaMask/skills/pull/239), [#235](https://github.com/MetaMask/skills/pull/235), [#229](https://github.com/MetaMask/skills/pull/229), [#224](https://github.com/MetaMask/skills/pull/224), [#222](https://github.com/MetaMask/skills/pull/222), [#201](https://github.com/MetaMask/skills/pull/201), [#192](https://github.com/MetaMask/skills/pull/192))
- Update `assets/react-compiler-migration` for running `react-compiler-marker` on offline checkouts, stopping on stale scans, and documenting shared-value writes. ([#246](https://github.com/MetaMask/skills/pull/246))
- Update the content guidelines skill with shared rules and Mobile and Extension overlays. ([#221](https://github.com/MetaMask/skills/pull/221))
- Update `testing/mobile-testing` with component-view flake rules (independent-load, `mockReset`, and Predict investigation findings) and reusable Appium interaction-stability patterns. ([#217](https://github.com/MetaMask/skills/pull/217), [#199](https://github.com/MetaMask/skills/pull/199), [#181](https://github.com/MetaMask/skills/pull/181))
- Add a `Rules (enforced by lint)` checklist to `testing/mobile-testing` component-view guidance: the flake anti-patterns ESLint rejects on `*.view.test.tsx` (arbitrary `jest.mock`, fake timers, `find*` nested in `waitFor`, awaiting a skeleton or sibling, pressing a node held across a remount, `clearAllMocks` without `mockReset`, fixed sleeps, and bare timeout bumps). Require `yarn eslint` on new CV tests before finishing. ([#231](https://github.com/MetaMask/skills/pull/231))
- Update the MetaMask Mobile performance overlay and animation references for React Native 0.86.x, Expo SDK 57, and Reanimated 4.x with `react-native-worklets` (use `scheduleOnRN` from a worklet). ([#203](https://github.com/MetaMask/skills/pull/203))
- Require the marketing section to stay last on mobile in `notifications-category-sync`. ([#196](https://github.com/MetaMask/skills/pull/196))

### Fixed

- Fix `recipe-cook` to record unreachable acceptance criteria at the plan step, keep the installed acceptance-cli path, and preserve the all-guard baseline exception. ([#252](https://github.com/MetaMask/skills/pull/252), [#234](https://github.com/MetaMask/skills/pull/234))
- Trigger the content guidelines skill on edits to existing strings as well as new ones. ([#250](https://github.com/MetaMask/skills/pull/250))
- Fix the `testing/visual-testing` CLI reference for screenshots, tabs, and duplicate matches, and fix the Redux state-manipulation guidance for React 18 and LavaMoat builds. ([#237](https://github.com/MetaMask/skills/pull/237), [#230](https://github.com/MetaMask/skills/pull/230))
- Finish `recipe-cook` tasks when criteria are still awaiting review. ([#208](https://github.com/MetaMask/skills/pull/208))
- Serialize updates of each shared skill source so concurrent syncs cannot race on Git's fetch state. ([#207](https://github.com/MetaMask/skills/pull/207))
- Shorten skill descriptions that exceeded the 1024-character catalog limit, including `typescript/tsc-blindspots`. ([#158](https://github.com/MetaMask/skills/pull/158), [#207](https://github.com/MetaMask/skills/pull/207))

## [0.3.1]

### Fixed

- Report a failed automatic sync instead of exiting 0 in silence. `postinstall` still never fails `yarn install`, but a non-zero sync (unknown saved domain, unreachable source, no Bash) now warns, so the caller's guard can react and a stale skill set is no longer mistaken for a fresh one. ([#154](https://github.com/MetaMask/skills/pull/154))
- Install base skills again when a private overlay is configured. `tools/sync` picked its installer with an `-x` test, which npm and Yarn make false by dropping the executable bit when unpacking, so it fell through to the overlay's copy of `tools/install` — and an overlay predating `base:` installed no base skills while still exiting 0. ([#154](https://github.com/MetaMask/skills/pull/154))

## [0.3.0]

### Added

- Add a `mobile-visual-testing` skill for MetaMask Mobile. ([#79](https://github.com/MetaMask/skills/pull/79))
- Add skill for Flashlight, a lighthouse tool for Android vitals ([#146](https://github.com/MetaMask/skills/pull/146))
- Add content-guidelines skill (MetaMask mobile) ([#137](https://github.com/MetaMask/skills/pull/137))
- Add assets domain skills ([#131](https://github.com/MetaMask/skills/pull/131))
- Add unified extension-testing skill (MMQA-2274) ([#130](https://github.com/MetaMask/skills/pull/130))
- Improve swaps cpu audit skill to include info for wider context ([#128](https://github.com/MetaMask/skills/pull/128))
- Update ui-development extension skill to include newly added DS components ([#124](https://github.com/MetaMask/skills/pull/124))
- Implement skill to add evm networks on extension repo ([#114](https://github.com/MetaMask/skills/pull/114))
- Unify Mobile testing skills (MMQA-2142) ([#86](https://github.com/MetaMask/skills/pull/86))
- Add Mobile test-layer-placement skill ([#80](https://github.com/MetaMask/skills/pull/80))
- Add mobile integration test skill ([#78](https://github.com/MetaMask/skills/pull/78))
- Install a **base skill set by default**. Skills marked `base: true` in frontmatter install on every automatic `postinstall` regardless of domain selection, so a fresh clone lands a useful set with no configuration. `yarn skills` is unchanged and still installs every domain. Opt out with `SKILLS_AUTO_UPDATE=0`. ([#135](https://github.com/MetaMask/skills/pull/135))
- Lint rules for base skills: a `base: true` skill cannot also be `experimental`, and its `description` must be long enough to self-trigger (`BASE_DESCRIPTION_MIN`). Both are errors, so CI fails rather than warning invisibly. ([#135](https://github.com/MetaMask/skills/pull/135))
- Validate `--domain` / `SKILLS_DOMAINS` against the domains that actually exist. A typo previously installed the base set and exited 0, which reads as success. ([#135](https://github.com/MetaMask/skills/pull/135))
- Add `swaps-cpu-profile-audit` skill for MetaMask Mobile: parse a recorded Hermes / React Native Release Profiler `.cpuprofile` and audit slow frames in swaps/bridge. ([#123](https://github.com/MetaMask/skills/pull/123))
- Add opt-in stale project skill pruning via `--prune-stale` and `SKILLS_PRUNE_STALE=1`.

### Changed

- Mobile testing guidance now defaults to the component-view layer, and the Appium local-run playbook moved into `mobile-testing`. ([#70](https://github.com/MetaMask/skills/pull/70), [#54](https://github.com/MetaMask/skills/pull/54))
- Component-view testing guidance gained flakiness and assertion patterns, now requires awaiting async-gated content, and bans nested `findBy` inside `waitFor`. ([#109](https://github.com/MetaMask/skills/pull/109), [#115](https://github.com/MetaMask/skills/pull/115), [#132](https://github.com/MetaMask/skills/pull/132))
- Extension testing guidance clarifies where integration tests belong. ([#134](https://github.com/MetaMask/skills/pull/134))
- The Extension UI skill is now an MMDS gateway. ([#138](https://github.com/MetaMask/skills/pull/138))
- **Breaking:** frontmatter key `mandatory` renamed to `base`. Update any skill still using `mandatory:`. ([#135](https://github.com/MetaMask/skills/pull/135))
- **Breaking:** `postinstall` now syncs by default. It previously required `SKILLS_AUTO_UPDATE=1`; the opt-out is now `SKILLS_AUTO_UPDATE=0`. An explicitly empty `SKILLS_AUTO_UPDATE=` keeps its old meaning (off) rather than being read as unset. ([#135](https://github.com/MetaMask/skills/pull/135))
- `base:` truthiness is consistent across all four implementations. The linter alone accepted `on`/`off`, so `base: on` linted clean while the installer skipped the skill. ([#135](https://github.com/MetaMask/skills/pull/135))
- Rewrite `CONTRIBUTING.md` and skill template for MetaMask/skills layout.
- `swaps-cpu-profile-audit` now audits the whole capture instead of swaps-owned files only: non-swaps frames that ran while the user was on a swaps screen are classified by their relation to the swaps call stacks (called by swaps, hosts the swaps screen, or concurrent with it), bucketed into named context areas, and reported alongside swaps rows. Every reported row carries an `Owned by swaps` column, and fix depth is gated on it. New `--context-min-pct` and `--swaps-only` analyzer flags.
- `swaps-cpu-profile-audit` reports swaps-owned areas, non-swaps areas on the swaps path, and non-swaps areas running concurrently as separate tables, so the per-area swaps detail is no longer diluted by context rows. The swaps table gained an inclusive-time column, and the report explains that self time on a leaf means a screen can trigger heavy work while showing ~0 ms of its own. Non-swaps rows in the fix table are now capped to the few that matter.

### Fixed

- Preserve configured skill sources ([#121](https://github.com/MetaMask/skills/pull/121))
- Harden validate script and review-pr skill security ([#64](https://github.com/MetaMask/skills/pull/64))
- `tools/sync` now execs the `tools/install` that shipped beside it in the pinned package, instead of preferring `$METAMASK_SKILLS_DIR/tools/install`. That path defaults to the `.skills-cache` clone tracking `origin/main` with no tag or commit pin, so an automatic `postinstall` could execute unreviewed shell from whatever was on `main` at that moment — bypassing lockfile pinning and release gating. The cache still supplies `domains/` content; it no longer supplies executable code. ([#135](https://github.com/MetaMask/skills/pull/135))
- Cap the delegated sync subprocess so a stalled child cannot hang `yarn install` indefinitely, and report an `ETIMEDOUT` explicitly rather than returning a bare exit 1. ([#135](https://github.com/MetaMask/skills/pull/135))
- Append `-oBatchMode=yes` to any existing `GIT_SSH_COMMAND` instead of replacing it. `GIT_TERMINAL_PROMPT`/`GIT_ASKPASS` cover HTTPS only — `ssh` reads `/dev/tty` directly — but overwriting the variable would break a custom key, an agent, or a `ProxyCommand` on the private overlay clone these guards exist to protect. ([#135](https://github.com/MetaMask/skills/pull/135))
- A saved `SKILLS_DOMAINS=` (written by the old picker for the "all" choice) is no longer read as "no saved selection". Those engineers were silently dropped to base-only, and because pruning is off by default their other skills stayed on disk and went stale rather than visibly disappearing. ([#135](https://github.com/MetaMask/skills/pull/135))
- `.skills.local` readers strip inline comments consistently. The Bash side kept the ` # comment` tail while the JS side stripped it, so a documented `SKILLS_DOMAINS=perps # my choice` resolved to the domain `perps#mychoice`. ([#135](https://github.com/MetaMask/skills/pull/135))
- `--select` with no valid entries now installs the base set instead of every domain. An empty result resolved to `all`, so mistyping the numbers did the opposite of narrowing the selection. ([#135](https://github.com/MetaMask/skills/pull/135))
- Preserve `METAMASK_SKILLS_DIR` and `CONSENSYS_SKILLS_DIR` entries when `sync --save` rewrites `.skills.local`.

## [0.2.0]

### Added

- Add controller-integration skill for mobile and extension ([#62](https://github.com/MetaMask/skills/pull/62))
- Add multiproject validation skill ([#48](https://github.com/MetaMask/skills/pull/48))
- Add write-perps-ticket product-authoring skill ([#58](https://github.com/MetaMask/skills/pull/58))
- Add breakdown-perps-tickets skill ([#57](https://github.com/MetaMask/skills/pull/57))
- Add component-scaffold skill for MetaMask Mobile ([#52](https://github.com/MetaMask/skills/pull/52))

### Changed

- Update docs for React Dev Tools Performance and Network tabs ([#71](https://github.com/MetaMask/skills/pull/71))
- Prefix all perps skill names with perps- ([#60](https://github.com/MetaMask/skills/pull/60))
- Add social-ai team to MetaMask Mobile codeowners overlay ([#53](https://github.com/MetaMask/skills/pull/53))
- Update design system UI skills ([#45](https://github.com/MetaMask/skills/pull/45))
- Recommend the Release Profiler → AI-agent .cpuprofile workflow ([#40](https://github.com/MetaMask/skills/pull/40))
- add: anti-pattern helper functions in spec files ([#67](https://github.com/MetaMask/skills/pull/67))
- Add EVM network integration skills ([#66](https://github.com/MetaMask/skills/pull/66))
- Add flaky-test-detection skill ([#61](https://github.com/MetaMask/skills/pull/61))

### Fixed

- Broken links in the PR template ([#68](https://github.com/MetaMask/skills/pull/68))

## [0.1.0]

### Added

- Add CLI discovery commands: `list`, `search`, and `describe`
- Add `metamask-skills` CLI with `sync`, `postinstall`, and `install` commands
- Add repo inference, repo-local skills cache support, bundled package fallback, and `SKILLS_AUTO_UPDATE=1` handling for consumer repos

[Unreleased]: https://github.com/MetaMask/skills/compare/v0.7.0...HEAD
[0.7.0]: https://github.com/MetaMask/skills/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/MetaMask/skills/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/MetaMask/skills/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/MetaMask/skills/compare/v0.3.1...v0.4.0
[0.3.1]: https://github.com/MetaMask/skills/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/MetaMask/skills/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/MetaMask/skills/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/MetaMask/skills/releases/tag/v0.1.0
