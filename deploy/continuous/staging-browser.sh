#!/usr/bin/env bash
set -euo pipefail
umask 077

fail() { printf '%s\n' "$*" >&2; exit 1; }

usage() {
  cat <<'USAGE'
Usage: staging-browser.sh --output DIRECTORY [--checkout DIRECTORY] [--browsers DIRECTORY] [--port-base PORT]

Run the authenticated Tadazz editor promotion and rollback test on development-server.
The checkout defaults to this script's repository. The browser cache defaults to
DIRECTORY/browsers, and the five loopback ports default to 39650 through 39654.
USAGE
}

base=$(realpath -- "$(dirname -- "${BASH_SOURCE[0]}")/../..")
stage=
browser_path=${PLAYWRIGHT_BROWSERS_PATH:-}
port_base=39650
while (( $# )); do
  case $1 in
    --help|-h) usage; exit ;;
    --checkout|--output|--browsers|--port-base)
      (( $# >= 2 )) || fail "Missing value for $1"
      case $1 in
        --checkout) base=$2 ;;
        --output) stage=$2 ;;
        --browsers) browser_path=$2 ;;
        --port-base) port_base=$2 ;;
      esac
      shift 2
      ;;
    *) fail "Unknown option $1" ;;
  esac
done

[[ "$(hostname)" == development-server ]] || fail 'Run browser QA on development-server.'
[[ -n $stage ]] || fail 'Set --output to a private directory outside the checkout.'
[[ $port_base =~ ^[1-9][0-9]{3,4}$ ]] && (( port_base >= 1024 && port_base <= 65531 )) \
  || fail '--port-base must leave five consecutive ports in the range 1024–65535.'
base=$(realpath -- "$base")
[[ "$(git -C "$base" rev-parse --show-toplevel)" == "$base" ]] || fail 'Use the Tadazz repository root as --checkout.'
base_revision=$(git -C "$base" rev-parse HEAD)
stage=$(realpath -m -- "$stage")
case "$stage" in "$base"|"$base"/*) fail 'Keep QA artifacts outside the checkout.' ;; esac
mkdir -p -m 0700 -- "$stage"
stage_mode=$(stat -c %a -- "$stage")
[[ "$(stat -c %u -- "$stage")" == "$EUID" ]] && (( (8#$stage_mode & 077) == 0 )) \
  || fail 'The output directory must be owned by the test runner and private.'
browser_path=${browser_path:-"$stage/browsers"}
[[ -d $browser_path ]] || fail "Install the Playwright Chromium headless shell into $browser_path."
export PLAYWRIGHT_BROWSERS_PATH="$(realpath -- "$browser_path")"

[[ -x "$base/packages/e2e/node_modules/.bin/playwright" \
  && -f "$base/packages/web/node_modules/vite/bin/vite.js" \
  && -d "$base/packages/socket/node_modules/tsx" ]] || fail 'Install the candidate workspace dependencies.'
for source in extensions/src/core extensions/src/presentation extensions/src/components \
  extensions/game-templates/office-plot-twist extensions/game-templates/staff-party \
  extensions/theme-packages/number-quest-original/1.2.0/theme \
  extensions/theme-packages/staff-party-original/1.0.0/theme; do
  [[ -d "$base/$source" ]] || fail "Materialize missing source $source."
done

gateway_port=$port_base blue_web=$((port_base + 1)) blue_socket=$((port_base + 2))
green_web=$((port_base + 3)) green_socket=$((port_base + 4))
origin="http://127.0.0.1:$gateway_port"
for port in "$gateway_port" "$blue_web" "$blue_socket" "$green_web" "$green_socket"; do
  [[ -z "$(ss -ltnH "sport = :$port")" ]] || fail "Port $port is occupied. Set a different --port-base."
done

run_dir=$(mktemp -d "$stage/run.XXXXXXXX")
printf 'isolated browser fixture %s\n' "$run_dir"
printf '%s\n' "$base_revision" >"$run_dir/checkout-head.txt"
(
  cd "$base"
  {
    git diff --name-only -z HEAD -- packages/socket packages/web extensions/src
    git ls-files --others --exclude-standard -z -- packages/socket packages/web extensions/src
    printf '%s\0' deploy/continuous/gateway.mjs deploy/continuous/release.py deploy/continuous/immutable-assets.mjs
  } | sort -zu | xargs -0 -r sha256sum
) >"$run_dir/source-sha256.txt"
sha256sum "$run_dir/source-sha256.txt"
mkdir -m 0700 "$run_dir/config" "$run_dir/config/quizz" "$run_dir/room-affinity"
cp -- "$base"/packages/e2e/fixtures/quizz/*.json "$run_dir/config/quizz/"
export CONFIG_PATH="$run_dir/config"
export TADAZZ_ACCOUNTS_ENABLED=false TADAZZ_ACTIVITY_ENABLED=false
secret() { node -p "require('node:crypto').randomBytes(32).toString('hex')"; }
export JWT_SECRET="$(secret)" MANAGER_PASSWORD="$(secret)" TADA_PILOT_SECRET="$(secret)"
export TADAZZ_ACTIVITY_OPERATOR_KEY="$(secret)"
export TADAZZ_RELEASE_KEY="$TADAZZ_ACTIVITY_OPERATOR_KEY"
export TADAZZ_BACKUP_HOST=fixture-backups.example.invalid
export TADAZZ_RELEASE_MAINTENANCE_DB="$run_dir/owner.sqlite"
export TADAZZ_RELEASE_ROOM_RESERVATIONS_DIR="$run_dir/room-affinity"
export SOCKET_HOST=127.0.0.1

blue_revision=$(printf 'staging-browser-blue %s\n' "$base_revision" | sha1sum | cut -d ' ' -f 1)
green_revision=$(printf 'staging-browser-green %s\n' "$base_revision" | sha1sum | cut -d ' ' -f 1)

pids=()
cleanup() {
  local pid
  for pid in "${pids[@]}"; do kill -TERM "$pid" 2>/dev/null || true; done
  for pid in "${pids[@]}"; do wait "$pid" 2>/dev/null || true; done
}
trap cleanup EXIT

ready() {
  local url=$1 pid=$2 log=$3
  for attempt in $(seq 1 60); do
    if curl -fsS --max-time 1 "$url" >/dev/null 2>&1; then return; fi
    if ! kill -0 "$pid" 2>/dev/null; then
      tail -30 "$log" >&2
      return 1
    fi
    sleep 1
  done
  printf 'staged service timed out: %s\n' "$url" >&2
  tail -30 "$log" >&2
  return 1
}

printf 'building real web editor from the combined checkout\n'
(cd "$base/packages/web" &&
  node --experimental-strip-types node_modules/vite/bin/vite.js build --outDir "$run_dir/dist") \
  >"$run_dir/build.log" 2>&1 || { tail -50 "$run_dir/build.log" >&2; exit 1; }

start_app() {
  local id=$1 revision=$2 role=$3 socket_port=$4 web_port=$5
  (
    cd "$base/packages/socket"
    exec env TADAZZ_RELEASE_GENERATION="$id" TADAZZ_RELEASE_REVISION="$revision" \
      TADAZZ_RELEASE_MAINTENANCE_ROLE="$role" TADAZZ_RELEASE_DRAIN_PATH="$run_dir/$id-drain.json" \
      SOCKET_PORT="$socket_port" \
      node --import tsx src/index.ts
  ) >"$run_dir/$id-socket.log" 2>&1 &
  pids+=("$!")
  ready "http://127.0.0.1:$socket_port/api/health" "$!" "$run_dir/$id-socket.log"
  (
    cd "$base/packages/web"
    exec env SOCKET_PORT="$socket_port" WEB_PORT="$web_port" \
      node --experimental-strip-types node_modules/vite/bin/vite.js preview \
      --host 127.0.0.1 --port "$web_port" --strictPort --outDir "$run_dir/dist"
  ) >"$run_dir/$id-web.log" 2>&1 &
  pids+=("$!")
  ready "http://127.0.0.1:$web_port/api/health" "$!" "$run_dir/$id-web.log"
}

start_app blue "$blue_revision" owner "$blue_socket" "$blue_web"
start_app green "$green_revision" follower "$green_socket" "$green_web"

node "$base/deploy/continuous/immutable-assets.mjs" "/assets=$run_dir/dist/assets" > "$run_dir/assets.json"
chmod 0600 -- "$run_dir/assets.json"
release="$base/deploy/continuous/release.py"
state="$run_dir/routing.json"
python3 "$release" initialize --state "$state" --slot blue --revision "$blue_revision" \
  --port "$blue_web" --assets "$run_dir/assets.json"
node "$base/deploy/continuous/gateway.mjs" --state "$state" --port "$gateway_port" >"$run_dir/gateway.log" 2>&1 &
pids+=("$!")
ready "$origin/api/health" "$!" "$run_dir/gateway.log"

node --input-type=module - "$run_dir" "$origin" "$blue_revision" "$green_revision" "$green_web" <<'JS'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
const [dir, origin, predecessor, revision, webPort] = process.argv.slice(2)
const login = await fetch(origin + '/api/auth/manager', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ password: process.env.MANAGER_PASSWORD }),
})
assert.equal(login.status, 200, 'real loopback manager login')
const session = await login.json()
assert.equal(session.role, 'manager')
const authenticated = await fetch(origin + '/api/extensions/quizzes/e2e-quizz', {
  headers: { Authorization: 'Bearer ' + session.token },
})
assert.equal(authenticated.status, 200, 'management API through gateway')
const json = (name, body) => writeFileSync(join(dir, name), JSON.stringify(body), { mode: 0o600 })
json('storage.json', {
  cookies: [], origins: [{ origin, localStorage: [{ name: 'token', value: session.token }] }],
})
json('promotion.json', {
  schemaVersion: 1, baseGeneration: 1, candidate: { id: 'green', revision, port: Number(webPort) },
  qualifiedRevisions: [predecessor],
  proofs: {
    roomContinuity: true, sessionContinuity: true, editorAndSiteDataCompatibility: true,
    compatibleSchema: true, inFlightRequests: true, immutableAssets: true, singletonBackgroundJobs: true,
    privateAndPhoneIngress: true,
  },
  privateIngress: {
    phone: 'room-aware-edge', sip: 'room-aware-edge', privateLookup: 'room-aware-edge',
    privateJoin: 'room-aware-edge', privateCreate: 'room-aware-edge',
  },
  immutableAssets: JSON.parse(readFileSync(join(dir, 'assets.json'), 'utf8')),
  offsiteBackup: {
    // Receipt for the isolated seed used by this local qualification fixture.
    location: 'ssh://fixture-backups.example.invalid/isolated-seed.json',
    sha256: createHash('sha256').update(readFileSync(join(dir, 'config/quizz/basic.json'))).digest('hex'),
    restoreVerified: true, baseGeneration: 1, revision: predecessor,
  },
})
console.log('real management API HTTP 200 with one staged manager login')
JS

node --input-type=module - "$base" "$run_dir" >"$run_dir/playwright.config.cjs" <<'JS'
import { join } from 'node:path'
const [checkout, runDirectory] = process.argv.slice(2)
const config = {
  testDir: join(checkout, 'extensions/src/site/tests/browser'),
  testMatch: 'continuous-release-editor.spec.ts',
  outputDir: join(runDirectory, 'test-results'),
  workers: 1,
  reporter: 'list',
  use: { browserName: 'chromium', locale: 'en-US', trace: 'retain-on-failure' },
}
process.stdout.write('module.exports = ' + JSON.stringify(config, null, 2) + '\n')
JS
export TADAZZ_RELEASE_E2E_ORIGIN="$origin"
export TADAZZ_RELEASE_E2E_EDITOR="/manager/quizz/e2e-quizz?lng=en"
export TADAZZ_RELEASE_E2E_SEED_TITLE="E2E Quizz"
export TADAZZ_RELEASE_E2E_STATE="$state"
export TADAZZ_RELEASE_E2E_RECEIPT="$run_dir/promotion.json"
export TADAZZ_RELEASE_E2E_STORAGE_STATE="$run_dir/storage.json"
cd "$base/packages/e2e"
node_modules/.bin/playwright test --config "$run_dir/playwright.config.cjs"
[[ "$(git -C "$base" rev-parse HEAD)" == "$base_revision" ]] || fail 'Checkout HEAD changed during browser QA.'
(cd "$base" && sha256sum --quiet -c "$run_dir/source-sha256.txt")
