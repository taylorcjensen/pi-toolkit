#!/usr/bin/env bash
set -euo pipefail

here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
work="$HOME/.dotfiles/tools/photo-restoration"
mkdir -p "$work"
command -v ffmpeg >/dev/null || { echo 'Install FFmpeg before setting up photo restoration.' >&2; exit 1; }
if [[ ! -x "$work/venv/bin/python" ]]; then
    uv venv --no-python-downloads --python 3.12 "$work/venv"
fi
uv pip install --python "$work/venv/bin/python" --no-build --exclude-newer '7 days' \
    -r "$here/photo-restoration-requirements.txt"

"$work/venv/bin/python" - "$here/photo-restoration-models.json" <<'PY'
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

cache = Path.home() / '.cache/event-photo-restoration'
cache.mkdir(parents=True, exist_ok=True)


def matches(path, expected):
    if not path.is_file():
        return False
    with path.open('rb') as data:
        return hashlib.file_digest(data, 'sha256').hexdigest() == expected


for model in json.loads(Path(sys.argv[1]).read_text()).values():
    target = cache / model['filename']
    if not matches(target, model['sha256']):
        with tempfile.NamedTemporaryFile(prefix='.model-', dir=cache, delete=False) as pending:
            staged = Path(pending.name)
        try:
            subprocess.run(['curl', '--proto', '=https', '--proto-redir', '=https', '-fLSs',
                            '--retry', '2', '--max-time', '180', '-o', str(staged), model['url']], check=True)
            if not matches(staged, model['sha256']):
                raise SystemExit(f'Checkpoint verification failed: {target.name}')
            staged.replace(target)
        finally:
            staged.unlink(missing_ok=True)
    print(f'Verified {target}')
PY
