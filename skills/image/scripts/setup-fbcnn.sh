#!/usr/bin/env bash
set -euo pipefail

here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
work="$HOME/.dotfiles/tools/fbcnn"
mkdir -p "$work"

verify() {
    printf '%s  %s\n' "$2" "$1" | shasum -a 256 -c --status
}

fetch() {
    local url=$1 dest=$2 sha=$3 staged="$2.download"
    if [[ -f "$dest" ]] && verify "$dest" "$sha"; then
        return
    fi
    if [[ ! -f "$staged" ]] || ! verify "$staged" "$sha"; then
        curl --proto '=https' -fL --retry 2 -o "$staged" "$url"
        if ! verify "$staged" "$sha"; then
            printf 'Checksum mismatch: %s\n' "$staged" >&2
            return 1
        fi
    fi
    mv -f -- "$staged" "$dest"
}

fetch https://raw.githubusercontent.com/jiaxi-jiang/FBCNN/54d1831927506b3247e2d4d245abb4f4dab1a1cd/models/network_fbcnn.py \
    "$work/network_fbcnn.py" e1afc1f6483d57b774365467393216508f29a708b576dc973bad41bae67e8d03
fetch https://github.com/jiaxi-jiang/FBCNN/releases/download/v1.0/fbcnn_color.pth \
    "$work/fbcnn_color.pth" 8b0e4ef23d59cf7ac934a342cb31a17619e4fa4a0b3374a9d78c5174312387e8

if [[ ! -x "$work/venv/bin/python" ]]; then
    uv venv --no-python-downloads --python 3.12 "$work/venv"
fi
uv pip install --python "$work/venv/bin/python" --no-build --exclude-newer '7 days' \
    -r "$here/fbcnn-requirements.txt"
