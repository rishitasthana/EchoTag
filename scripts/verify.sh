#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [ -x "$ROOT_DIR/verification/.venv/bin/python" ]; then
  exec "$ROOT_DIR/verification/.venv/bin/python" "$ROOT_DIR/scripts/verify.py" "$@"
elif [ -x "$ROOT_DIR/verification/.venv/Scripts/python.exe" ]; then
  exec "$ROOT_DIR/verification/.venv/Scripts/python.exe" "$ROOT_DIR/scripts/verify.py" "$@"
else
  exec python3 "$ROOT_DIR/scripts/verify.py" "$@"
fi
