#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"
state="$(git rev-parse --git-path run-local)"
mkdir -p "$state"
state="$(cd "$state" && pwd)"
erpnext_url="http://127.0.0.1:8080"
erpnext_compose=(docker compose --project-name ispe-erpnext --file erpnext/compose.yaml)

running() {
  local pid
  [[ -f "$state/$1.pid" ]] || return 1
  read -r pid < "$state/$1.pid"
  [[ "$pid" =~ ^[1-9][0-9]*$ ]] && kill -0 -- "-$pid" 2>/dev/null
}

stop_service() {
  local pid
  if running "$1"; then
    read -r pid < "$state/$1.pid"
    kill -TERM -- "-$pid"
    for ((attempt = 0; attempt < 50; attempt++)); do
      running "$1" || break
      sleep 0.1
    done
    if running "$1"; then
      printf '%s is still stopping. Try again shortly.\n' "$1" >&2
      return 1
    fi
    printf 'Stopped %s.\n' "$1"
  fi
  rm -f "$state/$1.pid"
}

case "${1:-start}" in
  stop)
    result=0
    stop_service web || result=1
    stop_service sim || result=1
    "${erpnext_compose[@]}" stop || result=1
    exit "$result"
    ;;
  start) ;;
  *) printf 'Usage: %s [start|stop]\n' "$0" >&2; exit 2 ;;
esac

check_port() {
  if ! running "$1" && lsof -nP -iTCP:"$2" -sTCP:LISTEN >/dev/null 2>&1; then
    printf 'Port %s is already in use.\n' "$2" >&2
    exit 1
  fi
}

start_service() {
  local name="$1" directory="$2"
  shift 2
  if running "$name"; then
    return
  fi
  (cd "$directory" && exec nohup "$@" </dev/null >"$state/$name.log" 2>&1) &
  printf '%s\n' "$!" > "$state/$name.pid"
}

check_port web 3000
check_port sim 8765

if [[ ! -x simulation/web/node_modules/.bin/next ]]; then
  npm ci --prefix simulation/web
fi
if [[ ! -d simulation/sim/assets/yumi_src/.git ]]; then
  git clone https://github.com/OrebroUniversity/yumi.git simulation/sim/assets/yumi_src
  git -C simulation/sim/assets/yumi_src checkout fb7f57d
fi
if ! simulation/sim/.venv/bin/python -c 'import mujoco, websockets, numpy, PIL' 2>/dev/null; then
  (cd simulation/sim && python3.12 -m venv .venv && .venv/bin/python -m pip install mujoco websockets numpy pillow)
fi

docker info >/dev/null 2>&1 || {
  printf 'Start Docker Desktop before running the local stack.\n' >&2
  exit 1
}
"${erpnext_compose[@]}" up -d
printf 'Waiting for ERPNext to initialize.\n'
site_container="$("${erpnext_compose[@]}" ps -aq create-site)"
if [[ -z "$site_container" || "$(docker wait "$site_container")" != 0 ]]; then
  "${erpnext_compose[@]}" logs --tail 30 create-site >&2
  exit 1
fi
for ((attempt = 0; attempt < 180; attempt++)); do
  if curl -fsS --max-time 3 "$erpnext_url/api/method/ping" >/dev/null 2>&1; then
    break
  fi
  sleep 2
done
if ((attempt == 180)); then
  printf 'ERPNext did not become ready. Check Docker Compose logs for ispe-erpnext.\n' >&2
  exit 1
fi

simulation/sim/.venv/bin/python erpnext/erpnext_bridge.py "$erpnext_url"

# Give each service a process group so stop also reaches its child processes.
set -m
start_service sim simulation/sim env ISPE_ERPNEXT_URL="$erpnext_url" PYTHONPATH="$PWD/erpnext${PYTHONPATH:+:$PYTHONPATH}" .venv/bin/python -u server.py
start_service web simulation/web node_modules/.bin/next dev --hostname 127.0.0.1 --port 3000

for ((attempt = 0; attempt < 60; attempt++)); do
  if ! running web || ! running sim; then
    break
  fi
  if lsof -nP -iTCP:8765 -sTCP:LISTEN >/dev/null 2>&1 &&
     curl -fsS --max-time 2 http://127.0.0.1:3000/ >/dev/null 2>&1; then
    printf 'Web: http://127.0.0.1:3000\nSimulation: ws://127.0.0.1:8765\nERPNext: %s\n' "$erpnext_url"
    exit 0
  fi
  sleep 1
done

printf 'Startup failed. See %s/web.log and %s/sim.log.\n' "$state" "$state" >&2
exit 1
