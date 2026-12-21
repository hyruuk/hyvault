#!/usr/bin/env bash
# Start the vault app for daily use and open it in the browser.
#
#   app/scripts/serve.sh            # build, serve on http://localhost:8788, open the browser; Ctrl-C stops
#   app/scripts/serve.sh --log      # same, output appended to ~/.cache/vault-app.log (desktop entry)
#   app/scripts/serve.sh --stop     # stop a server started from the desktop entry
#   NO_BROWSER=1 PORT=8790 VAULT_REF=app-sandbox app/scripts/serve.sh
#
# Unlike `npm run dev`, nothing is rebuilt on change. If the app already runs
# on the port, the browser is just opened on it. The GitHub token comes from
# `gh auth token` and reaches wrangler through its environment only (never a
# file, never a command line).
set -euo pipefail
cd "$(dirname "$0")/.."

PORT="${PORT:-8788}"
VAULT_REPO="${VAULT_REPO:?Set VAULT_REPO to the private data repository (owner/repository)}"
VAULT_REF="${VAULT_REF:-main}"
URL="http://localhost:${PORT}"
PIDFILE="${XDG_CACHE_HOME:-$HOME/.cache}/vault-app.pid"

if [ "${1:-}" = "--log" ]; then
  LOG="${XDG_CACHE_HOME:-$HOME/.cache}/vault-app.log"
  mkdir -p "$(dirname "$LOG")"
  exec >>"$LOG" 2>&1
  printf '\n[vault] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')"
  shift
fi

say() { printf '[vault] %s\n' "$*"; }
open_browser() {
  [ -n "${NO_BROWSER:-}" ] && return 0
  if command -v xdg-open >/dev/null; then xdg-open "$URL" >/dev/null 2>&1 &
  elif command -v open >/dev/null; then open "$URL"
  else say "open $URL in your browser"; fi
}

if [ "${1:-}" = "--stop" ]; then
  if [ -f "$PIDFILE" ] && kill "$(cat "$PIDFILE")" 2>/dev/null; then
    say "stopped"
  else
    say "not running (no live process in $PIDFILE)"
  fi
  rm -f "$PIDFILE"
  exit 0
fi

# already running here? just open it
if curl -fsS -o /dev/null --max-time 2 "$URL/api/snapshot" 2>/dev/null; then
  say "already running on $URL"
  open_browser
  exit 0
fi

command -v node >/dev/null || { say "Node.js is missing (need 20 or later)."; exit 1; }
command -v gh >/dev/null || { say "The GitHub CLI (gh) is missing."; exit 1; }
if ! gh auth status >/dev/null 2>&1; then
  say "GitHub CLI not logged in: run 'gh auth login' once, then start again."
  exit 1
fi
if ! GITHUB_TOKEN="$(gh auth token 2>/dev/null)" || [ -z "$GITHUB_TOKEN" ]; then
  say "No GitHub token from 'gh auth token'."
  exit 1
fi

# dependencies: install when missing or older than the lock file
if [ ! -d node_modules ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
  say "installing dependencies…"
  npm ci --no-audit --no-fund --loglevel=error
fi

say "building…"
npx vite build --logLevel warn

say "starting on $URL (${VAULT_REPO}@${VAULT_REF})"
# polling: wrangler watches its folders, and inotify watchers run out on this laptop
GITHUB_TOKEN="$GITHUB_TOKEN" CHOKIDAR_USEPOLLING=1 npx wrangler pages dev dist \
  --port "$PORT" \
  --ip 127.0.0.1 --binding LOCAL_DEV=1 --binding "HYVAULT_AGENT=${HYVAULT_AGENT:-}" --binding "HYVAULT_TIMEZONE=${HYVAULT_TIMEZONE:-UTC}" \
  --binding "VAULT_REPO=${VAULT_REPO}" \
  --binding "VAULT_REF=${VAULT_REF}" \
  --show-interactive-dev-session=false &
SERVER=$!
unset GITHUB_TOKEN
mkdir -p "$(dirname "$PIDFILE")"
echo "$$" >"$PIDFILE"
# npx → wrangler → workerd: stop the whole tree
kill_tree() {
  local c
  for c in $(pgrep -P "$1" 2>/dev/null); do kill_tree "$c"; done
  kill "$1" 2>/dev/null || true
}
cleanup() {
  kill_tree "$SERVER"
  wait "$SERVER" 2>/dev/null || true
  rm -f "$PIDFILE"
  say "stopped"
}
trap cleanup EXIT
trap 'exit 0' INT TERM

# wait until the app answers (wrangler takes a few seconds)
for _ in $(seq 1 90); do
  if curl -fsS -o /dev/null --max-time 2 "$URL/"; then
    say "ready: $URL"
    open_browser
    break
  fi
  kill -0 "$SERVER" 2>/dev/null || { say "the server stopped while starting (see the lines above)"; exit 1; }
  sleep 1
done

wait "$SERVER"
