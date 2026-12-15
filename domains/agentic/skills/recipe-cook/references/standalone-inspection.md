# Standalone inspection

Use this path only for an explicitly standalone request with an installed CLI and a verified runtime. A retained task always uses its recorded wrapper, checklist and proof gates. The standalone path has no task directory or setup steps.

For one observation of an open screen, run two commands from the initial working directory: one lookup, then one read. Start with `mm-harness actions <word> --json` using a single product or screen word, not a phrase. Include any catalog flags as shown below. Use the runtime options as written, including quoted shell variables. Do not probe directories, setup logs, versions or environment variables before or between commands.

`[<catalog-options>]` means only the `--adapter`, `--target`, `--library name=path` and `--action-manifest <path>` flags in the request. If none were given, omit them. Never search for or invent flag values. Keep the same catalog options and library environment throughout. Use device or browser options only on the call.

1. `mm-harness actions <word> [<catalog-options>] --json`
   Check each lookup's exit status first. On failure, stop and report the original error from stdout JSON `.error` or stderr. Read raw JSON or optionally filter with `jq` only after exit 0 when `.actions` exists.

   Choose a read by name, description and fields. If no read fits, report the gap. When the request and description give the inputs, call the read next. Do not fetch its schema to confirm known inputs or inspect optional fields.
2. `mm-harness call <name> <required-inputs> [<catalog-options>] --artifacts-dir <fresh-dir> <requested-runtime-options> --json`
   Use the full registered name and required `key=value` inputs. Pass each option once. Use the supplied fresh artifact directory or choose a known, unused one. Read the complete output. If output was lost, recover only `<fresh-dir>/trace.json`. If the attempt cannot be identified or verified, report the result as unavailable rather than repeating the call.

Stop on the first successful read that answers the observation. Report returned values as given, and state which claims the read cannot establish. Do not expand the question, infer missing fields or repeat a read to confirm it. If the request requires several observations, give each distinct call a fresh artifact directory.

Only if a required input is unclear, inspect its schema with `mm-harness actions --action <name> [<catalog-options>] --json` before calling the read. Never guess a missing value.

Openers change the screen and fall outside this read-only path. Only inspect `mm-harness run --list [<catalog-options>] --json` if navigation is explicitly requested. For planning only, use `run --plan`, never a live `call`.
