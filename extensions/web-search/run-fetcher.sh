#!/usr/bin/env bash
set -euo pipefail

script="$(node -p 'require("node:fs").realpathSync(process.argv[1])' "$0")"
source "$(dirname "$script")/python-env.sh"

ensure_web_search_python_env

# Force every Python/network stack in the fetcher to use the same CA bundle.
# This avoids stale certifi bundles inside the fetcher venv breaking parse/read URL fetching
# while still keeping a certifi fallback if no system bundle is available.
configure_web_search_ca_bundle

exec "$WEB_SEARCH_PYTHON" "$WEB_SEARCH_TOOL_DIR/fetcher.py" "$@"
