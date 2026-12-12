#!/usr/bin/env bash
set -euo pipefail

WEB_SEARCH_TOOL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# Standalone shell helpers cannot import the extension's TypeScript settings reader.
web_search_config="$(node -e '
const fs = require("node:fs"), path = require("node:path");
const dir = process.env.PI_CODING_AGENT_DIR || path.join(require("node:os").homedir(), ".pi", "agent");
const file = process.env.PI_TOOLKIT_CONFIG || path.join(dir, "pi-toolkit.json");
if (!path.isAbsolute(file)) throw new Error("Specify an absolute toolkit configuration path");
const options = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")).options?.["web-search"] : {};
const venv = typeof options?.venv === "string" ? options.venv : "";
console.log((options?.bootstrapPython === true ? "yes:" : "no:") + venv);
')"
WEB_SEARCH_VENV="${WEB_SEARCH_VENV:-${web_search_config#*:}}"
WEB_SEARCH_PYTHON=python3
if [[ "$WEB_SEARCH_VENV" == /* ]]; then
  WEB_SEARCH_PYTHON="$WEB_SEARCH_VENV/bin/python"
elif [[ -n "$WEB_SEARCH_VENV" ]]; then
  echo "Set WEB_SEARCH_VENV or web-search.venv to an absolute path" >&2
  exit 1
fi
export WEB_SEARCH_TOOL_DIR WEB_SEARCH_VENV WEB_SEARCH_PYTHON

ensure_web_search_python_dependencies() {
  local python_bin="$WEB_SEARCH_VENV/bin/python"
  if "$python_bin" -I - <<'PY' >/dev/null 2>&1
from scrapling import Fetcher
import youtube_transcript_api
PY
  then
    return
  fi

  uv pip install --python "$python_bin" 'scrapling[fetchers]' youtube-transcript-api
}

ensure_web_search_python_env() {
  if [[ -z "$WEB_SEARCH_VENV" || "$web_search_config" != yes:* ]]; then
    return
  fi
  if [[ ! -x "$WEB_SEARCH_VENV/bin/python" ]]; then
    uv venv "$WEB_SEARCH_VENV" --python 3.14
  fi

  ensure_web_search_python_dependencies
}

resolve_web_search_ca_bundle() {
  local candidates=(
    "${WEB_SEARCH_CA_BUNDLE:-}"
    "/opt/homebrew/etc/ca-certificates/cert.pem"
    "/usr/local/etc/ca-certificates/cert.pem"
    "/opt/homebrew/etc/openssl@3/cert.pem"
    "/usr/local/etc/openssl@3/cert.pem"
    "/etc/ssl/cert.pem"
    "/etc/ssl/certs/ca-certificates.crt"
  )
  local candidate

  for candidate in "${candidates[@]}"; do
    if [[ -n "$candidate" && -f "$candidate" ]]; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done

  "$WEB_SEARCH_PYTHON" -I - <<'PY'
try:
    import certifi
except Exception:
    raise SystemExit(0)

print(certifi.where())
PY
}

configure_web_search_ca_bundle() {
  local ca_bundle
  if ca_bundle="$(resolve_web_search_ca_bundle)" && [[ -n "$ca_bundle" ]]; then
    export CURL_CA_BUNDLE="$ca_bundle"
    export REQUESTS_CA_BUNDLE="$ca_bundle"
    export SSL_CERT_FILE="$ca_bundle"
  fi
}
