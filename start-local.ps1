# Samiul Downloader — One-Click Local Launcher (Windows PowerShell)
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "Starting Samiul Downloader (Backend + Frontend)..." -ForegroundColor Green

# Reuse existing FFmpeg & Node from D:\CLOUDE WORK\_tools
if (Test-Path "D:\CLOUDE WORK\_tools\ffmpeg\bin") {
    $env:PATH = "D:\CLOUDE WORK\_tools\ffmpeg\bin;$env:PATH"
}
if (Test-Path "D:\CLOUDE WORK\_tools\node") {
    $env:PATH = "D:\CLOUDE WORK\_tools\node;$env:PATH"
}

Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$Root\backend'; python -m uvicorn main:app --host 127.0.0.1 --port 8000"
Start-Sleep -Seconds 2
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$Root\frontend'; npm.cmd run dev"

Write-Host "Open http://localhost:5173 in your browser!" -ForegroundColor Cyan
