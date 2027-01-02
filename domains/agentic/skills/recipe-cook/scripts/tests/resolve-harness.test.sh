#!/usr/bin/env bash
set -euo pipefail

root="$(mktemp -d)"
root="$(cd "$root" && pwd -P)"
trap 'rm -rf "$root"' EXIT
skill="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
resolver="$skill/scripts/resolve-harness"
init="$skill/scripts/init-template"
# shellcheck source=../../../recipe-setup/scripts/harness-package-policy
source "$skill/../recipe-setup/scripts/harness-package-policy"
[[ "$HARNESS_RECOMMENDED_VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
test "$HARNESS_PACKAGE_SPEC" = "@deeeed/metamask-harness@$HARNESS_RECOMMENDED_VERSION"
real_node="$(command -v node)"
mkdir -p "$root/clean-bin"
ln -s "$real_node" "$root/clean-bin/node"
clean_path="$root/clean-bin:/usr/bin:/bin:/usr/sbin:/sbin"

current_version="7.4.2"
older_version="7.4.1"
newer_version="7.4.3"

make_harness() {
  local dir="$1"
  local version="${2:-$current_version}"
  mkdir -p "$dir/bin" "$dir/dist/engine/cli/harness" "$dir/adapters" "$dir/library"
  node - "$dir/package.json" "$HARNESS_PACKAGE_NAME" "$version" <<'NODE'
const fs = require('node:fs');
const [file, name, version] = process.argv.slice(2);
fs.writeFileSync(file, `${JSON.stringify({
  name,
  version,
  repository: { type: 'git', url: 'https://github.com/MetaMask/experimental-metamask-harness.git' },
})}\n`);
NODE
  cat > "$dir/bin/mm-harness" <<'SH'
#!/usr/bin/env bash
set -euo pipefail
package_root="$(cd "$(dirname "$0")/.." && pwd -P)"
current="$(node -p 'require(process.argv[1]).version' "$package_root/package.json")"
if [ "${1:-}" = "update" ]; then
  case "${FAKE_UPDATE_MODE:-ok}" in
    offline)
      printf '%s\n' "{\"schemaVersion\":1,\"command\":\"update\",\"status\":\"fail\",\"current\":\"$current\",\"error\":{\"code\":\"REGISTRY_UNREACHABLE\"}}"
      exit 3
      ;;
    invalid)
      printf '%s\n' 'not-json'
      exit 0
      ;;
  esac
  latest="${FAKE_LATEST_VERSION:-$current}"
  if [ "$latest" = "$current" ]; then
    printf '%s\n' "{\"schemaVersion\":1,\"command\":\"update\",\"current\":\"$current\",\"latest\":\"$latest\",\"updateAvailable\":false}"
    exit 0
  fi
  printf '%s\n' "{\"schemaVersion\":1,\"command\":\"update\",\"current\":\"$current\",\"latest\":\"$latest\",\"updateAvailable\":true}"
  exit 1
fi
if [ -n "${FAKE_HARNESS_LOG:-}" ]; then
  printf '%s\n' "$*" >> "$FAKE_HARNESS_LOG"
fi
if [ "${1:-}" = task ] && [ "${2:-}" = init ]; then
  init_dir="${3:?}"
  shift 3
  templates=""
  template_id=""
  mark_cmd="$0 checklist mark"
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --package-templates) templates="$2"; shift 2 ;;
      --template) template_id="$2"; shift 2 ;;
      --mark-command) mark_cmd="$2"; shift 2 ;;
      --json) shift ;;
      --*) shift 2 ;;
      *) shift ;;
    esac
  done
  source_template="$templates/$template_id.md"
  [ -f "$source_template" ] || exit 1
  mkdir -p "$init_dir/inputs"
  cp "$source_template" "$init_dir/CHECKLIST.md"
  printf '# task\n' > "$init_dir/TASK.md"
  printf '{"schemaVersion":1,"surface":"skill"}\n' > "$init_dir/inputs/handoff.json"
  # The caller's --mark-command decides how the marker reaches the harness.
  {
    printf '#!/usr/bin/env bash\nset -euo pipefail\n'
    printf 'DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"\n'
    printf 'exec ${FARMSLOT_MARK_CMD:-%s} "$DIR" "$@"\n' "$mark_cmd"
  } > "$init_dir/mark"
  chmod +x "$init_dir/mark"
  exit 0
fi
if [ "${1:-}" = execution-template ] && [ "${2:-}" = materialize ]; then
  output="${3:?}"
  shift 3
  templates=""
  template_id=""
  provenance=""
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --package-templates) templates="$2"; shift 2 ;;
      --id) template_id="$2"; shift 2 ;;
      --provenance) provenance="$2"; shift 2 ;;
      --flow|--platform|--domain|--package-id) shift 2 ;;
      --json) shift ;;
      *) shift ;;
    esac
  done
  source="$templates/$template_id.md"
  [ -f "$source" ] || exit 1
  mkdir -p "$(dirname "$output")" "$(dirname "$provenance")"
  cp "$source" "$output"
  node - "$source" "$template_id" "$provenance" <<'NODE'
const crypto = require('node:crypto');
const fs = require('node:fs');
const [source, id, destination] = process.argv.slice(2);
const text = fs.readFileSync(source);
const sha256 = crypto.createHash('sha256').update(text).digest('hex');
fs.writeFileSync(destination, `${JSON.stringify({
  schemaVersion: 1,
  selectionReason: 'explicit',
  executionTemplate: {
    id,
    sourceId: 'package:metamask-recipe-cook',
    flow: id.split('/')[0],
    platforms: ['*'],
    labels: [],
    relativePath: `${id}.md`,
    sha256,
    renderedSha256: sha256,
  },
}, null, 2)}\n`);
NODE
fi
SH
  chmod +x "$dir/bin/mm-harness"
  printf '%s\n' 'implementation-v1' > "$dir/library/implementation.js"
  printf '%s\n' 'export {};' > "$dir/dist/engine/cli/harness/index.js"
}

override="$root/override"
path_harness="$root/path-harness"
make_harness "$override" "$older_version"
make_harness "$path_harness" "$current_version"

# An explicit source override wins without a registry check. It records the
# exact package/tree and, for a checkout, revision plus working-tree identity.
override_task="$root/override-task"
mkdir -p "$override_task"
FAKE_UPDATE_MODE=offline FAKE_HARNESS_LOG="$root/unused.log" PATH="$path_harness/bin:$clean_path" MM_HARNESS_BIN="$override/bin/mm-harness" \
  "$resolver" "$override_task" > "$root/override.path"
test "$(cat "$root/override.path")" = "$(cd "$override/bin" && pwd)/mm-harness"
node -e '
  const j=require(process.argv[1]);
  if (j.package.name!==process.argv[2] || j.package.version!==process.argv[3]) process.exit(1);
  if (j.source.kind!=="MM_HARNESS_BIN" || !/^[a-f0-9]{64}$/.test(j.entrySha256) || !/^[a-f0-9]{64}$/.test(j.packageTreeSha256)) process.exit(1);
' "$override_task/artifacts/harness-provenance.json" "$HARNESS_PACKAGE_NAME" "$older_version"

# A recorded version only locks the task; the configured runtime wins on resume,
# with no warning when it meets the minimum.
old_pool="$root/old-pool"
new_pool="$root/new-pool"
make_harness "$old_pool" "$HARNESS_RECOMMENDED_VERSION"
make_harness "$new_pool" "99.0.0"
pool_task="$root/pool-task"
mkdir -p "$pool_task"
PATH="$clean_path" MM_HARNESS_BIN="$old_pool/bin/mm-harness" "$resolver" "$pool_task" >/dev/null
pool_receipt_before="$(shasum -a 256 "$pool_task/artifacts/harness-provenance.json" | awk '{print $1}')"
pool_resolved="$(PATH="$clean_path" MM_HARNESS_BIN="$new_pool/bin/mm-harness" "$resolver" "$pool_task" --verify-only 2>"$root/pool-warning")"
test "$pool_resolved" = "$new_pool/bin/mm-harness"
test ! -s "$root/pool-warning"
test "$pool_receipt_before" = "$(shasum -a 256 "$pool_task/artifacts/harness-provenance.json" | awk '{print $1}')"
# Normal resolution records the selected runtime; verification never rewrites the receipt.
PATH="$clean_path" MM_HARNESS_BIN="$new_pool/bin/mm-harness" "$resolver" "$pool_task" >/dev/null
node -e 'if(require(process.argv[1]).package.version!=="99.0.0")process.exit(1)' "$pool_task/artifacts/harness-provenance.json"

# Runtime verification returns the selected executable without rewriting provenance.
refreshed_task="$root/refreshed-return-task"
mkdir -p "$refreshed_task"
PATH="$clean_path" MM_HARNESS_BIN="$old_pool/bin/mm-harness" "$resolver" "$refreshed_task" >/dev/null
cp "$refreshed_task/artifacts/harness-provenance.json" "$root/standalone-receipt.json"
refreshed="$(PATH="$clean_path" MM_HARNESS_BIN="$new_pool/bin/mm-harness" node "$skill/scripts/verify-harness.mjs" "$refreshed_task" --runtime)"
test "$refreshed" = "$new_pool/bin/mm-harness"
cmp "$root/standalone-receipt.json" "$refreshed_task/artifacts/harness-provenance.json"
# A path-only change has the same read-only contract.
same_version="$root/same-version"
make_harness "$same_version" "$HARNESS_RECOMMENDED_VERSION"
same_resolved="$(PATH="$clean_path" MM_HARNESS_BIN="$same_version/bin/mm-harness" "$resolver" "$refreshed_task" --verify-only)"
test "$same_resolved" = "$same_version/bin/mm-harness"
cmp "$root/standalone-receipt.json" "$refreshed_task/artifacts/harness-provenance.json"

# A valid receipt is the task lock: it is reused before PATH/registry resolution,
# even when latest changes. Implementation drift invalidates and refreshes it.
receipt_before="$(shasum -a 256 "$override_task/artifacts/harness-provenance.json" | awk '{print $1}')"
FAKE_UPDATE_MODE=offline PATH="$clean_path" "$resolver" "$override_task" >/dev/null
receipt_after="$(shasum -a 256 "$override_task/artifacts/harness-provenance.json" | awk '{print $1}')"
test "$receipt_before" = "$receipt_after"
verified="$(FAKE_UPDATE_MODE=offline PATH="$clean_path" "$resolver" "$override_task" --verify-only)"
test "$verified" = "$(cd "$override/bin" && pwd)/mm-harness"
tree_before="$(node -p 'require(process.argv[1]).packageTreeSha256' "$override_task/artifacts/harness-provenance.json")"
entry_before="$(node -p 'require(process.argv[1]).entrySha256' "$override_task/artifacts/harness-provenance.json")"
# Runner session bookkeeping must not invalidate a frozen executable tree.
mkdir -p "$override/dist/.omc/state/sessions/test" "$override/dist/engine/.omx/state"
printf '%s\n' '{"lastTool":"build"}' > "$override/dist/.omc/state/sessions/test/tool.json"
printf '%s\n' '{"tick":1}' > "$override/dist/engine/.omx/state/run.json"
FAKE_UPDATE_MODE=offline PATH="$clean_path" "$resolver" "$override_task" --verify-only >/dev/null
printf '%s\n' '{"lastTool":"verify"}' > "$override/dist/.omc/state/sessions/test/tool.json"
FAKE_UPDATE_MODE=offline PATH="$clean_path" "$resolver" "$override_task" --verify-only >/dev/null
test "$receipt_before" = "$(shasum -a 256 "$override_task/artifacts/harness-provenance.json" | awk '{print $1}')"
# Unrelated added implementation remains part of the lock.
printf '%s\n' 'new implementation' > "$override/dist/new-code.js"
if FAKE_UPDATE_MODE=offline PATH="$clean_path" "$resolver" "$override_task" --verify-only > /dev/null 2>&1; then
  echo 'new implementation unexpectedly passed provenance verification' >&2
  exit 1
fi
rm "$override/dist/new-code.js"
printf '%s\n' '// validator drift' >> "$override/dist/engine/cli/harness/index.js"
set +e
validator_output="$(FAKE_UPDATE_MODE=offline PATH="$clean_path" "$resolver" "$override_task" --verify-only 2>&1)"
validator_status=$?
set -e
test "$validator_status" -eq 1
grep -q 'harness provenance is missing, stale, or invalid' <<< "$validator_output"
printf '%s\n' 'export {};' > "$override/dist/engine/cli/harness/index.js"
node - "$override_task/artifacts/harness-provenance.json" "$path_harness" "$override" <<'NODE'
const fs = require('node:fs');
const [receiptPath, wrongRoot, correctRoot] = process.argv.slice(2);
const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
receipt.source.packageRoot = wrongRoot;
fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`);
NODE
set +e
root_output="$(FAKE_UPDATE_MODE=offline PATH="$clean_path" "$resolver" "$override_task" --verify-only 2>&1)"
root_status=$?
set -e
test "$root_status" -eq 1
grep -q 'harness provenance is missing, stale, or invalid' <<< "$root_output"
node - "$override_task/artifacts/harness-provenance.json" "$override" <<'NODE'
const fs = require('node:fs');
const [receiptPath, correctRoot] = process.argv.slice(2);
const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
receipt.source.packageRoot = correctRoot;
fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`);
NODE
printf '%s\n' 'implementation-v2' > "$override/library/implementation.js"
set +e
verify_output="$(FAKE_UPDATE_MODE=offline PATH="$clean_path" "$resolver" "$override_task" --verify-only 2>&1)"
verify_status=$?
set -e
test "$verify_status" -eq 1
grep -q 'harness provenance is missing, stale, or invalid' <<< "$verify_output"
tree_output="$(FAKE_HARNESS_LOG="$root/unused.log" PATH="$clean_path" MM_HARNESS_BIN="$override/bin/mm-harness" \
  "$resolver" "$override_task" 2>&1)"
grep -q 'existing harness provenance is stale or invalid' <<< "$tree_output"
tree_after="$(node -p 'require(process.argv[1]).packageTreeSha256' "$override_task/artifacts/harness-provenance.json")"
entry_after="$(node -p 'require(process.argv[1]).entrySha256' "$override_task/artifacts/harness-provenance.json")"
test "$tree_before" != "$tree_after"
test "$entry_before" = "$entry_after"

checkout="$root/checkout"
make_harness "$checkout" "$older_version"
git -C "$checkout" init -q
git -C "$checkout" add .
git -C "$checkout" -c user.name=contract -c user.email=contract@example.invalid commit -qm initial
checkout_task="$checkout/temp/task"
mkdir -p "$checkout_task"
FAKE_HARNESS_LOG="$root/unused.log" PATH="$clean_path" MM_HARNESS_BIN="$checkout/bin/mm-harness" \
  "$resolver" "$checkout_task" >/dev/null
node -e '
  const j=require(process.argv[1]);
  if(!/^[a-f0-9]{40,64}$/.test(j.source.revision) || j.source.dirty!==false || !/^[a-f0-9]{64}$/.test(j.source.workingTreeSha256))process.exit(1);
' "$checkout_task/artifacts/harness-provenance.json"
checkout_work_before="$(node -p 'require(process.argv[1]).source.workingTreeSha256' "$checkout_task/artifacts/harness-provenance.json")"
checkout_reuse="$(FAKE_HARNESS_LOG="$root/unused.log" PATH="$clean_path" MM_HARNESS_BIN="$checkout/bin/mm-harness" \
  "$resolver" "$checkout_task" 2>&1)"
case "$checkout_reuse" in *'stale or invalid'*) exit 1 ;; esac
# Source-checkout provenance applies the same runner-state boundary as package hashing.
mkdir -p "$checkout/dist/.omc/state" "$checkout/.omx/state"
printf '%s\n' '{"tick":1}' > "$checkout/dist/.omc/state/run.json"
printf '%s\n' '{"tick":2}' > "$checkout/.omx/state/run.json"
FAKE_UPDATE_MODE=offline PATH="$clean_path" "$resolver" "$checkout_task" --verify-only >/dev/null
test "$checkout_work_before" = "$(node -p 'require(process.argv[1]).source.workingTreeSha256' "$checkout_task/artifacts/harness-provenance.json")"
printf '%s\n' 'dirty-checkout' >> "$checkout/library/implementation.js"
checkout_output="$(FAKE_HARNESS_LOG="$root/unused.log" PATH="$clean_path" MM_HARNESS_BIN="$checkout/bin/mm-harness" \
  "$resolver" "$checkout_task" 2>&1)"
grep -q 'existing harness provenance is stale or invalid' <<< "$checkout_output"
node -e 'if(require(process.argv[1]).source.dirty!==true)process.exit(1)' "$checkout_task/artifacts/harness-provenance.json"
checkout_work_after="$(node -p 'require(process.argv[1]).source.workingTreeSha256' "$checkout_task/artifacts/harness-provenance.json")"
test "$checkout_work_before" != "$checkout_work_after"

# An untracked nested Git repository directory inside a harness checkout is hashed
# by its HEAD commit instead of failing with EISDIR.
nested_repo="$checkout/nested-repo"
mkdir -p "$nested_repo"
git -C "$nested_repo" init -q
printf '%s\n' 'nested-v1' > "$nested_repo/file.txt"
git -C "$nested_repo" add .
git -C "$nested_repo" -c user.name=contract -c user.email=contract@example.invalid commit -qm nested-v1
nested_task="$root/nested-checkout-task"
mkdir -p "$nested_task"
PATH="$clean_path" MM_HARNESS_BIN="$checkout/bin/mm-harness" \
  "$resolver" "$nested_task" >/dev/null
nested_work_before="$(node -p 'require(process.argv[1]).source.workingTreeSha256' "$nested_task/artifacts/harness-provenance.json")"
test -n "$nested_work_before"
PATH="$clean_path" "$resolver" "$nested_task" --verify-only >/dev/null
printf '%s\n' 'nested-v2' > "$nested_repo/file.txt"
git -C "$nested_repo" add .
git -C "$nested_repo" -c user.name=contract -c user.email=contract@example.invalid commit -qm nested-v2
set +e
nested_verify_output="$(PATH="$clean_path" "$resolver" "$nested_task" --verify-only 2>&1)"
nested_verify_status=$?
set -e
test "$nested_verify_status" -eq 1
grep -q 'harness provenance is missing, stale, or invalid' <<< "$nested_verify_output"
PATH="$clean_path" MM_HARNESS_BIN="$checkout/bin/mm-harness" \
  "$resolver" "$nested_task" >/dev/null 2>&1
nested_work_after="$(node -p 'require(process.argv[1]).source.workingTreeSha256' "$nested_task/artifacts/harness-provenance.json")"
test "$nested_work_before" != "$nested_work_after"


# PATH harness is accepted and recorded directly, regardless of what update --check
# would return. The update command must never be invoked.
for scenario in stale offline invalid; do
  scenario_task="$root/$scenario-task"
  mkdir -p "$scenario_task"
  scenario_log="$root/$scenario-invoke.log"
  case "$scenario" in
    stale)
      scenario_resolved="$(FAKE_HARNESS_LOG="$scenario_log" FAKE_LATEST_VERSION="$newer_version" \
        PATH="$path_harness/bin:$clean_path" "$resolver" "$scenario_task")"
      ;;
    offline)
      scenario_resolved="$(FAKE_HARNESS_LOG="$scenario_log" FAKE_UPDATE_MODE=offline \
        PATH="$path_harness/bin:$clean_path" "$resolver" "$scenario_task")"
      ;;
    invalid)
      scenario_resolved="$(FAKE_HARNESS_LOG="$scenario_log" FAKE_UPDATE_MODE=invalid \
        PATH="$path_harness/bin:$clean_path" "$resolver" "$scenario_task")"
      ;;
  esac
  test "$scenario_resolved" = "$(cd "$path_harness/bin" && pwd)/mm-harness"
  node -e '
    const j=require(process.argv[1]);
    if (j.source.kind!=="PATH") process.exit(1);
  ' "$scenario_task/artifacts/harness-provenance.json"
  test ! -e "$scenario_task/.mm-harness"
  if [ -f "$scenario_log" ]; then
    grep -q '^update' "$scenario_log" && { echo "resolve-harness: $scenario: update was unexpectedly invoked" >&2; exit 1; } || true
  fi
  # A second run reuses the receipt without calling update.
  second_log="$root/$scenario-second.log"
  FAKE_HARNESS_LOG="$second_log" PATH="$path_harness/bin:$clean_path" \
    "$resolver" "$scenario_task" >/dev/null
  if [ -f "$second_log" ]; then
    grep -q '^update' "$second_log" && { echo "resolve-harness: $scenario second-run: update was unexpectedly invoked" >&2; exit 1; } || true
  fi
  FAKE_HARNESS_LOG="$root/$scenario-verify.log" PATH="$path_harness/bin:$clean_path" \
    "$resolver" "$scenario_task" --verify-only >/dev/null
done

# A genuinely clean PATH never installs silently and accepts one-character input.
missing_task="$root/missing-task"
mkdir -p "$missing_task"
set +e
missing_output="$(PATH="$clean_path" "$resolver" "$missing_task" 2>&1)"
missing_status=$?
set -e
test "$missing_status" -eq 1
grep -Fq "1. Install $HARNESS_PACKAGE_SPEC inside this task only, lock its exact resolution, and continue." <<< "$missing_output"
grep -q '^2\. Stop without installing\.$' <<< "$missing_output"
grep -q '^Reply with 1 or 2\.$' <<< "$missing_output"
test ! -e "$missing_task/artifacts/harness-provenance.json"

missing_init_task="$root/missing-init-task"
set +e
missing_init_output="$(PATH="$clean_path" "$init" --task-kind dev --platform core --slug missing --task-dir "$missing_init_task" --task-text 'Fix the "quoted" $thing; keep it' 2>&1)"
missing_init_status=$?
set -e
test "$missing_init_status" -eq 1
test ! -e "$missing_init_task/CHECKLIST.md"
test ! -e "$missing_init_task/artifacts/harness-provenance.json"
grep -q '^Reply with 1 or 2\.$' <<< "$missing_init_output"
grep -q 'scripts/init-template .*--harness-choice 1$' <<< "$missing_init_output"
# The printed recovery command re-creates the same TASK.md: task text survives with
# its quotes and shell metacharacters escaped.
recovery_cmd="$(grep 'scripts/init-template .*--harness-choice 1$' <<< "$missing_init_output")"
grep -q -- '--task-text' <<< "$recovery_cmd"
eval "recovery_args=(${recovery_cmd#*init-template })"
recovered_text=""
for ((i = 0; i < ${#recovery_args[@]}; i++)); do
  [ "${recovery_args[i]}" = "--task-text" ] && recovered_text="${recovery_args[i+1]}"
done
test "$recovered_text" = 'Fix the "quoted" $thing; keep it'

# Choice 1 requests the pinned package version and records npm's exact dependency
# and lockfile metadata. The receipt remains reusable after registry latest advances.
install_bin="$root/install-bin"
mkdir -p "$install_bin"
ln -s "$real_node" "$install_bin/node"
cat > "$install_bin/npm" <<'SH'
#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "$*" > "${FAKE_NPM_LOG:?}"
prefix=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    --prefix) prefix="$2"; shift 2 ;;
    *) shift ;;
  esac
done
[ -n "$prefix" ]
pkg="$prefix/node_modules/@deeeed/metamask-harness"
mkdir -p "$pkg/bin" "$pkg/dist/engine/cli/harness" "$pkg/adapters" "$pkg/library" "$prefix/node_modules/.bin"
node - "$pkg/package.json" "${FAKE_PACKAGE_VERSION:-$FAKE_INSTALL_VERSION}" <<'NODE'
const fs = require('node:fs');
const [file, version] = process.argv.slice(2);
fs.writeFileSync(file, `${JSON.stringify({name:'@deeeed/metamask-harness', version, repository:'https://github.com/MetaMask/experimental-metamask-harness.git'})}\n`);
NODE
cat > "$pkg/bin/mm-harness" <<'BIN'
#!/usr/bin/env bash
exit 0
BIN
chmod +x "$pkg/bin/mm-harness"
ln -s ../@deeeed/metamask-harness/bin/mm-harness "$prefix/node_modules/.bin/mm-harness"
printf '%s\n' 'export {};' > "$pkg/dist/engine/cli/harness/index.js"
node - "$prefix/package.json" "$prefix/package-lock.json" "$FAKE_INSTALL_VERSION" <<'NODE'
const fs = require('node:fs');
const [manifest, lockfile, version] = process.argv.slice(2);
fs.writeFileSync(manifest, `${JSON.stringify({private:true, dependencies:{'@deeeed/metamask-harness':version}})}\n`);
const entry = {
  version,
  resolved:`https://registry.npmjs.org/@deeeed/metamask-harness/-/metamask-harness-${version}.tgz`,
  integrity:'sha512-Y29udHJhY3QtaW50ZWdyaXR5',
};
let lock;
switch (process.env.FAKE_LOCK_MODE) {
  case 'v1':
    lock = {lockfileVersion:1, dependencies:{'@deeeed/metamask-harness':entry}};
    break;
  case 'mismatch':
    lock = {lockfileVersion:1, dependencies:{'@deeeed/metamask-harness':{...entry, version:'1.0.0'}}};
    break;
  case 'malformed':
    lock = {lockfileVersion:1, dependencies:{'@deeeed/metamask-harness':{version, resolved:entry.resolved}}};
    break;
  case 'bad-url':
    lock = {lockfileVersion:1, dependencies:{'@deeeed/metamask-harness':{...entry, resolved:'not-a-url'}}};
    break;
  default:
    lock = {packages:{
      '': {dependencies:{'@deeeed/metamask-harness':version}},
      '../../../../private/tmp/task/.mm-harness/node_modules/@deeeed/metamask-harness':entry,
    }};
}
fs.writeFileSync(lockfile, `${JSON.stringify(lock)}\n`);
NODE
SH
chmod +x "$install_bin/npm"

# A PATH candidate is accepted and recorded directly; no npm install is performed.
path_task="$root/path-task"
mkdir -p "$path_task"
path_log="$root/path-invoke.log"
path_resolved="$(FAKE_HARNESS_LOG="$path_log" PATH="$path_harness/bin:$install_bin:$clean_path" \
  "$resolver" "$path_task")"
test "$path_resolved" = "$(cd "$path_harness/bin" && pwd)/mm-harness"
node -e '
  const j=require(process.argv[1]);
  if(j.source.kind!=="PATH" || j.package.version!==process.argv[2])process.exit(1);
' "$path_task/artifacts/harness-provenance.json" "$current_version"
test ! -e "$path_task/.mm-harness"
if [ -f "$path_log" ]; then
  grep -q '^update' "$path_log" && { echo "resolve-harness: path-task: update was unexpectedly invoked" >&2; exit 1; } || true
fi

# An unusable explicit override must not silently select another harness.
wrong_override="$root/wrong-override"
make_harness "$wrong_override" "$older_version"
node -e 'const fs=require("fs"); const p=require(process.argv[1]); p.name="wrong-package"; fs.writeFileSync(process.argv[1], JSON.stringify(p))' "$wrong_override/package.json"
fallback_task="$root/fallback-task"
mkdir -p "$fallback_task"
set +e
PATH="$path_harness/bin:$install_bin:$clean_path" MM_HARNESS_BIN="$wrong_override/bin/mm-harness" \
  "$resolver" "$fallback_task" >/dev/null 2> "$root/wrong-override.err"
fallback_status=$?
set -e
test "$fallback_status" -eq 1
test ! -e "$fallback_task/artifacts/harness-provenance.json"
grep -q 'refused' "$root/wrong-override.err"

# A second run reuses the locked receipt; --verify-only passes on the PATH receipt.
path_receipt_before="$(shasum -a 256 "$path_task/artifacts/harness-provenance.json" | awk '{print $1}')"
PATH="$path_harness/bin:$clean_path" "$resolver" "$path_task" >/dev/null
test "$path_receipt_before" = "$(shasum -a 256 "$path_task/artifacts/harness-provenance.json" | awk '{print $1}')"
verified_path="$(PATH="$path_harness/bin:$clean_path" "$resolver" "$path_task" --verify-only)"
test "$verified_path" = "$path_resolved"

# An installation choice never replaces a newer harness already on PATH.
pinned_task="$root/pinned-over-path-task"
mkdir -p "$pinned_task"
FAKE_INSTALL_VERSION="$HARNESS_RECOMMENDED_VERSION" FAKE_NPM_LOG="$root/pinned-npm.log" FAKE_HARNESS_LOG="$root/unused.log" \
  PATH="$path_harness/bin:$install_bin:/usr/bin:/bin:/usr/sbin:/sbin" \
  "$resolver" "$pinned_task" --choice 1 > "$root/pinned.path"
test "$(cat "$root/pinned.path")" = "$path_harness/bin/mm-harness"
test ! -e "$root/pinned-npm.log"
node -e 'if(require(process.argv[1]).source.kind!=="PATH")process.exit(1)' \
  "$pinned_task/artifacts/harness-provenance.json"

# Below the minimum, a task-local install of the spec takes over.
below_minimum="$root/below-minimum"
make_harness "$below_minimum" "0.94.6"
below_task="$root/below-task"
mkdir -p "$below_task"
FAKE_INSTALL_VERSION="$HARNESS_RECOMMENDED_VERSION" FAKE_NPM_LOG="$root/below-npm.log" \
  PATH="$below_minimum/bin:$install_bin:/usr/bin:/bin:/usr/sbin:/sbin" \
  "$resolver" "$below_task" > "$root/below.path" 2> "$root/below.err"
case "$(cat "$root/below.path")" in "$below_task/.mm-harness/"*) ;; *) exit 1 ;; esac
grep -Fq -- "$HARNESS_PACKAGE_SPEC" "$root/below-npm.log"
! grep -q 'below the recommended version' "$root/below.err"
node -e 'if(require(process.argv[1]).source.kind!=="task-local-npm")process.exit(1)' \
  "$below_task/artifacts/harness-provenance.json"

# Without npm it still runs, with a warning that names the upgrade command.
below_warning="mm-harness 0.94.6 is below the recommended version $HARNESS_RECOMMENDED_VERSION; upgrade with: npm i -g '$HARNESS_PACKAGE_SPEC'"
no_npm_task="$root/below-no-npm-task"
mkdir -p "$no_npm_task"
no_npm_resolved="$(PATH="$below_minimum/bin:$clean_path" "$resolver" "$no_npm_task" 2> "$root/no-npm.err")"
test "$no_npm_resolved" = "$below_minimum/bin/mm-harness"
grep -Fq "$below_warning" "$root/no-npm.err"
node -e 'if(require(process.argv[1]).source.kind!=="PATH")process.exit(1)' \
  "$no_npm_task/artifacts/harness-provenance.json"

# So does a failed install.
failing_bin="$root/failing-npm-bin"
mkdir -p "$failing_bin"
ln -s "$real_node" "$failing_bin/node"
printf '#!/bin/sh\necho "npm ERR! registry unreachable" >&2\nexit 1\n' > "$failing_bin/npm"
chmod +x "$failing_bin/npm"
failed_install_task="$root/below-failed-install-task"
mkdir -p "$failed_install_task"
failed_resolved="$(PATH="$below_minimum/bin:$failing_bin:/usr/bin:/bin:/usr/sbin:/sbin" "$resolver" "$failed_install_task" 2> "$root/failed-install.err")"
test "$failed_resolved" = "$below_minimum/bin/mm-harness"
grep -Fq "$below_warning" "$root/failed-install.err"

# An explicit override below the recommended version is used and never replaced, even with npm available.
override_below_task="$root/override-below-task"
mkdir -p "$override_below_task"
override_below="$(FAKE_INSTALL_VERSION="$HARNESS_RECOMMENDED_VERSION" FAKE_NPM_LOG="$root/override-below-npm.log" \
  PATH="$install_bin:$clean_path" MM_HARNESS_BIN="$below_minimum/bin/mm-harness" \
  "$resolver" "$override_below_task" 2> "$root/override-below.err")"
test "$override_below" = "$below_minimum/bin/mm-harness"
grep -Fq "$below_warning" "$root/override-below.err"
test ! -e "$root/override-below-npm.log"
test ! -e "$override_below_task/.mm-harness"
node -e 'if(require(process.argv[1]).source.kind!=="MM_HARNESS_BIN")process.exit(1)' \
  "$override_below_task/artifacts/harness-provenance.json"

# A changed override on resume keeps that contract.
override_resume="$root/override-resume"
make_harness "$override_resume" "0.94.5"
FAKE_INSTALL_VERSION="$HARNESS_RECOMMENDED_VERSION" FAKE_NPM_LOG="$root/override-resume-npm.log" \
  PATH="$install_bin:$clean_path" MM_HARNESS_BIN="$override_resume/bin/mm-harness" \
  "$resolver" "$override_below_task" > "$root/override-resume.path" 2> "$root/override-resume.err"
test "$(cat "$root/override-resume.path")" = "$override_resume/bin/mm-harness"
grep -q 'mm-harness 0.94.5 is below the recommended version' "$root/override-resume.err"
test ! -e "$root/override-resume-npm.log"

# A task keeps what it locked, even below the recommended version: no install, no warning.
locked_before="$(shasum -a 256 "$no_npm_task/artifacts/harness-provenance.json" | awk '{print $1}')"
FAKE_INSTALL_VERSION="$HARNESS_RECOMMENDED_VERSION" FAKE_NPM_LOG="$root/locked-npm.log" \
  PATH="$below_minimum/bin:$install_bin:$clean_path" "$resolver" "$no_npm_task" >/dev/null 2> "$root/locked.err"
test "$locked_before" = "$(shasum -a 256 "$no_npm_task/artifacts/harness-provenance.json" | awk '{print $1}')"
test ! -e "$root/locked-npm.log"
test ! -s "$root/locked.err"

# At or above the minimum: used as is, with no install and no warning.
for version in "$HARNESS_RECOMMENDED_VERSION" "99.0.0"; do
  at_minimum="$root/at-minimum-$version"
  make_harness "$at_minimum" "$version"
  at_minimum_task="$root/at-minimum-task-$version"
  mkdir -p "$at_minimum_task"
  at_minimum_resolved="$(FAKE_INSTALL_VERSION="$HARNESS_RECOMMENDED_VERSION" FAKE_NPM_LOG="$root/at-minimum-npm.log" \
    PATH="$at_minimum/bin:$install_bin:$clean_path" "$resolver" "$at_minimum_task" 2> "$root/at-minimum.err")"
  test "$at_minimum_resolved" = "$at_minimum/bin/mm-harness"
  test ! -s "$root/at-minimum.err"
  test ! -e "$root/at-minimum-npm.log"
done

# A prerelease of the minimum is below it.
prerelease="$root/prerelease"
make_harness "$prerelease" "$HARNESS_RECOMMENDED_VERSION-rc.1"
prerelease_task="$root/prerelease-task"
mkdir -p "$prerelease_task"
PATH="$prerelease/bin:$clean_path" "$resolver" "$prerelease_task" >/dev/null 2> "$root/prerelease.err"
grep -q 'is below the recommended version' "$root/prerelease.err"

install_task="$root/install-task"
mkdir -p "$install_task"
FAKE_INSTALL_VERSION="$HARNESS_RECOMMENDED_VERSION" FAKE_NPM_LOG="$root/npm.log" PATH="$install_bin:/usr/bin:/bin:/usr/sbin:/sbin" \
  "$resolver" "$install_task" --choice 1 > "$root/installed.path"
case "$(cat "$root/installed.path")" in "$install_task/.mm-harness/"*) ;; *) exit 1 ;; esac
grep -Fq -- '--save-exact' "$root/npm.log"
grep -Fq -- '--package-lock=true' "$root/npm.log"
grep -Fq -- "$HARNESS_PACKAGE_SPEC" "$root/npm.log"
node -e '
  const j=require(process.argv[1]);
  if(j.package.version!==process.argv[2] || j.source.kind!=="task-local-npm")process.exit(1);
  if(j.source.requested!==process.argv[3] || j.source.integrity!=="sha512-Y29udHJhY3QtaW50ZWdyaXR5")process.exit(1);
  if(!j.source.registry.endsWith(`metamask-harness-${process.argv[2]}.tgz`))process.exit(1);
' "$install_task/artifacts/harness-provenance.json" "$HARNESS_RECOMMENDED_VERSION" "$HARNESS_PACKAGE_SPEC"
node -e '
  const manifest=require(process.argv[1]); const lock=require(process.argv[2]);
  if(manifest.dependencies[process.argv[3]]!==process.argv[4])process.exit(1);
  const entry=Object.entries(lock.packages).find(([key])=>key.endsWith("node_modules/"+process.argv[3]));
  if(entry?.[1].version!==process.argv[4])process.exit(1);
' "$install_task/.mm-harness/package.json" "$install_task/.mm-harness/package-lock.json" "$HARNESS_PACKAGE_NAME" "$HARNESS_RECOMMENDED_VERSION"
installed_receipt_before="$(shasum -a 256 "$install_task/artifacts/harness-provenance.json" | awk '{print $1}')"
PATH="$clean_path" "$resolver" "$install_task" >/dev/null
installed_receipt_after="$(shasum -a 256 "$install_task/artifacts/harness-provenance.json" | awk '{print $1}')"
test "$installed_receipt_before" = "$installed_receipt_after"

# Even consistent npm metadata cannot replace the reviewed exact release.
wrong_version_task="$root/wrong-version-task"
mkdir -p "$wrong_version_task"
set +e
wrong_version_output="$(FAKE_INSTALL_VERSION="$newer_version" FAKE_NPM_LOG="$root/npm-wrong-version.log" PATH="$install_bin:/usr/bin:/bin:/usr/sbin:/sbin" \
  "$resolver" "$wrong_version_task" --choice 1 2>&1)"
wrong_version_status=$?
set -e
test "$wrong_version_status" -eq 1
grep -Fq "must resolve exactly $HARNESS_PACKAGE_SPEC" <<< "$wrong_version_output"
test ! -e "$wrong_version_task/artifacts/harness-provenance.json"

# Exact lock metadata cannot hide a different installed package version.
wrong_package_task="$root/wrong-package-version-task"
mkdir -p "$wrong_package_task"
set +e
wrong_package_output="$(FAKE_INSTALL_VERSION="$HARNESS_RECOMMENDED_VERSION" FAKE_PACKAGE_VERSION="$newer_version" FAKE_NPM_LOG="$root/npm-wrong-package.log" PATH="$install_bin:/usr/bin:/bin:/usr/sbin:/sbin" \
  "$resolver" "$wrong_package_task" --choice 1 2>&1)"
wrong_package_status=$?
set -e
test "$wrong_package_status" -eq 1
grep -Fq "expected $HARNESS_PACKAGE_SPEC" <<< "$wrong_package_output"
test ! -e "$wrong_package_task/artifacts/harness-provenance.json"

# npm v6 package-lock v1 carries the same exact provenance under dependencies.
v1_task="$root/v1-install-task"
mkdir -p "$v1_task"
FAKE_INSTALL_VERSION="$HARNESS_RECOMMENDED_VERSION" FAKE_LOCK_MODE=v1 FAKE_NPM_LOG="$root/npm-v1.log" PATH="$install_bin:/usr/bin:/bin:/usr/sbin:/sbin" \
  "$resolver" "$v1_task" --choice 1 >/dev/null
node -e '
  const j=require(process.argv[1]);
  if(j.package.version!==process.argv[2] || j.source.kind!=="task-local-npm")process.exit(1);
  if(j.source.integrity!=="sha512-Y29udHJhY3QtaW50ZWdyaXR5" || !j.source.registry.endsWith(`metamask-harness-${process.argv[2]}.tgz`))process.exit(1);
' "$v1_task/artifacts/harness-provenance.json" "$HARNESS_RECOMMENDED_VERSION"

# Legacy metadata never weakens provenance: version mismatch or missing
# integrity fails after install and does not create a receipt.
for lock_mode in mismatch malformed bad-url; do
  rejected_task="$root/$lock_mode-install-task"
  mkdir -p "$rejected_task"
  set +e
  rejected_output="$(FAKE_INSTALL_VERSION="$HARNESS_RECOMMENDED_VERSION" FAKE_LOCK_MODE="$lock_mode" FAKE_NPM_LOG="$root/npm-$lock_mode.log" PATH="$install_bin:/usr/bin:/bin:/usr/sbin:/sbin" \
    "$resolver" "$rejected_task" --choice 1 2>&1)"
  rejected_status=$?
  set -e
  test "$rejected_status" -eq 1
  grep -q 'lacks exact version, resolved URL, or integrity' <<< "$rejected_output"
  test ! -e "$rejected_task/artifacts/harness-provenance.json"
done

# init-template and its marker use the same exact recorded executable after
# PATH/override disappear.
marker_task="$root/marker-task"
FAKE_HARNESS_LOG="$root/marker.log" PATH="$clean_path" MM_HARNESS_BIN="$override/bin/mm-harness" \
  "$init" --task-kind dev --platform core --slug marker --task-dir "$marker_task" >/dev/null
FAKE_HARNESS_LOG="$root/marker.log" PATH="$clean_path" "$marker_task/mark" start
grep -qx "checklist mark $marker_task start" "$root/marker.log"
grep -Fq '"$DIR/mm-harness" checklist mark' "$marker_task/mark"

# The marker routes through the task-local front door, so every mark re-verifies
# the recorded receipt: a tampered harness is refused instead of being run.
printf '%s\n' 'implementation-v3' > "$override/library/implementation.js"
set +e
tampered_mark_output="$(FAKE_HARNESS_LOG="$root/tampered-mark.log" PATH="$clean_path" "$marker_task/mark" 1 2>&1)"
tampered_mark_status=$?
set -e
test "$tampered_mark_status" -ne 0
grep -q 'harness provenance is missing, stale, or invalid' <<< "$tampered_mark_output"
test ! -e "$root/tampered-mark.log"

# Standalone MetaMask-scoped harness packages (@metamask/metamask-harness and
# @metamask/experimental-metamask-harness) bundle their validator engine under
# dist/engine/ and are accepted alongside @deeeed/metamask-harness, while
# tampering with dist/engine/ or runtime engine dependencies still invalidates
# verification.
mkdir -p "$root/scoped-parent"
for scoped_pkg in "@metamask/metamask-harness" "@metamask/experimental-metamask-harness"; do
  scoped_slug="${scoped_pkg##*/}"
  scoped_harness="$root/scoped-parent/scoped-$scoped_slug"
  mkdir -p "$scoped_harness/bin" "$scoped_harness/dist/engine/cli/harness" "$scoped_harness/adapters" "$scoped_harness/library" "$scoped_harness/node_modules/commander"
  printf '{"name":"%s","version":"0.100.0","bin":{"mm-harness":"bin/mm-harness"},"dependencies":{"commander":"^12.0.0"}}\n' "$scoped_pkg" > "$scoped_harness/package.json"
  printf '%s\n' '{"name":"commander","version":"12.0.0","main":"index.js"}' > "$scoped_harness/node_modules/commander/package.json"
  printf '%s\n' 'module.exports = { version: "12.0.0" };' > "$scoped_harness/node_modules/commander/index.js"
  printf '%s\n' '#!/usr/bin/env bash' 'exit 0' > "$scoped_harness/bin/mm-harness"
  chmod +x "$scoped_harness/bin/mm-harness"
  printf '%s\n' "import 'commander'; export function verifySelectedTask() {}" > "$scoped_harness/dist/engine/cli/harness/index.js"
  scoped_task="$root/scoped-task-$scoped_slug"
  mkdir -p "$scoped_task"
  scoped_resolved="$(PATH="$clean_path" MM_HARNESS_BIN="$scoped_harness/bin/mm-harness" "$resolver" "$scoped_task")"
  test "$scoped_resolved" = "$scoped_harness/bin/mm-harness"
  node -e '
    const j = require(process.argv[1]);
    if (j.package.name !== process.argv[2] || j.package.version !== "0.100.0") process.exit(1);
  ' "$scoped_task/artifacts/harness-provenance.json" "$scoped_pkg"
  test "$(PATH="$clean_path" "$resolver" "$scoped_task" --verify-only)" = "$scoped_harness/bin/mm-harness"
  test "$(PATH="$clean_path" node "$skill/scripts/verify-harness.mjs" "$scoped_task" --runtime)" = "$scoped_harness/bin/mm-harness"
  # Tampering with a runtime dependency loaded by dist/engine invalidates verification.
  printf '%s\n' '// dependency drift' >> "$scoped_harness/node_modules/commander/index.js"
  if PATH="$clean_path" "$resolver" "$scoped_task" --verify-only >/dev/null 2>&1; then
    echo "tampered standalone dependency ($scoped_pkg) unexpectedly passed provenance verification" >&2
    exit 1
  fi
  printf '%s\n' 'module.exports = { version: "12.0.0" };' > "$scoped_harness/node_modules/commander/index.js"
  test "$(PATH="$clean_path" "$resolver" "$scoped_task" --verify-only)" = "$scoped_harness/bin/mm-harness"
  # Tampering with the bundled engine invalidates provenance verification.
  printf '%s\n' '// bundled engine drift' >> "$scoped_harness/dist/engine/cli/harness/index.js"
  if PATH="$clean_path" "$resolver" "$scoped_task" --verify-only >/dev/null 2>&1; then
    echo "tampered standalone harness ($scoped_pkg) unexpectedly passed provenance verification" >&2
    exit 1
  fi
done
# An unbuilt standalone MetaMask-scoped package fails closed.
unbuilt_scoped="$root/scoped-parent/unbuilt-scoped"
mkdir -p "$unbuilt_scoped/bin" "$unbuilt_scoped/dist"
printf '%s\n' '{"name":"@metamask/experimental-metamask-harness","version":"0.100.0","bin":{"mm-harness":"bin/mm-harness"}}' > "$unbuilt_scoped/package.json"
printf '%s\n' '#!/usr/bin/env bash' 'exit 0' > "$unbuilt_scoped/bin/mm-harness"
chmod +x "$unbuilt_scoped/bin/mm-harness"
unbuilt_task="$root/unbuilt-task"
mkdir -p "$unbuilt_task"
if PATH="$clean_path" MM_HARNESS_BIN="$unbuilt_scoped/bin/mm-harness" "$resolver" "$unbuilt_task" >/dev/null 2>&1; then
  echo 'unbuilt standalone harness unexpectedly passed provenance verification' >&2
  exit 1
fi
test ! -e "$unbuilt_task/artifacts/harness-provenance.json"

echo 'resolve-harness: exact receipt reuse, explicit override, PATH recording, and task-local lock passed'
