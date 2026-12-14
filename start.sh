#!/usr/bin/env bash
#
# Starts Ink6128 locally.
#
#   ./start.sh            development server with hot reload
#   ./start.sh --prod     optimised build served as it is on GitHub Pages
#   ./start.sh --port 8080
#   ./start.sh --no-open  do not open the browser
#
set -euo pipefail
cd "$(dirname "$0")"

MIN_NODE_MAJOR=22 # as package.json's engines and CI
mode=dev
port=5173
open_browser=true

usage() {
  sed -n '3,8p' "$0" | sed 's/^# \{0,1\}//'
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --prod) mode=prod ;;
    --port)
      [[ $# -ge 2 ]] || { echo "error: --port needs a value" >&2; exit 2; }
      port="$2"
      shift
      ;;
    --no-open) open_browser=false ;;
    -h | --help) usage; exit 0 ;;
    *) echo "error: unknown option '$1'" >&2; usage >&2; exit 2 ;;
  esac
  shift
done

if ! command -v node >/dev/null 2>&1; then
  echo "error: Node.js is not installed. Install Node.js ${MIN_NODE_MAJOR}+ from https://nodejs.org" >&2
  exit 1
fi
node_major="$(node -p 'process.versions.node.split(".")[0]')"
if (( node_major < MIN_NODE_MAJOR )); then
  echo "error: Node.js ${MIN_NODE_MAJOR}+ is required (found $(node -v))" >&2
  exit 1
fi

# Install dependencies on first run, or when package-lock.json changed since.
if [[ ! -d node_modules || package-lock.json -nt node_modules/.package-lock.json ]]; then
  echo "→ Installing dependencies…"
  npm ci
fi

vite_args=(--port "$port" --strictPort)
[[ "$open_browser" == true ]] && vite_args+=(--open)

if [[ "$mode" == prod ]]; then
  echo "→ Building…"
  npm run build
  echo "→ Ink6128 (production build) on http://localhost:${port}"
  exec npx vite preview "${vite_args[@]}"
fi

# "npm run dev" checks the ROMs and builds the discs first (predev script).
echo "→ Ink6128 on http://localhost:${port}"
exec npm run dev -- "${vite_args[@]}"
