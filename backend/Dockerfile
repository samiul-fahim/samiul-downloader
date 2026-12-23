FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    DENO_INSTALL="/usr/local" \
    PATH="/usr/local/bin:${PATH}"

# Install FFmpeg (4K lossless muxing & 320kbps MP3), Node.js, unzip, curl, tar
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    nodejs \
    ca-certificates \
    curl \
    unzip \
    tar \
    && rm -rf /var/lib/apt/lists/*

# Install Deno JS runtime (yt-dlp YouTube EJS challenge solver)
RUN curl -fsSL "https://github.com/denoland/deno/releases/latest/download/deno-x86_64-unknown-linux-gnu.zip" -o /tmp/deno.zip \
    && unzip -o /tmp/deno.zip -d /usr/local/bin \
    && chmod +x /usr/local/bin/deno \
    && rm -f /tmp/deno.zip || true

# Install wgcf + wireproxy (100% userspace non-root Cloudflare WARP SOCKS5 proxy for YouTube cloud IP)
RUN curl -fsSL "https://github.com/ViRb3/wgcf/releases/download/v2.2.28/wgcf_2.2.28_linux_amd64" -o /usr/local/bin/wgcf \
    && chmod +x /usr/local/bin/wgcf || true

RUN curl -fsSL "https://github.com/pufferffish/wireproxy/releases/download/v1.0.9/wireproxy_linux_amd64.tar.gz" -o /tmp/wp.tar.gz \
    && tar -xzf /tmp/wp.tar.gz -C /usr/local/bin wireproxy \
    && chmod +x /usr/local/bin/wireproxy \
    && rm -f /tmp/wp.tar.gz || true

# Install lightweight Rust bgutil-pot PO-Token server
RUN curl -fsSL "https://github.com/jim60105/bgutil-ytdlp-pot-provider-rs/releases/latest/download/bgutil-pot-linux-x86_64" -o /usr/local/bin/bgutil-pot \
    && chmod +x /usr/local/bin/bgutil-pot || true

WORKDIR /app

COPY requirements.txt .
RUN pip install --upgrade pip && pip install -r requirements.txt

COPY main.py start.sh ./
RUN chmod +x /app/start.sh

# Run as non-root user (wireproxy works in pure userspace without NET_ADMIN!)
RUN useradd --create-home --shell /usr/sbin/nologin appuser && chown -R appuser:appuser /app
USER appuser

EXPOSE 10000

CMD ["/app/start.sh"]
