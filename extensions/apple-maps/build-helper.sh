#!/bin/sh
set -eu

lock_path=$1
swiftc_path=$2
sdk_path=$3
source_path=$4
helper_path=$5
target=$6
protocol_version=$7

final_directory=$(dirname "$helper_path")
cache_root=$(dirname "$final_directory")
health_request="{\"protocolVersion\":${protocol_version},\"action\":\"health\"}"
temporary_directory=
active_child=

cleanup() {
  if [ -n "$temporary_directory" ]; then
    /bin/rm -rf "$temporary_directory"
  fi
}

terminate() {
  if [ -n "$active_child" ]; then
    kill -TERM "$active_child" 2>/dev/null || true
    wait "$active_child" 2>/dev/null || true
  fi
  exit 143
}

trap cleanup EXIT
trap terminate HUP INT TERM

exec 9>"$lock_path"
/usr/bin/lockf -s -t 240 9 &
active_child=$!
if wait "$active_child"; then
  active_child=
else
  status=$?
  active_child=
  printf '%s\n' 'Timed out waiting for the Apple Maps helper build lock' >&2
  exit "$status"
fi

helper_is_healthy() {
  [ -x "$helper_path" ] || return 1
  response=$(printf '%s' "$health_request" | "$helper_path" 2>/dev/null) || return 1
  case "$response" in
    *'"action":"health"'*'"ok":true'*'"protocolVersion":'"$protocol_version"*) return 0 ;;
    *) return 1 ;;
  esac
}

if helper_is_healthy; then
  exit 0
fi

temporary_directory=$(mktemp -d "$cache_root/.build.XXXXXX")
temporary_helper="$temporary_directory/apple-maps-helper"
"$swiftc_path" \
  -parse-as-library \
  -O \
  -framework MapKit \
  -target "$target" \
  -sdk "$sdk_path" \
  -o "$temporary_helper" \
  "$source_path" &
active_child=$!
if wait "$active_child"; then
  active_child=
else
  status=$?
  active_child=
  exit "$status"
fi
chmod 755 "$temporary_helper"

response=$(printf '%s' "$health_request" | "$temporary_helper" 2>/dev/null) || {
  printf '%s\n' 'Compiled Apple Maps helper failed its health check' >&2
  exit 1
}
case "$response" in
  *'"action":"health"'*'"ok":true'*'"protocolVersion":'"$protocol_version"*) ;;
  *)
    printf '%s\n' 'Compiled Apple Maps helper returned an incompatible protocol' >&2
    exit 1
    ;;
esac

/bin/rm -rf "$final_directory"
mv "$temporary_directory" "$final_directory"
temporary_directory=
