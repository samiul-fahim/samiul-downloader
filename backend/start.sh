#!/bin/sh
set -e

# Start lightweight local YouTube PO-Token provider sidecar if installed
if command -v bgutil-pot >/dev/null 2>&1; then
  bgutil-pot server --host 127.0.0.1 --port 4416 >/dev/null 2>&1 &
  sleep 1
fi

# Start zero-log single-worker FastAPI server (fits cleanly in 512MB RAM)
exec uvicorn main:app --host 0.0.0.0 --port "${PORT:-10000}" --workers 1 --no-access-log
