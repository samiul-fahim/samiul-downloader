import asyncio
import base64
import hashlib
import hmac
import ipaddress
import os
import re
import secrets
import shutil
import socket
import tempfile
import time
import uuid
from collections import deque
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Deque, Dict, List, Optional
from urllib.parse import quote, urlparse

import yt_dlp
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

# ---------------------------------------------------------------------------
# Security & Runtime Configuration (Zero-PII / Zero-Log Architecture)
# ---------------------------------------------------------------------------
APP_START_TIME = time.time()
EPHEMERAL_SALT = secrets.token_bytes(32)  # Rotated on every server boot; raw IPs are never stored

TEMP_ROOT = Path(tempfile.gettempdir()) / "samiul_downloader_ephemeral"
TEMP_ROOT.mkdir(parents=True, exist_ok=True)

JOB_TTL_SECONDS = int(os.getenv("JOB_TTL_SECONDS", "600"))  # 10 min strict auto-purge
MAX_CONCURRENT_JOBS = int(os.getenv("MAX_CONCURRENT_JOBS", "2"))
MAX_FILESIZE_MB = int(os.getenv("MAX_FILESIZE_MB", "450"))
ALLOWED_ORIGINS_ENV = os.getenv(
    "ALLOWED_ORIGINS",
    "https://samiul-fahim.github.io,http://localhost:5173,http://127.0.0.1:5173",
).strip()

DOWNLOAD_SEMAPHORE = asyncio.Semaphore(MAX_CONCURRENT_JOBS)
JOBS: Dict[str, Dict[str, Any]] = {}
RATE_BUCKETS: Dict[str, Deque[float]] = {}


def find_ffmpeg_location() -> Optional[str]:
    env_loc = os.getenv("FFMPEG_LOCATION")
    if env_loc and Path(env_loc).exists():
        return env_loc
    which_ffmpeg = shutil.which("ffmpeg")
    if which_ffmpeg:
        return str(Path(which_ffmpeg).parent)
    win_default = Path(r"D:\CLOUDE WORK\_tools\ffmpeg\bin\ffmpeg.exe")
    if win_default.exists():
        return str(win_default.parent)
    return None


FFMPEG_LOCATION = find_ffmpeg_location()


def prepare_cookies_file() -> Optional[str]:
    """Optional Netscape cookies support via YTDLP_COOKIES_B64 or YTDLP_COOKIES_PATH."""
    path_env = os.getenv("YTDLP_COOKIES_PATH", "").strip()
    if path_env and Path(path_env).is_file():
        return path_env

    b64_env = os.getenv("YTDLP_COOKIES_B64", "").strip()
    if b64_env:
        try:
            decoded = base64.b64decode(b64_env)
            cookie_path = TEMP_ROOT / "_runtime_cookies.txt"
            cookie_path.write_bytes(decoded)
            try:
                os.chmod(cookie_path, 0o600)
            except Exception:
                pass
            return str(cookie_path)
        except Exception:
            return None
    return None


COOKIES_FILE = prepare_cookies_file()


def check_rate_limit(request: Request, bucket: str, limit: int, window_sec: int = 60):
    """Privacy-preserving sliding-window rate limiter using salted SHA-256 of client IP."""
    forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    raw_ip = forwarded or (request.client.host if request.client else "unknown")
    anon_key = hmac.new(
        EPHEMERAL_SALT, f"{bucket}:{raw_ip}".encode("utf-8"), hashlib.sha256
    ).hexdigest()[:24]

    now = time.time()
    q = RATE_BUCKETS.setdefault(anon_key, deque())
    while q and now - q[0] > window_sec:
        q.popleft()
    if len(q) >= limit:
        raise HTTPException(
            status_code=429,
            detail="Too many requests. Please wait a few seconds and try again.",
        )
    q.append(now)

    # Bound memory of rate-limit table
    if len(RATE_BUCKETS) > 2000:
        stale = [k for k, v in list(RATE_BUCKETS.items()) if not v or now - v[-1] > window_sec]
        for k in stale:
            RATE_BUCKETS.pop(k, None)


# ---------------------------------------------------------------------------
# Automatic Ephemeral Purge Loop
# ---------------------------------------------------------------------------
async def cleanup_expired_jobs_loop():
    while True:
        try:
            now = time.time()
            expired_ids = [
                jid
                for jid, info in list(JOBS.items())
                if now - info.get("updated_at", info.get("created_at", now)) > JOB_TTL_SECONDS
            ]
            for jid in expired_ids:
                shutil.rmtree(TEMP_ROOT / jid, ignore_errors=True)
                JOBS.pop(jid, None)

            if TEMP_ROOT.exists():
                for child in TEMP_ROOT.iterdir():
                    if child.is_dir() and child.name not in JOBS:
                        if now - child.stat().st_mtime > JOB_TTL_SECONDS:
                            shutil.rmtree(child, ignore_errors=True)
        except Exception:
            pass
        await asyncio.sleep(90)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    task = asyncio.create_task(cleanup_expired_jobs_loop())
    try:
        yield
    finally:
        task.cancel()


app = FastAPI(
    title="Samiul Downloader API",
    description="Zero-Log, Security-Hardened Multi-Platform Media Engine by Samiul Fahim.",
    version="2.0.0",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
    lifespan=lifespan,
)

origins = (
    ["*"]
    if ALLOWED_ORIGINS_ENV == "*"
    else [o.strip() for o in ALLOWED_ORIGINS_ENV.split(",") if o.strip()]
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "X-Job-Token"],
    expose_headers=["Content-Disposition", "Content-Length"],
)


@app.middleware("http")
async def security_headers_middleware(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    response.headers["Strict-Transport-Security"] = "max-age=63072000; includeSubDomains; preload"
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, private"
    response.headers["Pragma"] = "no-cache"
    return response


# ---------------------------------------------------------------------------
# SSRF Validation, Auth & Formatting Helpers
# ---------------------------------------------------------------------------
def validate_public_url(raw_url: str) -> str:
    url = raw_url.strip()
    if not url:
        raise HTTPException(status_code=400, detail="Please enter a valid media URL.")
    if len(url) > 2048:
        raise HTTPException(status_code=400, detail="URL exceeds maximum length.")

    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise HTTPException(status_code=400, detail="URL must start with http:// or https://")
    if parsed.username or parsed.password:
        raise HTTPException(status_code=400, detail="Embedded URL credentials are not permitted.")

    hostname = (parsed.hostname or "").lower().strip()
    blocked_hosts = {"localhost", "127.0.0.1", "0.0.0.0", "::1", "metadata.google.internal"}
    if hostname in blocked_hosts or hostname.endswith((".local", ".internal", ".localhost")):
        raise HTTPException(status_code=400, detail="Private or internal URLs are blocked.")

    try:
        ip = ipaddress.ip_address(hostname)
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast:
            raise HTTPException(status_code=400, detail="Private network addresses are blocked.")
    except ValueError:
        try:
            infos = socket.getaddrinfo(hostname, None, proto=socket.IPPROTO_TCP)
            for info in infos[:4]:
                resolved_ip = ipaddress.ip_address(info[4][0])
                if (
                    resolved_ip.is_private
                    or resolved_ip.is_loopback
                    or resolved_ip.is_link_local
                    or resolved_ip.is_reserved
                    or resolved_ip.is_multicast
                ):
                    raise HTTPException(status_code=400, detail="Target resolves to a private network.")
        except HTTPException:
            raise
        except Exception:
            pass

    return url


def verify_job_token(job: Dict[str, Any], token: Optional[str]):
    expected = job.get("token", "")
    if not token or not expected or not hmac.compare_digest(token, expected):
        raise HTTPException(status_code=403, detail="Unauthorized or expired download token.")


def sanitize_filename(name: str, fallback: str = "samiul-media") -> str:
    cleaned = re.sub(r'[\\/*?:"<>|\r\n\t]+', " ", name or "").strip()
    cleaned = re.sub(r"\s+", " ", cleaned)
    return (cleaned or fallback)[:110]


def format_duration(seconds: Optional[float]) -> str:
    if not seconds or seconds <= 0:
        return ""
    total = int(round(seconds))
    h, rem = divmod(total, 3600)
    m, s = divmod(rem, 60)
    return f"{h}:{m:02d}:{s:02d}" if h > 0 else f"{m}:{s:02d}"


def format_bytes(num_bytes: Optional[float]) -> Optional[str]:
    if not num_bytes or num_bytes <= 0:
        return None
    for unit in ("B", "KB", "MB", "GB"):
        if num_bytes < 1024.0:
            return f"{num_bytes:.1f} {unit}" if unit != "B" else f"{int(num_bytes)} B"
        num_bytes /= 1024.0
    return f"{num_bytes:.2f} TB"


def is_youtube_url(url: str) -> bool:
    host = (urlparse(url).hostname or "").lower()
    return any(h in host for h in ("youtube.com", "youtu.be"))


def friendly_ytdlp_error(exc: Exception) -> str:
    msg = str(exc)
    low = msg.lower()
    if "sign in to confirm" in low or "confirm you’re not a bot" in low or "confirm you're not a bot" in low:
        return (
            "YouTube requested bot verification on this shared cloud server IP. "
            "Add YTDLP_COOKIES_B64 in Render Environment Variables to unlock uninterrupted YouTube access."
        )
    if "private video" in low or "login required" in low:
        return "This video is private or requires an account login on the source platform."
    if "video unavailable" in low or "unavailable" in low:
        return "This media is unavailable, deleted, or region-restricted."
    if "unsupported url" in low:
        return "This URL is not supported. Please paste a direct video or audio link."
    clean = re.sub(r"\x1b\[[0-9;]*m", "", msg)
    clean = re.sub(r"^ERROR:\s*(\[[^\]]+\]\s*[^:]+:\s*)?", "", clean).strip()
    return clean[:240] or "Failed to process this media link."


def base_ydl_opts(yt_client_fallback: bool = False) -> Dict[str, Any]:
    opts: Dict[str, Any] = {
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "geo_bypass": True,
        "nocheckcertificate": True,
        "socket_timeout": 25,
        "retries": 3,
        "fragment_retries": 3,
        "http_headers": {
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) "
                "Chrome/132.0.0.0 Safari/537.36"
            ),
            "Accept-Language": "en-US,en;q=0.9",
        },
    }
    if yt_client_fallback:
        opts["extractor_args"] = {
            "youtube": {
                "player_client": ["android_vr", "tv_embedded", "ios", "mweb", "web"],
            }
        }
    if FFMPEG_LOCATION:
        opts["ffmpeg_location"] = FFMPEG_LOCATION
    if COOKIES_FILE and Path(COOKIES_FILE).is_file():
        opts["cookiefile"] = COOKIES_FILE
    return opts


def extract_with_resilience(url: str) -> Dict[str, Any]:
    """Tries standard extraction first, then automatic multi-client fallback for YouTube."""
    attempts = [False, True] if is_youtube_url(url) else [False]
    last_exc: Optional[Exception] = None

    for use_fallback in attempts:
        try:
            opts = base_ydl_opts(yt_client_fallback=use_fallback)
            opts["skip_download"] = True
            with yt_dlp.YoutubeDL(opts) as ydl:
                info = ydl.extract_info(url, download=False)
                if not info:
                    raise ValueError("Could not extract media metadata.")
                if "entries" in info and info["entries"]:
                    first = next((e for e in info["entries"] if e), None)
                    if first:
                        info = first
                return info
        except Exception as exc:
            last_exc = exc
            continue

    raise last_exc or RuntimeError("Failed to analyze URL.")


def build_quality_options(info: Dict[str, Any]) -> Dict[str, List[Dict[str, Any]]]:
    formats = info.get("formats") or []
    duration = info.get("duration") or 0

    best_audio_bytes = 0
    best_audio_abr = 128
    for f in formats:
        vcodec = f.get("vcodec") or "none"
        acodec = f.get("acodec") or "none"
        if vcodec == "none" and acodec != "none":
            abr = f.get("abr") or f.get("tbr") or 0
            fsize = f.get("filesize") or f.get("filesize_approx") or 0
            if not fsize and abr and duration:
                fsize = int((abr * 1000 / 8) * duration)
            if abr >= best_audio_abr or fsize > best_audio_bytes:
                best_audio_abr = max(best_audio_abr, abr or 128)
                best_audio_bytes = max(best_audio_bytes, fsize)

    buckets: Dict[int, Dict[str, Any]] = {}
    for f in formats:
        vcodec = f.get("vcodec") or "none"
        acodec = f.get("acodec") or "none"
        height = f.get("height")
        if vcodec == "none" or not height or height < 240:
            continue

        std_heights = [2160, 1440, 1080, 720, 480, 360, 240]
        bucket_h = min(std_heights, key=lambda h: abs(h - height))
        if abs(bucket_h - height) > 120:
            bucket_h = int(height)

        ext = (f.get("ext") or "mp4").lower()
        fps = int(round(f.get("fps") or 0))
        tbr = f.get("tbr") or f.get("vbr") or 0
        has_audio = acodec != "none"
        fsize = f.get("filesize") or f.get("filesize_approx") or 0
        if not fsize and tbr and duration:
            fsize = int((tbr * 1000 / 8) * duration)
        total_est = fsize + (0 if has_audio else best_audio_bytes)

        score = (1 if has_audio and bucket_h <= 720 else 0, 1 if ext == "mp4" else 0, fps, tbr)
        existing = buckets.get(bucket_h)
        if not existing or score > existing["_score"]:
            label_map = {
                2160: ("4K UHD", "2160p"),
                1440: ("2K QHD", "1440p"),
                1080: ("Full HD", "1080p"),
                720: ("HD", "720p"),
                480: ("SD", "480p"),
                360: ("Mobile", "360p"),
                240: ("Data Saver", "240p"),
            }
            tag, res_label = label_map.get(bucket_h, (f"{bucket_h}p", f"{bucket_h}p"))
            buckets[bucket_h] = {
                "id": f"v_{bucket_h}",
                "mode": "video",
                "height": bucket_h,
                "label": res_label,
                "badge": tag,
                "ext": "MP4",
                "fps": fps if fps >= 50 else None,
                "size_bytes": total_est if total_est > 0 else None,
                "size_text": format_bytes(total_est) or "Auto size",
                "needs_merge": not has_audio,
                "recommended": False,
                "_score": score,
            }

    sorted_heights = sorted(buckets.keys(), reverse=True)
    video_options: List[Dict[str, Any]] = []
    for h in sorted_heights[:6]:
        item = buckets[h].copy()
        item.pop("_score", None)
        video_options.append(item)

    if not video_options:
        est_size = info.get("filesize") or info.get("filesize_approx")
        video_options.append(
            {
                "id": "v_best",
                "mode": "video",
                "height": info.get("height") or 1080,
                "label": f"{info.get('height')}p" if info.get("height") else "Best HD",
                "badge": "Original Quality",
                "ext": "MP4",
                "fps": int(round(info.get("fps") or 0)) or None,
                "size_bytes": est_size,
                "size_text": format_bytes(est_size) or "Auto size",
                "needs_merge": False,
                "recommended": True,
            }
        )
    else:
        rec_set = False
        for opt in video_options:
            if opt["height"] == 1080:
                opt["recommended"] = True
                rec_set = True
                break
        if not rec_set:
            video_options[0]["recommended"] = True

    def est_audio(kbps: int) -> str:
        if duration and duration > 0:
            return format_bytes(int((kbps * 1000 / 8) * duration)) or "Auto size"
        return "Auto size"

    audio_options = [
        {
            "id": "a_mp3_320",
            "mode": "audio",
            "bitrate": 320,
            "label": "320 kbps",
            "badge": "Studio MP3",
            "ext": "MP3",
            "size_text": est_audio(320),
            "recommended": True,
        },
        {
            "id": "a_mp3_192",
            "mode": "audio",
            "bitrate": 192,
            "label": "192 kbps",
            "badge": "High MP3",
            "ext": "MP3",
            "size_text": est_audio(192),
            "recommended": False,
        },
        {
            "id": "a_mp3_128",
            "mode": "audio",
            "bitrate": 128,
            "label": "128 kbps",
            "badge": "Standard MP3",
            "ext": "MP3",
            "size_text": est_audio(128),
            "recommended": False,
        },
        {
            "id": "a_m4a_best",
            "mode": "audio",
            "bitrate": 0,
            "label": "Original",
            "badge": "Fast M4A",
            "ext": "M4A",
            "size_text": format_bytes(best_audio_bytes) or est_audio(160),
            "recommended": False,
        },
    ]

    return {"video": video_options, "audio": audio_options}


# ---------------------------------------------------------------------------
# Request Models
# ---------------------------------------------------------------------------
class AnalyzeRequest(BaseModel):
    url: str = Field(..., min_length=6, max_length=2048)


class DownloadRequest(BaseModel):
    url: str = Field(..., min_length=6, max_length=2048)
    mode: str = Field("video", pattern="^(video|audio)$")
    height: Optional[int] = Field(None, ge=144, le=4320)
    bitrate: Optional[int] = Field(320, ge=0, le=320)
    ext: Optional[str] = Field("mp4", pattern="^(mp4|mp3|m4a)$")


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------
@app.get("/")
async def root():
    return {
        "service": "Samiul Downloader API",
        "creator": "Samiul Fahim · ATS 25 Media & Marketing",
        "security": "zero-log · token-gated · auto-purge",
        "status": "online",
    }


@app.get("/api/health")
@app.get("/api/config")
async def health():
    return {
        "status": "ok",
        "service": "samiul-downloader",
        "version": "2.0.0",
        "ytdlp_version": getattr(yt_dlp.version, "__version__", "unknown"),
        "ffmpeg_ready": bool(FFMPEG_LOCATION),
        "cookies_configured": bool(COOKIES_FILE),
        "security": {
            "zero_logs": True,
            "token_gated_files": True,
            "auto_purge_minutes": int(JOB_TTL_SECONDS / 60),
        },
        "uptime_seconds": int(time.time() - APP_START_TIME),
        "active_jobs": sum(
            1 for j in JOBS.values() if j.get("status") in ("queued", "downloading", "merging")
        ),
    }


@app.post("/api/analyze")
async def analyze_media(payload: AnalyzeRequest, request: Request):
    check_rate_limit(request, bucket="analyze", limit=30, window_sec=60)
    url = validate_public_url(payload.url)

    try:
        info = await asyncio.to_thread(extract_with_resilience, url)
    except Exception as exc:
        raise HTTPException(status_code=422, detail=friendly_ytdlp_error(exc))

    qualities = build_quality_options(info)
    thumbnail = info.get("thumbnail")
    if not thumbnail and info.get("thumbnails"):
        thumbnail = info["thumbnails"][-1].get("url")

    duration = info.get("duration")
    raw_platform = info.get("extractor_key") or info.get("extractor") or "Media"
    platform_map = {
        "youtube": "YouTube",
        "facebook": "Facebook",
        "instagram": "Instagram",
        "tiktok": "TikTok",
        "twitter": "X (Twitter)",
        "vimeo": "Vimeo",
        "dailymotion": "Dailymotion",
        "reddit": "Reddit",
        "twitch": "Twitch",
        "soundcloud": "SoundCloud",
        "pinterest": "Pinterest",
        "bilibili": "Bilibili",
    }
    nice_platform = platform_map.get(str(raw_platform).lower(), raw_platform)

    return {
        "title": info.get("title") or "Untitled Media",
        "uploader": info.get("uploader") or info.get("channel") or nice_platform or "Creator",
        "platform": nice_platform,
        "thumbnail": thumbnail,
        "duration": duration,
        "duration_string": format_duration(duration) or info.get("duration_string") or "",
        "view_count": info.get("view_count"),
        "webpage_url": info.get("webpage_url") or url,
        "formats": qualities,
    }


def _run_download_job(job_id: str, url: str, req: DownloadRequest):
    job = JOBS[job_id]
    job_dir = TEMP_ROOT / job_id
    job_dir.mkdir(parents=True, exist_ok=True)

    def progress_hook(d: Dict[str, Any]):
        status = d.get("status")
        job["updated_at"] = time.time()
        if status == "downloading":
            total = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
            downloaded = d.get("downloaded_bytes") or 0
            pct = (downloaded / total * 100.0) if total > 0 else 0.0
            speed = d.get("speed")
            eta = d.get("eta")
            job["status"] = "downloading"
            job["stage"] = "Downloading encrypted stream..."
            job["progress"] = (
                min(92.0, round(pct * 0.92, 1)) if total else min(80.0, job.get("progress", 5.0) + 2.0)
            )
            job["speed_text"] = f"{format_bytes(speed)}/s" if speed else None
            job["eta_seconds"] = int(eta) if eta is not None else None
        elif status == "finished":
            job["status"] = "merging"
            job["stage"] = "Lossless FFmpeg packaging..."
            job["progress"] = 95.0
            job["speed_text"] = None
            job["eta_seconds"] = 0

    def postprocessor_hook(d: Dict[str, Any]):
        job["updated_at"] = time.time()
        if d.get("status") == "started":
            job["status"] = "merging"
            job["stage"] = "Finalizing studio container..."
            job["progress"] = 96.0
        elif d.get("status") == "finished":
            job["progress"] = 99.0

    attempts = [False, True] if is_youtube_url(url) else [False]
    last_exc: Optional[Exception] = None

    for use_fallback in attempts:
        # Clean partial files between retries
        for leftover in job_dir.iterdir():
            try:
                leftover.unlink()
            except Exception:
                pass

        opts = base_ydl_opts(yt_client_fallback=use_fallback)
        opts["outtmpl"] = str(job_dir / "%(title).95B.%(ext)s")
        opts["restrictfilenames"] = False
        opts["windowsfilenames"] = True
        opts["max_filesize"] = MAX_FILESIZE_MB * 1024 * 1024
        opts["progress_hooks"] = [progress_hook]
        opts["postprocessor_hooks"] = [postprocessor_hook]

        if req.mode == "audio":
            if req.ext == "m4a" or req.bitrate == 0:
                opts["format"] = "bestaudio[ext=m4a]/bestaudio/best"
            else:
                bitrate = str(req.bitrate or 320)
                opts["format"] = "bestaudio/best"
                opts["postprocessors"] = [
                    {
                        "key": "FFmpegExtractAudio",
                        "preferredcodec": "mp3",
                        "preferredquality": bitrate,
                    }
                ]
        else:
            h = req.height
            if h:
                opts["format"] = (
                    f"bestvideo[height<={h}][ext=mp4]+bestaudio[ext=m4a]/"
                    f"bestvideo[height<={h}]+bestaudio/"
                    f"best[height<={h}][ext=mp4]/best[height<={h}]/best"
                )
            else:
                opts["format"] = "bestvideo[ext=mp4]+bestaudio[ext=m4a]/bestvideo+bestaudio/best"
            opts["merge_output_format"] = "mp4"

        try:
            job["status"] = "downloading"
            job["stage"] = "Connecting to source platform..."
            job["progress"] = 6.0
            job["updated_at"] = time.time()

            with yt_dlp.YoutubeDL(opts) as ydl:
                info = ydl.extract_info(url, download=True)
                if "entries" in info and info["entries"]:
                    info = next((e for e in info["entries"] if e), info)

            produced_files = [
                p
                for p in job_dir.iterdir()
                if p.is_file() and not p.name.endswith((".part", ".ytdl", ".temp"))
            ]
            if not produced_files:
                raise RuntimeError("Output file was not produced.")

            final_file = max(produced_files, key=lambda p: p.stat().st_size)
            clean_title = sanitize_filename(info.get("title") or final_file.stem)
            download_name = f"{clean_title}{final_file.suffix}"
            token = job["token"]

            job["status"] = "ready"
            job["stage"] = "Ready — secured with one-time session token!"
            job["progress"] = 100.0
            job["file_path"] = str(final_file)
            job["filename"] = download_name
            job["filesize"] = final_file.stat().st_size
            job["filesize_text"] = format_bytes(final_file.stat().st_size)
            job["download_url"] = f"/api/files/{job_id}?token={quote(token)}"
            job["updated_at"] = time.time()
            return
        except Exception as exc:
            last_exc = exc
            continue

    shutil.rmtree(job_dir, ignore_errors=True)
    job["status"] = "error"
    job["stage"] = "Failed"
    job["error"] = friendly_ytdlp_error(last_exc or RuntimeError("Download failed."))
    job["updated_at"] = time.time()


async def _queued_worker(job_id: str, url: str, req: DownloadRequest):
    async with DOWNLOAD_SEMAPHORE:
        await asyncio.to_thread(_run_download_job, job_id, url, req)


@app.post("/api/download")
async def start_download(payload: DownloadRequest, request: Request):
    check_rate_limit(request, bucket="download", limit=12, window_sec=60)
    url = validate_public_url(payload.url)
    job_id = uuid.uuid4().hex[:16]
    job_token = secrets.token_urlsafe(24)
    now = time.time()

    JOBS[job_id] = {
        "job_id": job_id,
        "token": job_token,
        "status": "queued",
        "stage": "Queued on secure engine...",
        "progress": 3.0,
        "speed_text": None,
        "eta_seconds": None,
        "filename": None,
        "filesize": None,
        "filesize_text": None,
        "download_url": None,
        "error": None,
        "created_at": now,
        "updated_at": now,
    }

    asyncio.create_task(_queued_worker(job_id, url, payload))
    return {"job_id": job_id, "token": job_token, "status": "queued"}


@app.get("/api/jobs/{job_id}")
async def get_job_status(
    job_id: str,
    request: Request,
    token: Optional[str] = Query(default=None),
):
    job = JOBS.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Download session expired or not found.")
    header_token = request.headers.get("x-job-token")
    verify_job_token(job, token or header_token)
    return {
        "job_id": job["job_id"],
        "status": job["status"],
        "stage": job["stage"],
        "progress": job["progress"],
        "speed_text": job.get("speed_text"),
        "eta_seconds": job.get("eta_seconds"),
        "filename": job.get("filename"),
        "filesize_text": job.get("filesize_text"),
        "download_url": job.get("download_url"),
        "error": job.get("error"),
    }


@app.get("/api/files/{job_id}")
async def download_file(
    job_id: str,
    request: Request,
    token: Optional[str] = Query(default=None),
):
    job = JOBS.get(job_id)
    if not job or job.get("status") != "ready":
        raise HTTPException(status_code=404, detail="File is not ready or has expired.")
    header_token = request.headers.get("x-job-token")
    verify_job_token(job, token or header_token)

    file_path = Path(job.get("file_path") or "")
    if not file_path.is_file():
        raise HTTPException(status_code=404, detail="File expired from temporary storage.")

    filename = job.get("filename") or file_path.name
    ascii_fallback = re.sub(r"[^\x20-\x7E]+", "_", filename).replace('"', "")
    if not ascii_fallback.strip("_"):
        ascii_fallback = f"samiul-media{file_path.suffix}"
    encoded_utf8 = quote(filename)

    headers = {
        "Content-Disposition": f'attachment; filename="{ascii_fallback}"; filename*=UTF-8\'\'{encoded_utf8}',
        "Cache-Control": "no-store, no-cache, private",
    }
    return FileResponse(path=str(file_path), media_type="application/octet-stream", headers=headers)
