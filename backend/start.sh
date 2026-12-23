#!/bin/sh
set -e

# 1. Start lightweight YouTube PO-Token sidecar (port 4416)
if command -v bgutil-pot >/dev/null 2>&1; then
  bgutil-pot server --host 127.0.0.1 --port 4416 >/dev/null 2>&1 &
fi

# 2. Auto-register free Cloudflare WARP & run userspace SOCKS5 proxy (127.0.0.1:40000)
mkdir -p /tmp/warp
if command -v wgcf >/dev/null 2>&1 && command -v wireproxy >/dev/null 2>&1; then
  (
    cd /tmp/warp
    if [ ! -f /tmp/warp/wgcf-profile.conf ]; then
      wgcf register --accept-tos >/dev/null 2>&1 || true
      wgcf generate >/dev/null 2>&1 || true
    fi
    if [ -f /tmp/warp/wgcf-profile.conf ]; then
      # Build clean wireproxy.conf from wgcf-profile.conf + local SOCKS5 listener
      grep -v "^AllowedIPs" /tmp/warp/wgcf-profile.conf > /tmp/warp/wireproxy.conf || cp /tmp/warp/wgcf-profile.conf /tmp/warp/wireproxy.conf
      printf "\n[Socks5]\nBindAddress = 127.0.0.1:40000\n" >> /tmp/warp/wireproxy.conf
      wireproxy -c /tmp/warp/wireproxy.conf >/dev/null 2>&1 &
    fi
  ) &
fi

sleep 2

# 3. Start zero-log single-worker FastAPI server
exec uvicorn main:app --host 0.0.0.0 --port "${PORT:-10000}" --workers 1 --no-access-log
