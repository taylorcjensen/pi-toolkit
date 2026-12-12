#!/usr/bin/env bash
# Watch the configured tiddler directory for .tid changes and reindex.
# Debounces: waits 2s of quiet before running reindex.
# Designed to run as a long-lived process under launchd.

set -euo pipefail

SCRIPT="$(python3 -I -c 'from pathlib import Path; import sys; print(Path(sys.argv[1]).resolve().with_name("notes-search.py"))' "${BASH_SOURCE[0]}")"
paths="$(python3 "$SCRIPT" --watch-paths)"
VENV_PYTHON="${paths%%$'\n'*}"
WATCH_DIR="${paths#*$'\n'}"

export TOKENIZERS_PARALLELISM=false

# Bail if venv doesn't exist yet (first run before pi has set it up)
if [[ ! -x "$VENV_PYTHON" ]]; then
    echo "notes-search venv not found, waiting..." >&2
    sleep 60
    exit 1  # launchd will restart us via KeepAlive
fi

echo "Watching $WATCH_DIR for .tid changes..."

fswatch \
    --recursive \
    --include '\.tid$' \
    --exclude '.*' \
    --latency 2 \
    "$WATCH_DIR" \
| while read -r _event; do
    # Drain any buffered events (fswatch may emit multiple lines at once)
    while read -r -t 1 _extra; do :; done
    echo "$(date '+%H:%M:%S') reindexing..."
    if ! "$VENV_PYTHON" "$SCRIPT" index; then
        echo "$(date '+%H:%M:%S') notes-search reindex failed" >&2
    fi
done
