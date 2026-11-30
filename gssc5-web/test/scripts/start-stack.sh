#!/usr/bin/env bash
# Start backend → public → members for Playwright (no concurrent prisma generate).
# Types/seed must already be done (`mise run //e2e:test` depends on them).
set -euo pipefail

# Package lives at gssc5-web/test (sister of apps); scripts/ → repo root is ../../..
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
cd "$ROOT"

# @angular/cli 22.2 exits 3 on Bun 1.3's reported Node v24.3.0 (needs >=22.22.3,
# >=24.15.0, or >=26). `bunx ng serve` hits that runtime when Bun's `node` shim
# leads PATH, which `bunx --bun playwright` does. mise.toml pins Node 22.
node_bin="$(mise which node)"
if [[ ! -x "$node_bin" ]]; then
  echo "e2e-stack: mise Node 22 is not executable (${node_bin:-missing})" >&2
  exit 1
fi
export PATH="$(dirname "$node_bin"):${PATH}"
echo "e2e-stack: ng serve on $("$node_bin" --version) ($node_bin)"

# Fail when our process exits. Do not keep polling until some other server
# occupies the port and makes the URL look healthy.
wait_for_listener() {
  local url="$1"
  local name="$2"
  local pid="$3"
  local i status
  for i in $(seq 1 240); do
    if ! kill -0 "$pid" 2>/dev/null; then
      status=0
      wait "$pid" || status=$?
      echo "e2e-stack: $name exited ($status) before listening at $url" >&2
      return 1
    fi
    if curl -sf "$url" >/dev/null; then
      if ! kill -0 "$pid" 2>/dev/null; then
        status=0
        wait "$pid" || status=$?
        echo "e2e-stack: $name exited ($status) before listening at $url" >&2
        return 1
      fi
      echo "e2e-stack: $name ready ($url)"
      return 0
    fi
    sleep 1
  done
  echo "e2e-stack: timed out waiting for $name at $url" >&2
  return 1
}

cleanup() {
  local pids
  pids="$(jobs -p 2>/dev/null || true)"
  if [[ -n "${pids}" ]]; then
    # shellcheck disable=SC2086
    kill ${pids} 2>/dev/null || true
  fi
}
trap cleanup EXIT

(
  cd gssc5-web/apps/backend
  exec bun run dev
) &
backend_pid=$!
wait_for_listener "http://127.0.0.1:3000/" "backend" "$backend_pid"

start_ng() {
  local name="$1"
  local app_dir="$2"
  local port="$3"
  (
    cd "$app_dir"
    # Angular disables the persistent cache when CI=true (Playwright sets it).
    unset CI
    exec "$node_bin" ./node_modules/@angular/cli/bin/ng.js serve --host 127.0.0.1 --port "$port"
  ) &
  wait_for_listener "http://127.0.0.1:${port}/" "$name" "$!"
}

start_ng "public" "gssc5-web/apps/public" 4200
start_ng "members" "gssc5-web/apps/members" 4201

wait
