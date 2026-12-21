#!/usr/bin/env bash
# Local start (stage 1): build the front end in watch mode and serve it with
# the Pages Functions through `wrangler pages dev` on http://localhost:8788.
#
# The GitHub token comes from `gh auth token` and reaches wrangler through its
# environment (wrangler.toml declares GITHUB_TOKEN as a required secret, so
# wrangler reads only that variable). It is never written to a file and never
# appears on a command line.
#
#   npm run dev                          # reads and writes example/private-data@main
#   VAULT_REF=app-sandbox npm run dev    # another branch, e.g. to try things
#   PORT=8790 npm run dev
set -euo pipefail
cd "$(dirname "$0")/.."

PORT="${PORT:-8788}"
VAULT_REPO="${VAULT_REPO:?Set VAULT_REPO to the private data repository (owner/repository)}"
VAULT_REF="${VAULT_REF:-main}"

if ! GITHUB_TOKEN="$(gh auth token 2>/dev/null)" || [ -z "$GITHUB_TOKEN" ]; then
  echo "No GitHub token: run 'gh auth login' first." >&2
  exit 1
fi

[ -d node_modules ] || npm install

# first build, so wrangler has something to serve
npx vite build --logLevel warn

# rebuild on change (polling, see scripts/watch.mjs)
node scripts/watch.mjs &
VITE_PID=$!
trap 'kill $VITE_PID 2>/dev/null || true' EXIT INT TERM

echo "vault app on http://localhost:${PORT}  (${VAULT_REPO}@${VAULT_REF})"
GITHUB_TOKEN="$GITHUB_TOKEN" CHOKIDAR_USEPOLLING=1 npx wrangler pages dev dist \
  --port "$PORT" \
  --ip 127.0.0.1 --binding LOCAL_DEV=1 --binding "HYVAULT_AGENT=${HYVAULT_AGENT:-}" --binding "HYVAULT_TIMEZONE=${HYVAULT_TIMEZONE:-UTC}" \
  --binding "VAULT_REPO=${VAULT_REPO}" \
  --binding "VAULT_REF=${VAULT_REF}" \
  --show-interactive-dev-session=false
