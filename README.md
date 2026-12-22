# Samiul Downloader

Studio-quality, ad-free multi-platform video (up to 4K MP4) and audio (320 kbps MP3 / M4A) downloader crafted for **Samiul Fahim (ATS 25 Media & Marketing)**.

## Stack (100% Free Hosting Ready)
- **Frontend:** React 19 + Vite + Custom Obsidian-Glass CSS + Lucide Icons → deploys free on **GitHub Pages** (`.github/workflows/deploy-pages.yml`).
- **Backend:** FastAPI + `yt-dlp` + `FFmpeg` + Node.js in Docker → deploys free on **Render.com** (`render.yaml` / `backend/Dockerfile`, no credit card required).

## Quick Deploy (Free)
1. Push this repo to GitHub (`samiul-fahim/samiul-downloader`).
2. On **Render.com**: Click **New + → Web Service** (or Blueprint) → select this GitHub repo → **Free** plan → Deploy. Copy your live backend URL (e.g. `https://samiul-downloader-api.onrender.com`).
3. On **GitHub repo Settings → Secrets and variables → Actions → Variables**: Add `VITE_API_BASE_URL` = your Render backend URL.
4. On **GitHub repo Settings → Pages**: Set Source to **GitHub Actions**. Push or re-run the workflow — your live site is up at `https://samiul-fahim.github.io/samiul-downloader/`!

## Optional: YouTube Bot-Check Cookies (If Ever Needed on Free Cloud IP)
If YouTube ever asks the Render server IP for verification, export your browser `cookies.txt`, Base64-encode it, and add it as `YTDLP_COOKIES_B64` in Render → Environment Variables.
