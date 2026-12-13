# Recipe discovery and reuse: standalone inspection

Use this path only for an explicitly standalone request with an installed CLI and a verified runtime. A retained task always uses its recorded wrapper, checklist and proof gates. The standalone path has no task directory or setup steps.

For one observation of an open screen, run just the lookup and the matching read, in order, from the initial working directory. Use the supplied runtime options as given. Do not run parallel preflight, directory, version or environment checks.

1. `mm-harness actions <topic> --json | jq '.actions[] | {name,description,fields}'`
   Replace `<topic>` with one product term. Choose a read whose output covers the observation. An opener can reset the screen. Only inspect another schema with `mm-harness actions --action <name> --json` if a required input is unclear.
2. `mm-harness call <name> <required-inputs> <requested-runtime-options> --json`
   Use the full registered name and required `key=value` inputs. Read the complete output, without `head` or `tail`. An artifact directory holds one attempt. If output was lost, recover that attempt's `trace.json` rather than repeating the call.

Stop on the first successful read that answers the observation. Report returned values as given, and state which claims the read cannot establish. Do not expand the question, infer missing fields or repeat a read to confirm it. If the request requires several observations, give each distinct call a fresh artifact directory.

For navigation, find a reusable opener with `mm-harness run --list --json` and check its entry conditions and cleanup. For planning only use `run --plan`, never a live `call`.
