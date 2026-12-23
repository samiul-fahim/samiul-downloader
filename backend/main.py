import asyncio
import base64
import hashlib
import hmac
import ipaddress
import json
import os
import re
import secrets
import shutil
import socket
import subprocess
import tempfile
import time
import urllib.request
import uuid
from collections import deque
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Deque, Dict, List, Optional
from urllib.parse import quote, urlparse

import yt_dlp
from fastapi import FastAPI, Header, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response, StreamingResponse
from pydantic import BaseModel, Field

# ---------------------------------------------------------------------------
# Security, Privacy, Origin-Lock & Encrypted Vault Configuration
# ---------------------------------------------------------------------------
APP_START_TIME = time.time()
EPHEMERAL_SALT = secrets.token_bytes(32)

DATA_DIR = Path(os.getenv("APP_DATA_DIR", str(Path(tempfile.gettempdir()) / "samiul_downloader_vault")))
DATA_DIR.mkdir(parents=True, exist_ok=True)
STORE_FILE = DATA_DIR / "vault_state_v4.enc"

TEMP_ROOT = Path(tempfile.gettempdir()) / "samiul_downloader_ephemeral"
TEMP_ROOT.mkdir(parents=True, exist_ok=True)

JOB_TTL_SECONDS = int(os.getenv("JOB_TTL_SECONDS", "600"))
MAX_CONCURRENT_JOBS = int(os.getenv("MAX_CONCURRENT_JOBS", "2"))
MAX_FILESIZE_MB = int(os.getenv("MAX_FILESIZE_MB", "450"))
ALLOWED_ORIGINS_ENV = os.getenv(
    "ALLOWED_ORIGINS",
    "https://samiul-fahim.github.io,https://samiul-downloader.github.io,http://localhost:5173,http://127.0.0.1:5173",
).strip()
ALLOWED_ORIGINS_LIST = [o.strip().rstrip("/") for o in ALLOWED_ORIGINS_ENV.split(",") if o.strip()]

MASTER_SECRET = os.getenv("VAULT_SECRET_KEY", "").strip() or "samiul-fahim-ats25-vault-master-2026"
DEFAULT_ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "Samiul@2026")
ADMIN_SESSION_TTL = 12 * 3600
CLIENT_HANDSHAKE_TTL = 900  # 15 minutes per signed browser session

DOWNLOAD_SEMAPHORE = asyncio.Semaphore(MAX_CONCURRENT_JOBS)
JOBS: Dict[str, Dict[str, Any]] = {}
RATE_BUCKETS: Dict[str, Deque[float]] = {}
RECENT_VISITORS: Dict[str, float] = {}
ADMIN_LOCKOUTS: Dict[str, Dict[str, Any]] = {}
YT_RAPID_CACHE: Dict[str, Dict[str, Any]] = {}
RAPIDAPI_KEY = os.getenv("RAPIDAPI_KEY", "").strip()
RAPIDAPI_HOST = os.getenv("RAPIDAPI_HOST", "ytstream-download-youtube-videos.p.rapidapi.com").strip()
RAPIDAPI_DL_HOST = os.getenv("RAPIDAPI_DL_HOST", "youtube-info-download-api.p.rapidapi.com").strip()


def _derive_key(purpose: bytes) -> bytes:
    return hashlib.pbkdf2_hmac("sha256", MASTER_SECRET.encode("utf-8"), purpose, 120_000, dklen=32)


STORE_ENC_KEY = _derive_key(b"samiul-store-enc-v4")
STORE_MAC_KEY = _derive_key(b"samiul-store-mac-v4")
TOKEN_SIGN_KEY = _derive_key(b"samiul-token-sign-v4")
CLIENT_SIGN_KEY = _derive_key(b"samiul-client-handshake-v4")


def _stream_cipher(data: bytes, key: bytes, nonce: bytes) -> bytes:
    out = bytearray(len(data))
    block_idx = 0
    pos = 0
    while pos < len(data):
        ks = hashlib.sha256(key + nonce + block_idx.to_bytes(8, "big")).digest()
        chunk_len = min(len(ks), len(data) - pos)
        for i in range(chunk_len):
            out[pos + i] = data[pos + i] ^ ks[i]
        pos += chunk_len
        block_idx += 1
    return bytes(out)


def encrypt_blob(obj: Dict[str, Any]) -> bytes:
    raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
    nonce = secrets.token_bytes(16)
    ct = _stream_cipher(raw, STORE_ENC_KEY, nonce)
    mac = hmac.new(STORE_MAC_KEY, nonce + ct, hashlib.sha256).digest()
    return base64.urlsafe_b64encode(nonce + mac + ct)


def decrypt_blob(payload: bytes) -> Optional[Dict[str, Any]]:
    try:
        blob = base64.urlsafe_b64decode(payload)
        if len(blob) < 48:
            return None
        nonce, mac, ct = blob[:16], blob[16:48], blob[48:]
        expected = hmac.new(STORE_MAC_KEY, nonce + ct, hashlib.sha256).digest()
        if not hmac.compare_digest(mac, expected):
            return None
        raw = _stream_cipher(ct, STORE_ENC_KEY, nonce)
        return json.loads(raw.decode("utf-8"))
    except Exception:
        return None


def hash_password(password: str, salt_hex: Optional[str] = None) -> Dict[str, str]:
    salt = bytes.fromhex(salt_hex) if salt_hex else secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 200_000, dklen=32)
    return {"salt": salt.hex(), "hash": dk.hex()}


def verify_password(password: str, stored: Dict[str, str]) -> bool:
    try:
        cand = hash_password(password, stored["salt"])
        return hmac.compare_digest(cand["hash"], stored["hash"])
    except Exception:
        return False


def get_anon_client_hash(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    raw_ip = forwarded or (request.client.host if request.client else "unknown")
    return hmac.new(EPHEMERAL_SALT, raw_ip.encode("utf-8"), hashlib.sha256).hexdigest()[:20]


def enforce_origin_lock(request: Request):
    """Blocks external websites from hijacking or hotlinking this backend API."""
    if "*" in ALLOWED_ORIGINS_LIST:
        return
    origin = (request.headers.get("origin") or "").strip().rstrip("/")
    referer = (request.headers.get("referer") or "").strip()

    if origin:
        if origin in ALLOWED_ORIGINS_LIST:
            return
        raise HTTPException(status_code=403, detail="Access restricted to authorized website.")

    if referer:
        if any(referer.startswith(o) for o in ALLOWED_ORIGINS_LIST):
            return
        raise HTTPException(status_code=403, detail="Access restricted to authorized website.")

    # Direct non-browser / script call without Origin or Referer
    raise HTTPException(status_code=403, detail="Direct API access is disabled.")


def create_client_auth_token(request: Request) -> str:
    exp = int(time.time()) + CLIENT_HANDSHAKE_TTL
    chash = get_anon_client_hash(request)
    nonce = secrets.token_urlsafe(8)
    body = f"{exp}.{chash}.{nonce}"
    sig = hmac.new(CLIENT_SIGN_KEY, body.encode("utf-8"), hashlib.sha256).hexdigest()[:32]
    return f"{body}.{sig}"


def verify_client_auth(request: Request, token: Optional[str]):
    enforce_origin_lock(request)
    if not token:
        raise HTTPException(status_code=403, detail="Session handshake required.")
    parts = token.split(".")
    if len(parts) != 4:
        raise HTTPException(status_code=403, detail="Invalid session token.")
    exp_s, chash, nonce, sig = parts
    try:
        exp = int(exp_s)
    except ValueError:
        raise HTTPException(status_code=403, detail="Invalid session token.")
    if time.time() > exp:
        raise HTTPException(status_code=403, detail="Session refreshed. Please try again.")
    if not hmac.compare_digest(chash, get_anon_client_hash(request)):
        raise HTTPException(status_code=403, detail="Session mismatch.")
    expected = hmac.new(
        CLIENT_SIGN_KEY, f"{exp_s}.{chash}.{nonce}".encode("utf-8"), hashlib.sha256
    ).hexdigest()[:32]
    if not hmac.compare_digest(sig, expected):
        raise HTTPException(status_code=403, detail="Invalid session signature.")


def create_admin_token() -> str:
    exp = int(time.time()) + ADMIN_SESSION_TTL
    nonce = secrets.token_urlsafe(12)
    body = f"{exp}.{nonce}"
    sig = hmac.new(TOKEN_SIGN_KEY, body.encode("utf-8"), hashlib.sha256).hexdigest()
    return f"{body}.{sig}"


def verify_admin_token(auth_header: Optional[str]):
    if not auth_header or not auth_header.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Authentication required.")
    token = auth_header[7:].strip()
    parts = token.split(".")
    if len(parts) != 3:
        raise HTTPException(status_code=401, detail="Invalid session token.")
    exp_str, nonce, sig = parts
    try:
        exp = int(exp_str)
    except ValueError:
        raise HTTPException(status_code=401, detail="Invalid session token.")
    if time.time() > exp:
        raise HTTPException(status_code=401, detail="Session expired. Please sign in again.")
    expected = hmac.new(
        TOKEN_SIGN_KEY, f"{exp_str}.{nonce}".encode("utf-8"), hashlib.sha256
    ).hexdigest()
    if not hmac.compare_digest(sig, expected):
        raise HTTPException(status_code=401, detail="Invalid session signature.")


def today_key() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def default_vault_state() -> Dict[str, Any]:
    return {
        "admin_auth": hash_password(DEFAULT_ADMIN_PASSWORD),
        "settings": {
            "brand_suffix": "Samiul Downloader",
            "show_donation": False,
            "donation_title": "",
            "donation_message": "",
            "donation_methods": [],
            "show_feedback": True,
            "show_coming_soon": True,
            "announcement_text": "",
            "ga_measurement_id": os.getenv("GA_MEASUREMENT_ID", "").strip(),
        },
        "feedbacks": [],
        "crm_leads": [],
        "analytics": {
            "total_visits": 0,
            "today_date": today_key(),
            "today_visits": 0,
            "total_downloads": 0,
            "platforms": {},
        },
    }


def load_vault_state() -> Dict[str, Any]:
    if STORE_FILE.is_file():
        loaded = decrypt_blob(STORE_FILE.read_bytes())
        if loaded and "settings" in loaded and "admin_auth" in loaded:
            loaded.setdefault("analytics", default_vault_state()["analytics"])
            loaded.setdefault("crm_leads", [])
            return loaded
    state = default_vault_state()
    save_vault_state(state)
    return state


def save_vault_state(state: Dict[str, Any]):
    try:
        STORE_FILE.write_bytes(encrypt_blob(state))
        try:
            os.chmod(STORE_FILE, 0o600)
        except Exception:
            pass
    except Exception:
        pass


VAULT_STATE: Dict[str, Any] = load_vault_state()


def record_visit(request: Request):
    """Privacy-safe anonymous visit counter (deduplicated per 30 min window per salted hash)."""
    chash = get_anon_client_hash(request)
    now = time.time()
    last = RECENT_VISITORS.get(chash, 0)
    if now - last < 1800:
        return
    RECENT_VISITORS[chash] = now
    if len(RECENT_VISITORS) > 3000:
        cutoff = now - 1800
        for k in [k for k, v in list(RECENT_VISITORS.items()) if v < cutoff]:
            RECENT_VISITORS.pop(k, None)

    an = VAULT_STATE.setdefault("analytics", default_vault_state()["analytics"])
    tk = today_key()
    if an.get("today_date") != tk:
        an["today_date"] = tk
        an["today_visits"] = 0
    an["total_visits"] = int(an.get("total_visits", 0)) + 1
    an["today_visits"] = int(an.get("today_visits", 0)) + 1
    save_vault_state(VAULT_STATE)


def record_download_stat(platform_name: str):
    an = VAULT_STATE.setdefault("analytics", default_vault_state()["analytics"])
    an["total_downloads"] = int(an.get("total_downloads", 0)) + 1
    plats = an.setdefault("platforms", {})
    key = platform_name or "Other"
    plats[key] = int(plats.get(key, 0)) + 1
    save_vault_state(VAULT_STATE)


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


def pot_server_available() -> bool:
    try:
        with socket.create_connection(("127.0.0.1", 4416), timeout=0.4):
            return True
    except Exception:
        return False


def warp_proxy_available() -> bool:
    try:
        with socket.create_connection(("127.0.0.1", 40000), timeout=0.4):
            return True
    except Exception:
        return False


def extract_youtube_id(url: str) -> Optional[str]:
    patterns = [
        r"(?:youtube\.com/watch\?.*?v=)([A-Za-z0-9_-]{11})",
        r"(?:youtu\.be/)([A-Za-z0-9_-]{11})",
        r"(?:youtube\.com/shorts/)([A-Za-z0-9_-]{11})",
        r"(?:youtube\.com/embed/)([A-Za-z0-9_-]{11})",
    ]
    for pat in patterns:
        m = re.search(pat, url)
        if m:
            return m.group(1)
    return None


def fetch_youtube_rapidapi(vid: str) -> Optional[Dict[str, Any]]:
    """Fetches YouTube 4K/HD/MP3 stream metadata via RapidAPI YTStream with 20-min memory cache."""
    if not RAPIDAPI_KEY or not vid:
        return None
    now = time.time()
    cached = YT_RAPID_CACHE.get(vid)
    if cached and now - cached["ts"] < 1200:
        return cached["data"]

    req = urllib.request.Request(
        f"https://{RAPIDAPI_HOST}/dl?id={quote(vid)}",
        headers={
            "x-rapidapi-key": RAPIDAPI_KEY,
            "x-rapidapi-host": RAPIDAPI_HOST,
            "User-Agent": "Mozilla/5.0",
        },
    )
    with urllib.request.urlopen(req, timeout=22) as r:
        data = json.loads(r.read())

    if str(data.get("status", "")).upper() != "OK":
        raise RuntimeError(data.get("msg") or "YouTube stream unavailable.")

    YT_RAPID_CACHE[vid] = {"ts": now, "data": data}
    if len(YT_RAPID_CACHE) > 80:
        oldest = sorted(YT_RAPID_CACHE.items(), key=lambda kv: kv[1]["ts"])[:20]
        for k, _ in oldest:
            YT_RAPID_CACHE.pop(k, None)
    return data


def build_rapidapi_analyze_response(data: Dict[str, Any], vid: str) -> Dict[str, Any]:
    duration = int(data.get("lengthSeconds") or 0) or None
    formats = data.get("formats") or []
    adaptive = data.get("adaptiveFormats") or []

    # Best audio stream size estimate
    best_audio_bytes = 0
    for f in adaptive:
        mime = str(f.get("mimeType") or "").lower()
        if mime.startswith("audio/"):
            clen = int(f.get("contentLength") or 0)
            if mime.startswith("audio/mp4") and clen > 0:
                best_audio_bytes = max(best_audio_bytes, clen)
            elif best_audio_bytes == 0 and clen > 0:
                best_audio_bytes = clen

    buckets: Dict[int, Dict[str, Any]] = {}
    all_v = []
    for f in formats:
        if f.get("url") and f.get("height"):
            all_v.append((f, True))
    for f in adaptive:
        mime = str(f.get("mimeType") or "").lower()
        if f.get("url") and f.get("height") and mime.startswith("video/"):
            all_v.append((f, False))

    std_heights = [2160, 1440, 1080, 720, 480, 360, 240]
    for f, has_audio in all_v:
        h = int(f.get("height") or 0)
        if h < 240:
            continue
        bucket_h = min(std_heights, key=lambda x: abs(x - h))
        if abs(bucket_h - h) > 120:
            bucket_h = h
        mime = str(f.get("mimeType") or "").lower()
        is_mp4 = 1 if "video/mp4" in mime else 0
        fps = int(round(f.get("fps") or 0))
        bitrate = int(f.get("bitrate") or 0)
        clen = int(f.get("contentLength") or 0)
        total_est = clen + (0 if has_audio else best_audio_bytes)
        score = (1 if has_audio and bucket_h <= 360 else 0, is_mp4, fps, bitrate)
        existing = buckets.get(bucket_h)
        if not existing or score > existing["_score"]:
            label_map = {
                2160: ("4K Ultra HD", "4K 2160p"),
                1440: ("2K Quad HD", "2K 1440p"),
                1080: ("Full HD", "1080p"),
                720: ("HD Ready", "720p"),
                480: ("Standard", "480p"),
                360: ("Mobile Fast", "360p"),
                240: ("Data Saver", "240p"),
            }
            tag, res_label = label_map.get(bucket_h, (f"{bucket_h}p HD", f"{bucket_h}p"))
            buckets[bucket_h] = {
                "id": f"v_{bucket_h}",
                "mode": "video",
                "height": bucket_h,
                "label": res_label,
                "badge": tag,
                "ext": "MP4",
                "fps": fps if fps >= 50 else None,
                "size_bytes": total_est if total_est > 0 else None,
                "size_text": format_bytes(total_est) or "Best size",
                "recommended": False,
                "_score": score,
            }

    video_options: List[Dict[str, Any]] = []
    for h in sorted(buckets.keys(), reverse=True)[:6]:
        item = buckets[h].copy()
        item.pop("_score", None)
        video_options.append(item)

    if video_options:
        rec_set = False
        for target_h in (1080, 2160, 720):
            for opt in video_options:
                if opt["height"] == target_h:
                    opt["recommended"] = True
                    rec_set = True
                    break
            if rec_set:
                break
        if not rec_set:
            video_options[0]["recommended"] = True

    def est_audio(kbps: int) -> str:
        if duration and duration > 0:
            return format_bytes(int((kbps * 1000 / 8) * duration)) or "Best size"
        return "Best size"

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
            "badge": "Crystal MP3",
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
            "size_text": format_bytes(best_audio_bytes) or est_audio(128),
            "recommended": False,
        },
    ]

    vc = None
    try:
        vc = int(data.get("viewCount")) if data.get("viewCount") else None
    except Exception:
        vc = None

    return {
        "title": data.get("title") or "YouTube Video",
        "uploader": data.get("channelTitle") or "YouTube Creator",
        "platform": "YouTube",
        "no_watermark": False,
        "thumbnail": f"https://i.ytimg.com/vi/{vid}/maxresdefault.jpg",
        "duration": duration,
        "duration_string": format_duration(duration),
        "view_count": vc,
        "webpage_url": f"https://www.youtube.com/watch?v={vid}",
        "formats": {"video": video_options, "audio": audio_options},
    }


def _stream_url_to_file(src_url: str, dest: Path, job: Dict[str, Any], p_start: float, p_end: float):
    req = urllib.request.Request(
        src_url,
        headers={
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36"
            ),
            "Accept": "*/*",
        },
    )
    max_bytes = MAX_FILESIZE_MB * 1024 * 1024
    with urllib.request.urlopen(req, timeout=30) as resp, dest.open("wb") as out:
        total = int(resp.headers.get("Content-Length") or 0)
        done = 0
        t0 = time.time()
        while True:
            chunk = resp.read(65536)
            if not chunk:
                break
            out.write(chunk)
            done += len(chunk)
            if done > max_bytes:
                raise RuntimeError(f"File exceeds {MAX_FILESIZE_MB}MB limit.")
            now = time.time()
            job["updated_at"] = now
            if total > 0:
                frac = min(1.0, done / total)
                job["progress"] = round(p_start + frac * (p_end - p_start), 1)
            elapsed = max(0.2, now - t0)
            job["speed_text"] = f"{format_bytes(done / elapsed)}/s"


def _run_rapidapi_youtube_download(job_id: str, vid: str, req: Any) -> bool:
    """
    Downloads ready-muxed 4K/2K/1080p/720p/480p/360p MP4 or 320kbps MP3/M4A via
    YouTube Info & Download API (500/day free, zero googlevideo 403, minimal RAM on Render!).
    """
    if not RAPIDAPI_KEY or not vid:
        return False

    job = JOBS[job_id]
    job_dir = TEMP_ROOT / job_id
    job_dir.mkdir(parents=True, exist_ok=True)
    brand_suffix = (VAULT_STATE["settings"].get("brand_suffix") or "Samiul Downloader").strip()
    watch_url = f"https://www.youtube.com/watch?v={vid}"

    # Map requested mode/height/ext to exact API format token
    if req.mode == "audio":
        if req.ext == "m4a" or req.bitrate == 0:
            fmt = "m4a"
            suffix = ".m4a"
        else:
            fmt = "mp3"
            suffix = ".mp3"
        extra = f"&audio_quality={req.bitrate or 320}" if fmt == "mp3" else ""
    else:
        h = int(req.height or 1080)
        if h >= 2160:
            fmt = "4k"
        elif h >= 1440:
            fmt = "1440"
        elif h >= 1080:
            fmt = "1080"
        elif h >= 720:
            fmt = "720"
        elif h >= 480:
            fmt = "480"
        elif h >= 360:
            fmt = "360"
        else:
            fmt = "240"
        suffix = ".mp4"
        extra = ""

    job["status"] = "downloading"
    job["stage"] = "Preparing studio-quality YouTube stream..."
    job["progress"] = 8.0
    job["updated_at"] = time.time()

    init_url = (
        f"https://{RAPIDAPI_DL_HOST}/ajax/download.php"
        f"?url={quote(watch_url, safe='')}&format={quote(fmt, safe='')}{extra}&add_info=1"
    )
    init_req = urllib.request.Request(
        init_url,
        headers={
            "x-rapidapi-key": RAPIDAPI_KEY,
            "x-rapidapi-host": RAPIDAPI_DL_HOST,
            "User-Agent": "Mozilla/5.0",
        },
    )
    init_data = json.loads(urllib.request.urlopen(init_req, timeout=25).read())
    if not init_data.get("success") or not init_data.get("id"):
        raise RuntimeError(init_data.get("message") or "Could not prepare this YouTube quality.")

    remote_id = str(init_data["id"])
    # Always prioritize exact analyzed video title passed from frontend or cached metadata!
    info_obj = init_data.get("info") if isinstance(init_data.get("info"), dict) else {}
    cached_title = (YT_RAPID_CACHE.get(vid, {}).get("data") or {}).get("title")
    raw_title = (
        (getattr(req, "title", None) or "").strip()
        or cached_title
        or info_obj.get("title")
        or init_data.get("title")
        or "YouTube Video"
    )
    clean_title = sanitize_filename(raw_title)

    # Fast 0.6s poll for remote mux readiness — then stream directly to user (NO slow double-copy!)
    dl_url = None
    for _ in range(95):
        prog_req = urllib.request.Request(
            f"https://{RAPIDAPI_DL_HOST}/api/progress?id={quote(remote_id, safe='')}",
            headers={
                "x-rapidapi-key": RAPIDAPI_KEY,
                "x-rapidapi-host": RAPIDAPI_DL_HOST,
                "User-Agent": "Mozilla/5.0",
            },
        )
        p = json.loads(urllib.request.urlopen(prog_req, timeout=20).read())
        remote_prog = int(p.get("progress") or 0)
        job["updated_at"] = time.time()
        job["progress"] = round(10.0 + min(1.0, remote_prog / 1000.0) * 84.0, 1)
        job["stage"] = "Preparing high-speed stream..." if remote_prog < 950 else "Ready! Streaming to your device..."

        if p.get("download_url"):
            dl_url = p["download_url"]
            break
        if str(p.get("text") or "").lower() in ("error", "failed"):
            raise RuntimeError("Source conversion failed. Please try another resolution.")
        time.sleep(0.6)

    if not dl_url:
        raise RuntimeError("Timed out preparing high-resolution stream. Please try 1080p or 720p.")

    download_name = f"{clean_title} ({brand_suffix}){suffix}" if brand_suffix else f"{clean_title}{suffix}"
    job["status"] = "ready"
    job["stage"] = "Streaming at full speed to your device..."
    job["progress"] = 100.0
    job["remote_stream_url"] = dl_url
    job["file_path"] = None
    job["filename"] = download_name
    job["filesize"] = None
    job["filesize_text"] = "Instant Stream"
    job["updated_at"] = time.time()
    record_download_stat("YouTube")
    return True


def fetch_youtube_oembed(url: str) -> Optional[Dict[str, Any]]:
    vid = extract_youtube_id(url)
    if not vid:
        return None
    clean_watch = f"https://www.youtube.com/watch?v={vid}"
    try:
        oembed_url = f"https://www.youtube.com/oembed?url={quote(clean_watch, safe='')}&format=json"
        req = urllib.request.Request(oembed_url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=8) as r:
            d = json.loads(r.read())
            return {
                "title": d.get("title") or "YouTube Video",
                "uploader": d.get("author_name") or "YouTube Creator",
                "platform": "YouTube",
                "no_watermark": False,
                "thumbnail": f"https://i.ytimg.com/vi/{vid}/maxresdefault.jpg",
                "duration": None,
                "duration_string": "",
                "view_count": None,
                "webpage_url": clean_watch,
                "thumbnail_only": True,
                "formats": {"video": [], "audio": []},
            }
    except Exception:
        return {
            "title": "YouTube Video",
            "uploader": "YouTube",
            "platform": "YouTube",
            "no_watermark": False,
            "thumbnail": f"https://i.ytimg.com/vi/{vid}/maxresdefault.jpg",
            "duration": None,
            "duration_string": "",
            "view_count": None,
            "webpage_url": clean_watch,
            "thumbnail_only": True,
            "formats": {"video": [], "audio": []},
        }


def prepare_cookies_file() -> Optional[str]:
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
    anon_key = f"{bucket}:{get_anon_client_hash(request)}"
    now = time.time()
    q = RATE_BUCKETS.setdefault(anon_key, deque())
    while q and now - q[0] > window_sec:
        q.popleft()
    if len(q) >= limit:
        raise HTTPException(status_code=429, detail="Too many requests. Please wait a few seconds.")
    q.append(now)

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
    title="Samiul Media Service",
    version="4.0.0",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS_LIST if ALLOWED_ORIGINS_LIST else ["*"],
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "X-Job-Token", "X-Client-Auth", "Authorization"],
    expose_headers=["Content-Disposition", "Content-Length", "X-Filename"],
)


@app.middleware("http")
async def security_headers_middleware(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["X-XSS-Protection"] = "1; mode=block"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Cross-Origin-Resource-Policy"] = "cross-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=(), payment=()"
    response.headers["Strict-Transport-Security"] = "max-age=63072000; includeSubDomains; preload"
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, private"
    response.headers["Pragma"] = "no-cache"
    return response


# ---------------------------------------------------------------------------
# SSRF Validation, Normalization & Media Helpers
# ---------------------------------------------------------------------------
def validate_public_url(raw_url: str) -> str:
    url = raw_url.strip()
    if not url:
        raise HTTPException(status_code=400, detail="Please enter a valid video or audio link.")
    if len(url) > 2048:
        raise HTTPException(status_code=400, detail="Link is too long.")

    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise HTTPException(status_code=400, detail="Link must start with http:// or https://")
    if parsed.username or parsed.password:
        raise HTTPException(status_code=400, detail="Embedded URL credentials are not allowed.")

    hostname = (parsed.hostname or "").lower().strip()
    blocked_hosts = {"localhost", "127.0.0.1", "0.0.0.0", "::1", "metadata.google.internal"}
    if hostname in blocked_hosts or hostname.endswith((".local", ".internal", ".localhost")):
        raise HTTPException(status_code=400, detail="Private URLs are blocked.")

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


def normalize_media_url(url: str) -> str:
    """Normalize YouTube Shorts / mobile share URLs for fastest reliable extraction."""
    m = re.search(r"(?:youtube\.com/shorts/)([A-Za-z0-9_-]{11})", url)
    if m:
        return f"https://www.youtube.com/watch?v={m.group(1)}"
    return url


def verify_job_token(job: Dict[str, Any], token: Optional[str]):
    expected = job.get("token", "")
    if not token or not expected or not hmac.compare_digest(token, expected):
        raise HTTPException(status_code=403, detail="Unauthorized or expired download session.")


def sanitize_filename(name: str, fallback: str = "Video") -> str:
    cleaned = re.sub(r'[\\/*?:"<>|\r\n\t]+', " ", name or "").strip()
    cleaned = re.sub(r"\s+", " ", cleaned)
    return (cleaned or fallback)[:95]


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


def is_tiktok_url(url: str) -> bool:
    host = (urlparse(url).hostname or "").lower()
    return "tiktok.com" in host


def friendly_media_error(exc: Exception) -> str:
    msg = str(exc)
    low = msg.lower()
    if "sign in to confirm" in low or "confirm you’re not a bot" in low or "confirm you're not a bot" in low:
        return "YouTube requested temporary verification for this video. Please try again in a moment."
    if "private video" in low or "login required" in low:
        return "This video is private or requires login on the source platform."
    if "video unavailable" in low or "unavailable" in low:
        return "This media is unavailable, deleted, or region-restricted."
    if "unsupported url" in low:
        return "Unsupported link. Please paste a direct public video or audio URL."
    return "Could not process this link right now. Please check that the video is public and try again."


def get_active_cookies_file() -> Optional[str]:
    """Checks runtime encrypted vault cookies first, then YTDLP_COOKIES_PATH / YTDLP_COOKIES_B64."""
    vault_cookies = (VAULT_STATE.get("settings") or {}).get("yt_cookies_text", "").strip()
    if vault_cookies:
        try:
            cookie_path = TEMP_ROOT / "_vault_cookies.txt"
            cookie_path.write_text(vault_cookies, encoding="utf-8")
            try:
                os.chmod(cookie_path, 0o600)
            except Exception:
                pass
            return str(cookie_path)
        except Exception:
            pass
    if COOKIES_FILE and Path(COOKIES_FILE).is_file():
        return COOKIES_FILE
    return None


def base_ydl_opts(yt_strategy: Optional[str] = None, use_warp: bool = False) -> Dict[str, Any]:
    """
    Build fast yt-dlp options:
    - Routes YouTube through local Cloudflare WARP userspace SOCKS5 proxy (127.0.0.1:40000) when available
    - Uses bgutil-pot PO-token server + Deno JS solver + optional custom cookies
    """
    cookie_path = get_active_cookies_file()
    custom_proxy = os.getenv("YTDLP_PROXY", "").strip()
    opts: Dict[str, Any] = {
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "geo_bypass": True,
        "nocheckcertificate": True,
        "source_address": "0.0.0.0",
        "socket_timeout": 14,
        "retries": 1,
        "fragment_retries": 2,
        "http_headers": {
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) "
                "Chrome/132.0.0.0 Safari/537.36"
            ),
            "Accept-Language": "en-US,en;q=0.9",
        },
    }

    if custom_proxy:
        opts["proxy"] = custom_proxy
    elif use_warp and warp_proxy_available():
        opts["proxy"] = "socks5://127.0.0.1:40000"

    extractor_args: Dict[str, Any] = {}
    if pot_server_available() and yt_strategy in ("warp_pot", "direct_pot"):
        extractor_args["youtubepot-bgutilhttp"] = {"base_url": ["http://127.0.0.1:4416"]}

    if cookie_path:
        opts["cookiefile"] = cookie_path
        if yt_strategy == "cookie_tv":
            extractor_args["youtube"] = {"player_client": ["tv", "web"]}
    else:
        if yt_strategy == "warp_mobile":
            extractor_args["youtube"] = {"player_client": ["android_vr", "ios", "tv"]}
        elif yt_strategy == "warp_pot":
            extractor_args["youtube"] = {"player_client": ["mweb", "web"]}
        elif yt_strategy == "direct_mobile":
            extractor_args["youtube"] = {"player_client": ["android_vr", "tv_embedded"]}

    if extractor_args:
        opts["extractor_args"] = extractor_args

    if FFMPEG_LOCATION:
        opts["ffmpeg_location"] = FFMPEG_LOCATION
    return opts


def extract_with_resilience(raw_url: str) -> Dict[str, Any]:
    url = normalize_media_url(raw_url)
    has_cookies = bool(get_active_cookies_file())
    has_warp = warp_proxy_available()

    if is_youtube_url(url):
        if has_cookies:
            attempts = [(None, has_warp), ("cookie_tv", False)]
        elif has_warp:
            attempts = [("warp_mobile", True), ("warp_pot", True), ("direct_mobile", False)]
        else:
            attempts = [("direct_mobile", False)]
    else:
        attempts = [(None, False)]

    last_exc: Optional[Exception] = None
    for strat, use_warp in attempts:
        try:
            opts = base_ydl_opts(yt_strategy=strat, use_warp=use_warp)
            opts["skip_download"] = True
            with yt_dlp.YoutubeDL(opts) as ydl:
                info = ydl.extract_info(url, download=False)
                if not info:
                    raise ValueError("Empty media metadata.")
                if "entries" in info and info["entries"]:
                    first = next((e for e in info["entries"] if e), None)
                    if first:
                        info = first
                info["_matched_strategy"] = strat
                return info
        except Exception as exc:
            last_exc = exc
            continue

    raise last_exc or RuntimeError("Failed to analyze link.")


def _is_watermarked(fmt: Dict[str, Any]) -> bool:
    note = str(fmt.get("format_note") or "").lower()
    fid = str(fmt.get("format_id") or "").lower()
    return "watermark" in note or "watermarked" in fid or "wm" == fid


def build_quality_options(info: Dict[str, Any], tiktok_mode: bool = False) -> Dict[str, List[Dict[str, Any]]]:
    raw_formats = info.get("formats") or []
    duration = info.get("duration") or 0

    formats = raw_formats
    if tiktok_mode:
        clean_only = [f for f in raw_formats if not _is_watermarked(f)]
        if clean_only:
            formats = clean_only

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

        no_wm_bonus = 0 if _is_watermarked(f) else 1
        score = (no_wm_bonus, 1 if has_audio and bucket_h <= 720 else 0, 1 if ext == "mp4" else 0, fps, tbr)
        existing = buckets.get(bucket_h)
        if not existing or score > existing["_score"]:
            label_map = {
                2160: ("4K Ultra HD", "4K 2160p"),
                1440: ("2K Quad HD", "2K 1440p"),
                1080: ("Full HD", "1080p"),
                720: ("HD Ready", "720p"),
                480: ("Standard", "480p"),
                360: ("Mobile Fast", "360p"),
                240: ("Data Saver", "240p"),
            }
            tag, res_label = label_map.get(bucket_h, (f"{bucket_h}p HD", f"{bucket_h}p"))
            if tiktok_mode:
                tag = "No Watermark"
            buckets[bucket_h] = {
                "id": f"v_{bucket_h}",
                "mode": "video",
                "height": bucket_h,
                "label": res_label,
                "badge": tag,
                "ext": "MP4",
                "fps": fps if fps >= 50 else None,
                "size_bytes": total_est if total_est > 0 else None,
                "size_text": format_bytes(total_est) or "Best size",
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
                "height": info.get("height") or 2160,
                "label": f"{info.get('height')}p" if info.get("height") else "Max HD",
                "badge": "No Watermark" if tiktok_mode else "Original HD",
                "ext": "MP4",
                "fps": int(round(info.get("fps") or 0)) or None,
                "size_bytes": est_size,
                "size_text": format_bytes(est_size) or "Best size",
                "recommended": True,
            }
        )
    else:
        rec_set = False
        for target_h in (2160, 1080):
            for opt in video_options:
                if opt["height"] == target_h:
                    opt["recommended"] = True
                    rec_set = True
                    break
            if rec_set:
                break
        if not rec_set:
            video_options[0]["recommended"] = True

    def est_audio(kbps: int) -> str:
        if duration and duration > 0:
            return format_bytes(int((kbps * 1000 / 8) * duration)) or "Best size"
        return "Best size"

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
            "badge": "Crystal MP3",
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


def compute_rating_summary() -> Dict[str, Any]:
    items = VAULT_STATE.get("feedbacks") or []
    if not items:
        return {"average": 4.9, "count": 0}
    total = sum(int(i.get("rating", 5)) for i in items)
    return {"average": round(total / len(items), 1), "count": len(items)}


# ---------------------------------------------------------------------------
# Request Models
# ---------------------------------------------------------------------------
class AnalyzeRequest(BaseModel):
    url: str = Field(..., min_length=6, max_length=2048)


class ThumbnailRequest(BaseModel):
    thumbnail_url: str = Field(..., min_length=8, max_length=2048)
    title: str = Field("Thumbnail", max_length=150)
    video_url: Optional[str] = Field(None, max_length=2048)


class DownloadRequest(BaseModel):
    url: str = Field(..., min_length=6, max_length=2048)
    mode: str = Field("video", pattern="^(video|audio)$")
    height: Optional[int] = Field(None, ge=144, le=4320)
    bitrate: Optional[int] = Field(320, ge=0, le=320)
    ext: Optional[str] = Field("mp4", pattern="^(mp4|mp3|m4a)$")
    platform: Optional[str] = Field(None, max_length=40)
    title: Optional[str] = Field(None, max_length=200)


class FeedbackRequest(BaseModel):
    name: str = Field("Guest", max_length=60)
    rating: int = Field(..., ge=1, le=5)
    category: str = Field("General", max_length=40)
    message: str = Field(..., min_length=3, max_length=800)


class AdminLoginRequest(BaseModel):
    password: str = Field(..., min_length=4, max_length=128)


class DonationMethod(BaseModel):
    id: str = Field(..., min_length=1, max_length=40)
    label: str = Field(..., min_length=1, max_length=60)
    number: str = Field(..., min_length=1, max_length=80)
    note: str = Field("", max_length=80)
    color: str = Field("#E2136E", max_length=24)


class AdminSettingsUpdate(BaseModel):
    brand_suffix: Optional[str] = Field(None, min_length=1, max_length=50)
    show_donation: Optional[bool] = None
    donation_title: Optional[str] = Field(None, max_length=180)
    donation_message: Optional[str] = Field(None, max_length=1000)
    donation_methods: Optional[List[DonationMethod]] = None
    show_feedback: Optional[bool] = None
    show_coming_soon: Optional[bool] = None
    announcement_text: Optional[str] = Field(None, max_length=240)
    ga_measurement_id: Optional[str] = Field(None, max_length=40)
    yt_cookies_text: Optional[str] = Field(None, max_length=200000)


class PasswordChangeRequest(BaseModel):
    current_password: str = Field(..., min_length=4, max_length=128)
    new_password: str = Field(..., min_length=6, max_length=128)


class CrmLeadItem(BaseModel):
    id: str = Field(..., min_length=1, max_length=48)
    name: str = Field(..., min_length=1, max_length=80)
    contact: str = Field("", max_length=120)
    source: str = Field("Website", max_length=50)
    stage: str = Field("New Lead", max_length=32)
    value_bdt: int = Field(0, ge=0, le=100_000_000)
    notes: str = Field("", max_length=600)
    created_at: Optional[int] = None


class CrmSyncRequest(BaseModel):
    leads: List[CrmLeadItem] = Field(default_factory=list, max_length=300)


# ---------------------------------------------------------------------------
# Public Endpoints (Origin-Locked + Signed Handshake + Zero Tech Leaks)
# ---------------------------------------------------------------------------
@app.get("/")
@app.get("/api/health")
async def health():
    return {"status": "ok"}


@app.post("/api/s/init")
async def init_session(request: Request):
    """Issues a short-lived signed session token strictly to authorized frontend origins."""
    enforce_origin_lock(request)
    record_visit(request)
    s = VAULT_STATE["settings"]
    return {
        "session_token": create_client_auth_token(request),
        "config": {
            "show_donation": s.get("show_donation", True),
            "donation_title": s.get("donation_title", ""),
            "donation_message": s.get("donation_message", ""),
            "donation_methods": s.get("donation_methods", []),
            "show_feedback": s.get("show_feedback", True),
            "show_coming_soon": s.get("show_coming_soon", True),
            "announcement_text": s.get("announcement_text", ""),
            "ga_measurement_id": s.get("ga_measurement_id", ""),
            "rating_summary": compute_rating_summary(),
        },
    }


@app.post("/api/feedback")
async def submit_feedback(
    payload: FeedbackRequest,
    request: Request,
    x_client_auth: Optional[str] = Header(default=None),
):
    verify_client_auth(request, x_client_auth)
    check_rate_limit(request, bucket="feedback", limit=5, window_sec=120)
    clean_name = re.sub(r"[<>]+", "", payload.name.strip())[:60] or "Guest"
    clean_cat = re.sub(r"[<>]+", "", payload.category.strip())[:40] or "General"
    clean_msg = re.sub(r"[<>]+", "", payload.message.strip())[:800]
    if len(clean_msg) < 3:
        raise HTTPException(status_code=400, detail="Please write a short feedback message.")

    entry = {
        "id": uuid.uuid4().hex[:12],
        "name": clean_name,
        "rating": int(payload.rating),
        "category": clean_cat,
        "message": clean_msg,
        "created_at": int(time.time()),
    }
    VAULT_STATE.setdefault("feedbacks", []).insert(0, entry)
    VAULT_STATE["feedbacks"] = VAULT_STATE["feedbacks"][:200]
    save_vault_state(VAULT_STATE)
    return {"ok": True, "rating_summary": compute_rating_summary()}


def pick_best_thumbnail(info: Dict[str, Any], raw_url: str) -> Optional[str]:
    """Upgrades YouTube thumbnails to 1280x720 maxresdefault.jpg; picks highest-res for FB/all platforms."""
    vid_id = info.get("id")
    if is_youtube_url(raw_url) and vid_id and re.match(r"^[A-Za-z0-9_-]{11}$", str(vid_id)):
        return f"https://i.ytimg.com/vi/{vid_id}/maxresdefault.jpg"
    thumbs = info.get("thumbnails") or []
    best_url = info.get("thumbnail")
    best_area = 0
    for t in thumbs:
        u = t.get("url")
        if not u:
            continue
        area = (t.get("width") or 0) * (t.get("height") or 0)
        if area >= best_area:
            best_area = area
            best_url = u
    return best_url


@app.post("/api/thumbnail")
async def fetch_hd_thumbnail(
    payload: ThumbnailRequest,
    request: Request,
    x_client_auth: Optional[str] = Header(default=None),
):
    """Fetches highest-resolution thumbnail (YouTube maxresdefault / Facebook HD / etc.) with branded rename."""
    verify_client_auth(request, x_client_auth)
    check_rate_limit(request, bucket="thumb", limit=30, window_sec=60)
    thumb_url = validate_public_url(payload.thumbnail_url)
    brand_suffix = (VAULT_STATE["settings"].get("brand_suffix") or "Samiul Downloader").strip()

    candidates = [thumb_url]
    # If YouTube maxresdefault returns 404 for older videos, gracefully cascade to sddefault -> hqdefault
    if "i.ytimg.com/vi/" in thumb_url and "maxresdefault.jpg" in thumb_url:
        candidates.append(thumb_url.replace("maxresdefault.jpg", "sddefault.jpg"))
        candidates.append(thumb_url.replace("maxresdefault.jpg", "hqdefault.jpg"))

    def _download_img():
        last_err = None
        for u in candidates:
            try:
                req = urllib.request.Request(
                    u,
                    headers={
                        "User-Agent": (
                            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                            "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36"
                        )
                    },
                )
                with urllib.request.urlopen(req, timeout=15) as resp:
                    data = resp.read(15 * 1024 * 1024)
                    ctype = resp.headers.get("Content-Type", "image/jpeg").split(";")[0].strip()
                    if data and len(data) > 1000:
                        return data, ctype
            except Exception as e:
                last_err = e
                continue
        raise last_err or RuntimeError("Thumbnail unavailable.")

    try:
        img_bytes, ctype = await asyncio.to_thread(_download_img)
    except Exception:
        raise HTTPException(status_code=422, detail="Could not fetch HD thumbnail for this link.")

    ext = ".png" if "png" in ctype else ".webp" if "webp" in ctype else ".jpg"
    clean_title = sanitize_filename(payload.title or "Thumbnail")
    filename = (
        f"{clean_title} - Thumbnail ({brand_suffix}){ext}"
        if brand_suffix
        else f"{clean_title} - Thumbnail{ext}"
    )
    ascii_fb = re.sub(r"[^\x20-\x7E]+", "_", filename).replace('"', "")
    encoded_utf8 = quote(filename)

    return Response(
        content=img_bytes,
        media_type=ctype,
        headers={
            "Content-Disposition": f'attachment; filename="{ascii_fb}"; filename*=UTF-8\'\'{encoded_utf8}',
            "X-Filename": encoded_utf8,
            "Cache-Control": "no-store, private",
        },
    )


@app.post("/api/analyze")
async def analyze_media(
    payload: AnalyzeRequest,
    request: Request,
    x_client_auth: Optional[str] = Header(default=None),
):
    verify_client_auth(request, x_client_auth)
    check_rate_limit(request, bucket="analyze", limit=30, window_sec=60)
    url = validate_public_url(payload.url)
    tiktok = is_tiktok_url(url)

    # Fast, zero-cookie YouTube 4K extraction via RapidAPI YTStream when configured
    if is_youtube_url(url) and RAPIDAPI_KEY:
        vid = extract_youtube_id(url)
        if vid:
            try:
                rdata = await asyncio.to_thread(fetch_youtube_rapidapi, vid)
                if rdata:
                    return build_rapidapi_analyze_response(rdata, vid)
            except Exception:
                pass

    try:
        info = await asyncio.to_thread(extract_with_resilience, url)
    except Exception as exc:
        # Even if YouTube video stream is temporarily rate-limited, STILL return HD Thumbnail via oEmbed!
        if is_youtube_url(url):
            fallback = await asyncio.to_thread(fetch_youtube_oembed, url)
            if fallback:
                fallback["notice"] = friendly_media_error(exc)
                return fallback
        raise HTTPException(status_code=422, detail=friendly_media_error(exc))

    qualities = build_quality_options(info, tiktok_mode=tiktok)
    thumbnail = pick_best_thumbnail(info, url)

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
        "title": info.get("title") or "Untitled Video",
        "uploader": info.get("uploader") or info.get("channel") or nice_platform or "Creator",
        "platform": nice_platform,
        "no_watermark": tiktok,
        "thumbnail": thumbnail,
        "duration": duration,
        "duration_string": format_duration(duration) or info.get("duration_string") or "",
        "view_count": info.get("view_count"),
        "webpage_url": info.get("webpage_url") or url,
        "formats": qualities,
    }


def _run_download_job(job_id: str, raw_url: str, req: DownloadRequest):
    job = JOBS[job_id]
    job_dir = TEMP_ROOT / job_id
    job_dir.mkdir(parents=True, exist_ok=True)
    url = normalize_media_url(raw_url)
    tiktok = is_tiktok_url(url)
    brand_suffix = (VAULT_STATE["settings"].get("brand_suffix") or "Samiul Downloader").strip()

    # Fast zero-cookie YouTube 4K/MP3 download via RapidAPI YTStream + FFmpeg lossless mux
    if is_youtube_url(url) and RAPIDAPI_KEY:
        vid = extract_youtube_id(url)
        if vid:
            try:
                if _run_rapidapi_youtube_download(job_id, vid, req):
                    return
            except Exception as exc:
                shutil.rmtree(job_dir, ignore_errors=True)
                job["status"] = "error"
                job["stage"] = "Unable to complete"
                job["error"] = str(exc)[:220] or "YouTube download failed."
                job["updated_at"] = time.time()
                return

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
            job["stage"] = "Fetching ultra-HD stream..."
            job["progress"] = (
                min(88.0, round(pct * 0.88, 1)) if total else min(78.0, job.get("progress", 6.0) + 2.0)
            )
            job["speed_text"] = f"{format_bytes(speed)}/s" if speed else None
            job["eta_seconds"] = int(eta) if eta is not None else None
        elif status == "finished":
            job["status"] = "merging"
            job["stage"] = "Finalizing studio quality..."
            job["progress"] = 92.0
            job["speed_text"] = None
            job["eta_seconds"] = 0

    def postprocessor_hook(d: Dict[str, Any]):
        job["updated_at"] = time.time()
        if d.get("status") == "started":
            job["status"] = "merging"
            job["stage"] = "Packaging crisp media..."
            job["progress"] = 95.0
        elif d.get("status") == "finished":
            job["progress"] = 98.0

    has_cookies = bool(get_active_cookies_file())
    has_warp = warp_proxy_available()
    if is_youtube_url(url):
        if has_cookies:
            attempts = [(None, has_warp), ("cookie_tv", False)]
        elif has_warp:
            attempts = [("warp_mobile", True), ("warp_pot", True), ("direct_mobile", False)]
        else:
            attempts = [("direct_mobile", False)]
    else:
        attempts = [(None, False)]
    last_exc: Optional[Exception] = None

    for strat, use_warp in attempts:
        for leftover in job_dir.iterdir():
            try:
                leftover.unlink()
            except Exception:
                pass

        opts = base_ydl_opts(yt_strategy=strat, use_warp=use_warp)
        opts["outtmpl"] = str(job_dir / "media_%(id)s.%(ext)s")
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
            if tiktok:
                opts["format"] = (
                    "best[format_note!*=watermark][ext=mp4]/"
                    "best[format_note!*=watermark]/"
                    "bestvideo+bestaudio/best"
                )
            elif h:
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
            job["stage"] = "Connecting securely..."
            job["progress"] = 8.0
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
            original_title = sanitize_filename(
                (getattr(req, "title", None) or "").strip() or info.get("title") or "Video"
            )
            download_name = (
                f"{original_title} ({brand_suffix}){final_file.suffix}"
                if brand_suffix
                else f"{original_title}{final_file.suffix}"
            )

            job["status"] = "ready"
            job["stage"] = "Transferring securely to your device..."
            job["progress"] = 100.0
            job["file_path"] = str(final_file)
            job["filename"] = download_name
            job["filesize"] = final_file.stat().st_size
            job["filesize_text"] = format_bytes(final_file.stat().st_size)
            job["updated_at"] = time.time()

            record_download_stat(req.platform or info.get("extractor_key") or "Media")
            return
        except Exception as exc:
            last_exc = exc
            continue

    shutil.rmtree(job_dir, ignore_errors=True)
    job["status"] = "error"
    job["stage"] = "Unable to complete"
    job["error"] = friendly_media_error(last_exc or RuntimeError("Download failed."))
    job["updated_at"] = time.time()


async def _queued_worker(job_id: str, url: str, req: DownloadRequest):
    async with DOWNLOAD_SEMAPHORE:
        await asyncio.to_thread(_run_download_job, job_id, url, req)


@app.post("/api/download")
async def start_download(
    payload: DownloadRequest,
    request: Request,
    x_client_auth: Optional[str] = Header(default=None),
):
    verify_client_auth(request, x_client_auth)
    check_rate_limit(request, bucket="download", limit=15, window_sec=60)
    url = validate_public_url(payload.url)
    job_id = uuid.uuid4().hex[:16]
    job_token = secrets.token_urlsafe(24)
    now = time.time()

    JOBS[job_id] = {
        "job_id": job_id,
        "token": job_token,
        "status": "queued",
        "stage": "Starting secure transfer...",
        "progress": 4.0,
        "speed_text": None,
        "eta_seconds": None,
        "filename": None,
        "filesize": None,
        "filesize_text": None,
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
    x_client_auth: Optional[str] = Header(default=None),
    x_job_token: Optional[str] = Header(default=None),
):
    verify_client_auth(request, x_client_auth)
    job = JOBS.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Download session expired.")
    verify_job_token(job, x_job_token)
    return {
        "job_id": job["job_id"],
        "status": job["status"],
        "stage": job["stage"],
        "progress": job["progress"],
        "speed_text": job.get("speed_text"),
        "eta_seconds": job.get("eta_seconds"),
        "filename": job.get("filename"),
        "filesize": job.get("filesize"),
        "filesize_text": job.get("filesize_text"),
        "error": job.get("error"),
    }


@app.get("/api/files/{job_id}")
async def download_file(
    job_id: str,
    request: Request,
    x_client_auth: Optional[str] = Header(default=None),
    x_job_token: Optional[str] = Header(default=None),
):
    """Strictly header-authenticated Blob fetch — NEVER exposes raw download links to external hotlinkers."""
    verify_client_auth(request, x_client_auth)
    job = JOBS.get(job_id)
    if not job or job.get("status") != "ready":
        raise HTTPException(status_code=404, detail="File expired or not ready.")
    verify_job_token(job, x_job_token)

    filename = job.get("filename") or "Samiul_Downloader.mp4"
    ascii_fallback = re.sub(r"[^\x20-\x7E]+", "_", filename).replace('"', "")
    if not ascii_fallback.strip("_"):
        ext_guess = Path(filename).suffix or ".mp4"
        ascii_fallback = f"Samiul_Downloader{ext_guess}"
    encoded_utf8 = quote(filename)

    headers = {
        "Content-Disposition": f'attachment; filename="{ascii_fallback}"; filename*=UTF-8\'\'{encoded_utf8}',
        "X-Filename": encoded_utf8,
        "Cache-Control": "no-store, no-cache, private",
    }

    # Ultra-fast direct real-time streaming proxy (zero double-wait, zero Render disk bottleneck!)
    remote_url = job.get("remote_stream_url")
    if remote_url:
        def iter_remote_chunks():
            req_r = urllib.request.Request(
                remote_url,
                headers={
                    "User-Agent": (
                        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36"
                    )
                },
            )
            with urllib.request.urlopen(req_r, timeout=45) as resp:
                while True:
                    chunk = resp.read(262144)  # 256 KB ultra-fast chunks
                    if not chunk:
                        break
                    yield chunk

        return StreamingResponse(
            iter_remote_chunks(),
            media_type="application/octet-stream",
            headers=headers,
        )

    file_path = Path(job.get("file_path") or "")
    if not file_path.is_file():
        raise HTTPException(status_code=404, detail="File expired.")

    return FileResponse(path=str(file_path), media_type="application/octet-stream", headers=headers)


# ---------------------------------------------------------------------------
# Hidden Encrypted Admin Vault & CRM Endpoints (/api/vault/*)
# ---------------------------------------------------------------------------
@app.post("/api/vault/login")
async def vault_login(payload: AdminLoginRequest, request: Request):
    enforce_origin_lock(request)
    check_rate_limit(request, bucket="vault_login", limit=8, window_sec=300)
    chash = get_anon_client_hash(request)
    now = time.time()
    lock_rec = ADMIN_LOCKOUTS.get(chash)
    if lock_rec and lock_rec.get("until", 0) > now:
        wait_min = max(1, int((lock_rec["until"] - now) // 60) + 1)
        raise HTTPException(
            status_code=429,
            detail=f"Vault locked for security after failed attempts. Try again in {wait_min} min.",
        )

    if not verify_password(payload.password, VAULT_STATE["admin_auth"]):
        fails = (lock_rec.get("fails", 0) if lock_rec else 0) + 1
        until = now + 900 if fails >= 5 else 0
        ADMIN_LOCKOUTS[chash] = {"fails": fails, "until": until}
        raise HTTPException(status_code=401, detail="Invalid password.")

    ADMIN_LOCKOUTS.pop(chash, None)
    return {"token": create_admin_token(), "expires_in": ADMIN_SESSION_TTL}


@app.get("/api/vault/overview")
async def vault_overview(
    request: Request,
    authorization: Optional[str] = Header(default=None),
):
    enforce_origin_lock(request)
    verify_admin_token(authorization)
    an = VAULT_STATE.get("analytics", default_vault_state()["analytics"])
    if an.get("today_date") != today_key():
        an["today_date"] = today_key()
        an["today_visits"] = 0
    safe_settings = {k: v for k, v in VAULT_STATE["settings"].items() if k != "yt_cookies_text"}
    return {
        "settings": safe_settings,
        "feedbacks": VAULT_STATE.get("feedbacks", []),
        "crm_leads": VAULT_STATE.get("crm_leads", []),
        "rating_summary": compute_rating_summary(),
        "analytics": an,
        "diagnostics": {
            "status": "online",
            "ytdlp_version": getattr(yt_dlp.version, "__version__", "unknown"),
            "ffmpeg_ready": bool(FFMPEG_LOCATION),
            "rapidapi_ready": bool(RAPIDAPI_KEY),
            "pot_provider_active": pot_server_available(),
            "warp_proxy_active": warp_proxy_available(),
            "deno_ready": bool(shutil.which("deno")),
            "cookies_configured": bool(get_active_cookies_file()),
            "uptime_seconds": int(time.time() - APP_START_TIME),
            "active_jobs": sum(
                1 for j in JOBS.values() if j.get("status") in ("queued", "downloading", "merging")
            ),
            "encrypted_store": True,
            "brute_force_shield": True,
        },
    }


@app.put("/api/vault/crm")
async def vault_sync_crm(
    payload: CrmSyncRequest,
    request: Request,
    authorization: Optional[str] = Header(default=None),
):
    enforce_origin_lock(request)
    verify_admin_token(authorization)
    cleaned = []
    for item in payload.leads[:300]:
        d = item.model_dump()
        d["name"] = re.sub(r"[<>]+", "", d["name"].strip())[:80]
        d["contact"] = re.sub(r"[<>]+", "", d["contact"].strip())[:120]
        d["notes"] = re.sub(r"[<>]+", "", d["notes"].strip())[:600]
        d["created_at"] = d.get("created_at") or int(time.time())
        cleaned.append(d)
    VAULT_STATE["crm_leads"] = cleaned
    save_vault_state(VAULT_STATE)
    return {"ok": True, "crm_leads": cleaned}


@app.put("/api/vault/settings")
async def vault_update_settings(
    payload: AdminSettingsUpdate,
    request: Request,
    authorization: Optional[str] = Header(default=None),
):
    enforce_origin_lock(request)
    verify_admin_token(authorization)
    s = VAULT_STATE["settings"]
    data = payload.model_dump(exclude_none=True)
    if "donation_methods" in data:
        data["donation_methods"] = [
            m if isinstance(m, dict) else m.model_dump() for m in data["donation_methods"]
        ]
    s.update(data)
    save_vault_state(VAULT_STATE)
    return {"ok": True, "settings": s}


@app.delete("/api/vault/feedback/{feedback_id}")
async def vault_delete_feedback(
    feedback_id: str,
    request: Request,
    authorization: Optional[str] = Header(default=None),
):
    enforce_origin_lock(request)
    verify_admin_token(authorization)
    before = len(VAULT_STATE.get("feedbacks", []))
    VAULT_STATE["feedbacks"] = [
        f for f in VAULT_STATE.get("feedbacks", []) if f.get("id") != feedback_id
    ]
    if len(VAULT_STATE["feedbacks"]) != before:
        save_vault_state(VAULT_STATE)
    return {"ok": True, "rating_summary": compute_rating_summary()}


@app.post("/api/vault/password")
async def vault_change_password(
    payload: PasswordChangeRequest,
    request: Request,
    authorization: Optional[str] = Header(default=None),
):
    enforce_origin_lock(request)
    verify_admin_token(authorization)
    if not verify_password(payload.current_password, VAULT_STATE["admin_auth"]):
        raise HTTPException(status_code=400, detail="Current password is incorrect.")
    VAULT_STATE["admin_auth"] = hash_password(payload.new_password)
    save_vault_state(VAULT_STATE)
    return {"ok": True, "token": create_admin_token()}
