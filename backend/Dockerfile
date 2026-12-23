FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    DENO_INSTALL="/usr/local" \
    PATH="/usr/local/bin:${PATH}"

# Install FFmpeg (4K lossless muxing & 320kbps MP3), Node.js, unzip, curl
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    nodejs \
    ca-certificates \
    curl \
    unzip \
    && rm -rf /var/lib/apt/lists/*

# Install Deno JS runtime (required by yt-dlp 2026 for YouTube EJS challenge solving)
RUN curl -fsSL "https://github.com/denoland/deno/releases/latest/download/deno-x86_64-unknown-linux-gnu.zip" -o /tmp/deno.zip \
    && unzip -o /tmp/deno.zip -d /usr/local/bin \
    && chmod +x /usr/local/bin/deno \
    && rm -f /tmp/deno.zip || true

# Install standalone lightweight Rust bgutil-pot PO-Token server (~15MB RAM) for YouTube cloud-IP resilience
RUN curl -fsSL "https://github.com/jim60105/bgutil-ytdlp-pot-provider-rs/releases/latest/download/bgutil-pot-linux-x86_64" -o /usr/local/bin/bgutil-pot \
    && chmod +x /usr/local/bin/bgutil-pot || true

WORKDIR /app

COPY requirements.txt .
RUN pip install --upgrade pip && pip install -r requirements.txt

COPY main.py start.sh ./
RUN chmod +x /app/start.sh

# Run as non-root user for hardened container security
RUN useradd --create-home --shell /usr/sbin/nologin appuser && chown -R appuser:appuser /app
USER appuser

EXPOSE 10000

CMD ["/app/start.sh"]
