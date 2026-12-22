import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BadgeCheck,
  BellRing,
  Bot,
  CheckCircle2,
  Clipboard,
  Clock,
  Crown,
  Download,
  ExternalLink,
  EyeOff,
  Film,
  Flame,
  Github,
  Globe,
  KeyRound,
  Layers,
  Link2,
  Loader2,
  Lock,
  Mail,
  Monitor,
  Moon,
  Music,
  RefreshCw,
  Scissors,
  Server,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  Wand2,
  X,
  Youtube,
  Zap,
} from 'lucide-react';
import { BRAND, PLATFORMS, getApiBaseUrl, setApiBaseUrl } from './config';
import { detectPlatform, formatViews, isValidHttpUrl } from './utils/platform';

const HISTORY_KEY = 'samiul_downloader_history_v2';
const THEME_KEY = 'samiul_downloader_theme';

function loadHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [themeMode, setThemeMode] = useState(() => {
    try {
      return localStorage.getItem(THEME_KEY) || 'dark';
    } catch {
      return 'dark';
    }
  });

  const [apiBase, setApiBase] = useState(() => getApiBaseUrl());
  const [engineState, setEngineState] = useState('waking');
  const [engineInfo, setEngineInfo] = useState(null);

  const [url, setUrl] = useState('');
  const [placeholder, setPlaceholder] = useState('Paste video or audio link...');
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState('');
  const [media, setMedia] = useState(null);
  const [activeMode, setActiveMode] = useState('video');

  const [job, setJob] = useState(null);
  const [activeFormatId, setActiveFormatId] = useState(null);
  const autoTriggeredJobRef = useRef(null);
  const pollTimerRef = useRef(null);
  const inputRef = useRef(null);

  const [history, setHistory] = useState(loadHistory);
  const [modal, setModal] = useState(null);
  const [settingsInput, setSettingsInput] = useState(apiBase);

  const detectedPlatform = useMemo(() => detectPlatform(url), [url]);
  const urlIsValid = useMemo(() => isValidHttpUrl(url), [url]);

  useEffect(() => {
    const apply = () => {
      const resolved =
        themeMode === 'system'
          ? window.matchMedia('(prefers-color-scheme: light)').matches
            ? 'light'
            : 'dark'
          : themeMode;
      document.documentElement.setAttribute('data-theme', resolved);
    };
    apply();
    try {
      localStorage.setItem(THEME_KEY, themeMode);
    } catch {
      // ignore
    }
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [themeMode]);

  const apiUrl = useCallback((path) => `${apiBase}${path}`, [apiBase]);

  const checkEngineHealth = useCallback(async () => {
    setEngineState('waking');
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 45000);
    try {
      const res = await fetch(apiUrl('/api/health'), { signal: controller.signal });
      clearTimeout(timeoutId);
      if (!res.ok) throw new Error('Health check failed');
      const data = await res.json();
      setEngineInfo(data);
      setEngineState('online');
    } catch {
      clearTimeout(timeoutId);
      setEngineState('offline');
    }
  }, [apiUrl]);

  useEffect(() => {
    checkEngineHealth();
  }, [checkEngineHealth]);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    };
  }, []);

  const cycleTheme = () => {
    setThemeMode((prev) => (prev === 'dark' ? 'light' : prev === 'light' ? 'system' : 'dark'));
  };

  const pushHistory = (item) => {
    setHistory((prev) => {
      const filtered = prev.filter((x) => x.url !== item.url);
      const next = [item, ...filtered].slice(0, 6);
      try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const clearHistory = () => {
    setHistory([]);
    try {
      localStorage.removeItem(HISTORY_KEY);
    } catch {
      // ignore
    }
  };

  const handlePaste = async () => {
    setError('');
    try {
      const text = await navigator.clipboard.readText();
      if (text && text.trim()) {
        setUrl(text.trim());
        inputRef.current?.focus();
      }
    } catch {
      setError('Tap inside the link box and press Paste (Ctrl+V) directly.');
      inputRef.current?.focus();
    }
  };

  const analyzeUrl = async (targetUrl) => {
    const clean = (targetUrl ?? url).trim();
    if (!isValidHttpUrl(clean)) {
      setError('Please enter a valid video or audio URL starting with https://');
      return;
    }

    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }

    setError('');
    setAnalyzing(true);
    setJob(null);
    setActiveFormatId(null);

    try {
      const res = await fetch(apiUrl('/api/analyze'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: clean }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || `Server responded with status ${res.status}`);
      }

      setMedia(data);
      setActiveMode(data.formats?.video?.length ? 'video' : 'audio');
      setEngineState('online');

      pushHistory({
        url: clean,
        title: data.title,
        thumbnail: data.thumbnail,
        platform: data.platform,
      });
    } catch (err) {
      const msg = err?.message || 'Unable to analyze this URL.';
      if (msg.includes('Failed to fetch') || msg.includes('NetworkError')) {
        setError(
          'The free cloud engine is waking up or unreachable. Wait ~30 seconds and hit Analyze again.'
        );
        setEngineState('offline');
      } else {
        setError(msg);
      }
    } finally {
      setAnalyzing(false);
    }
  };

  const handleAnalyzeSubmit = (e) => {
    e.preventDefault();
    analyzeUrl(url);
  };

  const triggerFileDownload = useCallback(
    (downloadPath, filename) => {
      const link = document.createElement('a');
      link.href = apiUrl(downloadPath);
      if (filename) link.download = filename;
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    },
    [apiUrl]
  );

  const startFormatDownload = async (option) => {
    if (!media) return;
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }

    setError('');
    setActiveFormatId(option.id);
    autoTriggeredJobRef.current = null;
    setJob({
      status: 'queued',
      stage: 'Initializing encrypted session...',
      progress: 4,
      optionLabel: `${option.label} ${option.ext}`,
    });

    try {
      const res = await fetch(apiUrl('/api/download'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: media.webpage_url || url.trim(),
          mode: option.mode,
          height: option.height || null,
          bitrate: option.bitrate ?? 320,
          ext: (option.ext || 'mp4').toLowerCase(),
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || 'Could not start download job.');
      }

      const jobId = data.job_id;
      const jobToken = data.token;

      const poll = async () => {
        try {
          const jr = await fetch(apiUrl(`/api/jobs/${jobId}`), {
            headers: jobToken ? { 'X-Job-Token': jobToken } : {},
          });
          if (!jr.ok) return;
          const statusData = await jr.json();
          setJob((prev) => ({ ...prev, ...statusData }));

          if (statusData.status === 'ready') {
            clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
            setActiveFormatId(null);
            if (autoTriggeredJobRef.current !== jobId && statusData.download_url) {
              autoTriggeredJobRef.current = jobId;
              triggerFileDownload(statusData.download_url, statusData.filename);
            }
          } else if (statusData.status === 'error') {
            clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
            setActiveFormatId(null);
            setError(statusData.error || 'Download failed on the engine.');
          }
        } catch {
          // wait for next poll tick
        }
      };

      poll();
      pollTimerRef.current = setInterval(poll, 1100);
    } catch (err) {
      setActiveFormatId(null);
      setJob(null);
      setError(err?.message || 'Failed to start download.');
    }
  };

  const handleSaveApiSettings = (e) => {
    e.preventDefault();
    const saved = setApiBaseUrl(settingsInput);
    setApiBase(saved);
    setModal(null);
  };

  const activeOptions = media ? media.formats?.[activeMode] || [] : [];

  return (
    <div className="app-shell">
      {/* Ambient Flagship Backdrop */}
      <div className="ambient-backdrop" aria-hidden="true">
        <div className="ambient-grid" />
        <div className="orb orb-lime" />
        <div className="orb orb-cyan" />
        <div className="orb orb-violet" />
      </div>

      {/* Header */}
      <header className="header">
        <div className="container header-inner">
          <a href="#" className="brand-link" aria-label={BRAND.fullName}>
            <span className="brand-mark">
              <Download size={19} strokeWidth={2.6} />
            </span>
            <span className="brand-text">
              <span className="wordmark">
                {BRAND.wordmark}
                <span className="wordmark-dot">.</span>
              </span>
              <span className="product-tag">{BRAND.product}</span>
            </span>
          </a>

          <nav className="header-nav" aria-label="Primary Navigation">
            <a href="#platforms" className="nav-link">
              Platforms
            </a>
            <a href="#security" className="nav-link">
              Security
            </a>
            <a href="#coming-soon" className="nav-link soon-link">
              v2.0 Soon
            </a>
            <a href="#creator" className="nav-link">
              Samiul Fahim
            </a>
          </nav>

          <div className="header-actions">
            <button
              type="button"
              className="status-pill"
              onClick={() => {
                setSettingsInput(apiBase);
                setModal('settings');
              }}
              title="Backend engine status & API settings"
            >
              <span className={`status-dot ${engineState}`} />
              <span className="status-label">
                {engineState === 'online'
                  ? 'Engine Live'
                  : engineState === 'waking'
                  ? 'Waking...'
                  : 'Reconnect'}
              </span>
            </button>

            <a
              href={BRAND.creator.links.youtube}
              target="_blank"
              rel="noopener noreferrer"
              className="icon-btn"
              title="Samiul Fahim on YouTube"
              aria-label="YouTube"
            >
              <Youtube size={17} />
            </a>

            <button
              type="button"
              className="icon-btn"
              onClick={cycleTheme}
              title={`Theme: ${themeMode}`}
              aria-label={`Switch theme (current: ${themeMode})`}
            >
              {themeMode === 'dark' ? (
                <Moon size={17} />
              ) : themeMode === 'light' ? (
                <Sun size={17} />
              ) : (
                <Monitor size={17} />
              )}
            </button>

            <button
              type="button"
              className="icon-btn"
              onClick={() => {
                setSettingsInput(apiBase);
                setModal('settings');
              }}
              title="API Server Settings"
              aria-label="API Server Settings"
            >
              <Settings size={17} />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="container">
        <section className="hero">
          <div className="kicker">
            <Sparkles size={13} />
            <span>ZERO ADS · ZERO LOGS · BY SAMIUL FAHIM</span>
          </div>

          <h1 className="hero-title">
            Download any video at <span className="hero-highlight">studio quality.</span>
          </h1>

          <p className="hero-sub">
            Save crisp 4K/1080p MP4 videos and 320 kbps MP3 audio from YouTube, Facebook,
            Instagram, TikTok, X, and 12+ platforms — ultra-fast, ad-free, and 100% private.
          </p>

          {/* Luminous Border Workspace Card */}
          <div className="workspace-frame">
            <div className="workspace-card">
              <div className="workspace-top">
                <span className="workspace-label">
                  <Zap size={15} />
                  Drop your link — instant HD & MP3 extraction
                </span>

                {detectedPlatform ? (
                  <span className="detected-badge">
                    <span
                      className="detected-dot"
                      style={{ backgroundColor: detectedPlatform.color }}
                    />
                    {detectedPlatform.name} detected
                  </span>
                ) : (
                  <span
                    className="pill"
                    style={{ fontSize: '0.68rem', padding: '3px 9px' }}
                  >
                    <Lock size={11} />
                    Encrypted Session
                  </span>
                )}
              </div>

              <form className="url-form" onSubmit={handleAnalyzeSubmit}>
                <div className="input-wrap">
                  <Link2 size={18} className="input-icon" />
                  <input
                    ref={inputRef}
                    type="url"
                    className="url-input"
                    value={url}
                    onChange={(e) => {
                      setUrl(e.target.value);
                      if (error) setError('');
                    }}
                    placeholder={placeholder}
                    aria-label="Media URL"
                    autoComplete="off"
                    spellCheck="false"
                  />
                  {url ? (
                    <button
                      type="button"
                      className="inline-btn"
                      onClick={() => {
                        setUrl('');
                        setError('');
                        inputRef.current?.focus();
                      }}
                      title="Clear URL"
                    >
                      <X size={15} />
                    </button>
                  ) : (
                    <button type="button" className="inline-btn" onClick={handlePaste}>
                      <Clipboard size={14} />
                      <span>Paste</span>
                    </button>
                  )}
                </div>

                <button
                  type="submit"
                  className="analyze-btn"
                  disabled={analyzing || !urlIsValid}
                >
                  {analyzing ? (
                    <>
                      <Loader2 size={18} className="spin" />
                      <span>Analyzing...</span>
                    </>
                  ) : (
                    <>
                      <span>Analyze</span>
                      <ArrowRight size={18} />
                    </>
                  )}
                </button>
              </form>

              <div className="workspace-meta">
                <span className="trust-item">
                  <ShieldCheck size={15} />
                  Zero tracking · Token-locked files · Auto-purged in 10 min
                </span>
                <span>Use only content you have permission to save.</span>
              </div>

              {engineState === 'waking' && !error && (
                <div className="alert-box info">
                  <div className="alert-left">
                    <Loader2 size={17} className="spin" style={{ flexShrink: 0, marginTop: 2 }} />
                    <div>
                      <strong>Warming up studio cloud engine...</strong> First request after idle
                      wakes the free server in ~25–45 seconds, then runs at full speed.
                    </div>
                  </div>
                </div>
              )}

              {error && (
                <div className="alert-box error" role="alert">
                  <div className="alert-left">
                    <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>{error}</span>
                  </div>
                  <button
                    type="button"
                    className="text-btn"
                    onClick={() => setError('')}
                    aria-label="Dismiss error"
                  >
                    <X size={16} />
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Instant Value Proof Strip */}
          <div className="metrics-strip">
            <div className="metric-chip">
              <div className="metric-val">4K · 60fps</div>
              <div className="metric-lbl">Lossless FFmpeg Mux</div>
            </div>
            <div className="metric-chip">
              <div className="metric-val">320 kbps</div>
              <div className="metric-lbl">Studio MP3 & M4A</div>
            </div>
            <div className="metric-chip">
              <div className="metric-val">0 Ads</div>
              <div className="metric-lbl">Zero Popups Forever</div>
            </div>
            <div className="metric-chip">
              <div className="metric-val">100% Private</div>
              <div className="metric-lbl">Zero-Log · Auto-Purge</div>
            </div>
          </div>

          {/* Media Result Studio Panel */}
          {media && (
            <div className="result-panel" id="results">
              <div className="media-header">
                <div className="thumb-box">
                  {media.thumbnail ? (
                    <img src={media.thumbnail} alt={media.title} referrerPolicy="no-referrer" />
                  ) : (
                    <div className="thumb-placeholder">
                      <Film size={32} />
                    </div>
                  )}
                  {media.duration_string && (
                    <span className="duration-badge">{media.duration_string}</span>
                  )}
                </div>

                <div className="media-info">
                  <div>
                    <div className="media-badges">
                      <span className="pill accent">{media.platform}</span>
                      {media.formats?.video?.[0]?.label && (
                        <span className="pill">Max {media.formats.video[0].label}</span>
                      )}
                      {engineInfo?.ffmpeg_ready && <span className="pill">FFmpeg Mux Ready</span>}
                    </div>
                    <h2 className="media-title">{media.title}</h2>
                  </div>

                  <div className="media-sub">
                    <span>{media.uploader}</span>
                    {formatViews(media.view_count) && (
                      <span>· {formatViews(media.view_count)}</span>
                    )}
                    {media.webpage_url && (
                      <a
                        href={media.webpage_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="media-sub-link"
                      >
                        <span>Original</span>
                        <ExternalLink size={13} />
                      </a>
                    )}
                  </div>
                </div>
              </div>

              <div className="formats-body">
                <div className="mode-bar">
                  <div className="segmented" role="tablist" aria-label="Format type">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeMode === 'video'}
                      className={`seg-btn ${activeMode === 'video' ? 'active' : ''}`}
                      onClick={() => setActiveMode('video')}
                    >
                      <Film size={15} />
                      <span>Video (MP4)</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeMode === 'audio'}
                      className={`seg-btn ${activeMode === 'audio' ? 'active' : ''}`}
                      onClick={() => setActiveMode('audio')}
                    >
                      <Music size={15} />
                      <span>Audio (MP3 / M4A)</span>
                    </button>
                  </div>

                  <span className="section-note">
                    Tap any quality card to save immediately
                  </span>
                </div>

                <div className="format-grid">
                  {activeOptions.map((opt) => {
                    const isBusy = activeFormatId === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        className={`quality-card ${opt.recommended ? 'recommended' : ''}`}
                        disabled={Boolean(activeFormatId)}
                        onClick={() => startFormatDownload(opt)}
                      >
                        <div className="quality-top">
                          <span className="quality-res">{opt.label}</span>
                          <span className="ext-chip">
                            {opt.fps ? `${opt.fps}fps · ` : ''}
                            {opt.ext}
                          </span>
                        </div>

                        <div className="quality-meta">
                          <span>{opt.badge}</span>
                          <span style={{ fontFamily: 'var(--font-mono)' }}>{opt.size_text}</span>
                        </div>

                        <div className="dl-row">
                          {opt.recommended ? (
                            <span className="rec-tag">
                              <Crown size={12} />
                              BEST PICK
                            </span>
                          ) : (
                            <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>
                              {opt.needs_merge ? 'HD Mux' : 'Direct'}
                            </span>
                          )}

                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                            {isBusy ? (
                              <Loader2 size={14} className="spin" />
                            ) : (
                              <Download size={14} />
                            )}
                            <span>{isBusy ? 'Working' : 'Save'}</span>
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Live Encrypted Job Progress */}
                {job && (
                  <div className="job-panel">
                    <div className="job-head">
                      <span className="job-stage">
                        {job.status === 'ready' ? (
                          <CheckCircle2 size={18} color="#22c55e" />
                        ) : job.status === 'error' ? (
                          <AlertCircle size={18} color="#ff4d6d" />
                        ) : (
                          <Loader2 size={18} className="spin" />
                        )}
                        <span>{job.stage}</span>
                      </span>
                      <span className="job-pct">{Math.round(job.progress || 0)}%</span>
                    </div>

                    <div className="progress-track">
                      <div
                        className="progress-fill"
                        style={{ width: `${Math.max(4, Math.min(100, job.progress || 0))}%` }}
                      />
                    </div>

                    <div className="job-footer">
                      <div>
                        {job.filename ? (
                          <span>
                            <strong>{job.filename}</strong>{' '}
                            {job.filesize_text ? `(${job.filesize_text})` : ''}
                          </span>
                        ) : (
                          <span>
                            {job.optionLabel}
                            {job.speed_text ? ` · ${job.speed_text}` : ''}
                            {job.eta_seconds ? ` · ETA ${job.eta_seconds}s` : ''}
                          </span>
                        )}
                      </div>

                      {job.status === 'ready' && job.download_url && (
                        <button
                          type="button"
                          className="save-cta"
                          onClick={() => triggerFileDownload(job.download_url, job.filename)}
                        >
                          <Download size={15} />
                          <span>Save File Again</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Local Device Recent History */}
          {history.length > 0 && (
            <div className="history-strip">
              <div className="history-head">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Clock size={13} />
                  Recent Links (Stored locally on your device only)
                </span>
                <button type="button" className="text-btn" onClick={clearHistory}>
                  Clear
                </button>
              </div>
              <div className="history-list">
                {history.map((item) => (
                  <button
                    key={item.url}
                    type="button"
                    className="history-chip"
                    onClick={() => {
                      setUrl(item.url);
                      analyzeUrl(item.url);
                    }}
                  >
                    {item.thumbnail && (
                      <img
                        src={item.thumbnail}
                        alt=""
                        className="history-thumb"
                        referrerPolicy="no-referrer"
                      />
                    )}
                    <span className="history-title">{item.title || item.url}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* 3-Step Instant Flow */}
        <section className="section">
          <div className="steps-grid">
            <div className="step-card">
              <span className="step-num">STEP 01</span>
              <h3 className="step-title">Copy &amp; Paste Link</h3>
              <p className="step-desc">
                Copy any public video, Reel, Short, or audio link from mobile or desktop and tap
                Paste.
              </p>
            </div>
            <div className="step-card">
              <span className="step-num">STEP 02</span>
              <h3 className="step-title">Choose 4K or MP3</h3>
              <p className="step-desc">
                Pick exact resolution up to 4K 60fps MP4 or extract crystal-clear 320 kbps studio
                audio.
              </p>
            </div>
            <div className="step-card">
              <span className="step-num">STEP 03</span>
              <h3 className="step-title">Instant Private Save</h3>
              <p className="step-desc">
                Your file downloads over HTTPS with a one-time session token and auto-shreds from
                the server.
              </p>
            </div>
          </div>
        </section>

        {/* Supported Platforms */}
        <section className="section" id="platforms">
          <div className="section-head">
            <div>
              <div className="section-kicker">UNIVERSAL COMPATIBILITY</div>
              <h2 className="section-title">12+ Major Platforms Supported</h2>
            </div>
            <p className="section-note">
              Tap any platform to focus the link bar · Powered by live yt-dlp + FFmpeg
            </p>
          </div>

          <div className="platforms-grid">
            {PLATFORMS.map((p) => (
              <button
                key={p.id}
                type="button"
                className="platform-card"
                onClick={() => {
                  setPlaceholder(p.example);
                  inputRef.current?.focus();
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              >
                <div className="platform-row">
                  <span className="platform-dot" style={{ backgroundColor: p.color }} />
                  <span className="platform-name">{p.name}</span>
                </div>
                <span className="platform-tag">{p.tag}</span>
              </button>
            ))}
          </div>
        </section>

        {/* 100% Zero-Leak Security Vault */}
        <section className="section" id="security">
          <div className="security-vault">
            <div className="vault-head">
              <div>
                <div className="section-kicker" style={{ color: '#4ade80' }}>
                  PRIVACY &amp; SECURITY FIRST
                </div>
                <h2 className="section-title">Zero-Leak Security Architecture</h2>
                <p className="section-note" style={{ marginTop: 6 }}>
                  Engineered from day one so your links, downloads, and identity never leak.
                </p>
              </div>
              <span className="vault-badge">
                <ShieldCheck size={15} />
                ZERO-LOG VERIFIED
              </span>
            </div>

            <div className="vault-grid">
              <div className="vault-item">
                <EyeOff size={22} className="vault-item-icon" />
                <h3>Zero Logs &amp; Zero Trackers</h3>
                <p>
                  No analytics pixels, no ad networks, no IP logs, and no database storing your
                  submitted URLs.
                </p>
              </div>
              <div className="vault-item">
                <KeyRound size={22} className="vault-item-icon" />
                <h3>Token-Locked Downloads</h3>
                <p>
                  Every job generates a cryptographic 192-bit session token so nobody else can
                  access your file.
                </p>
              </div>
              <div className="vault-item">
                <Flame size={22} className="vault-item-icon" />
                <h3>10-Min Auto-Shred</h3>
                <p>
                  Temporary processed media is stored in isolated ephemeral storage and wiped
                  automatically.
                </p>
              </div>
              <div className="vault-item">
                <Lock size={22} className="vault-item-icon" />
                <h3>Hardened HTTPS &amp; SSRF Shield</h3>
                <p>
                  Strict HSTS, no-referrer headers, rate limiting, and non-root sandboxed
                  container execution.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Coming Soon — Samiul Studio v2.0 */}
        <section className="section" id="coming-soon">
          <div className="coming-soon-panel">
            <div className="soon-top">
              <div>
                <div className="soon-pill">
                  <span className="radar-dot" />
                  <span>NEXT DROP · COMING SOON</span>
                </div>
                <h2 className="section-title">Something Massive Is Coming: Studio v2.0</h2>
                <p className="section-note" style={{ marginTop: 8, maxWidth: 620 }}>
                  We&apos;re building an AI-powered creator suite directly into Samiul Downloader —
                  designed for editors, filmmakers, and Bangladeshi content creators.
                </p>
              </div>
            </div>

            <div className="soon-grid">
              <div className="soon-card">
                <div className="soon-card-top">
                  <span className="soon-icon">
                    <Bot size={18} />
                  </span>
                  <span className="soon-eta">SOON</span>
                </div>
                <h3>Telegram Instant Bot</h3>
                <p>
                  Forward any Reels, YouTube, or TikTok link in Telegram and get HD video back in
                  seconds.
                </p>
              </div>

              <div className="soon-card">
                <div className="soon-card-top">
                  <span className="soon-icon">
                    <Wand2 size={18} />
                  </span>
                  <span className="soon-eta">AI ENGINE</span>
                </div>
                <h3>AI Bangla &amp; English Captions</h3>
                <p>
                  Auto-generate accurate SRT &amp; stylized viral captions directly alongside your
                  downloaded clip.
                </p>
              </div>

              <div className="soon-card">
                <div className="soon-card-top">
                  <span className="soon-icon">
                    <Scissors size={18} />
                  </span>
                  <span className="soon-eta">STUDIO</span>
                </div>
                <h3>Precision Clip Trimmer</h3>
                <p>
                  Download only the exact 15 seconds you need from an hour-long podcast or
                  documentary.
                </p>
              </div>

              <div className="soon-card">
                <div className="soon-card-top">
                  <span className="soon-icon">
                    <Layers size={18} />
                  </span>
                  <span className="soon-eta">PRO BATCH</span>
                </div>
                <h3>Batch Playlist Queue</h3>
                <p>
                  Paste a full playlist or multi-link list and package everything into one clean
                  ZIP download.
                </p>
              </div>
            </div>

            <div className="soon-cta-bar">
              <span style={{ fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
                Want early access when <strong>Samiul Studio v2.0</strong> drops? Follow Samiul
                Fahim below!
              </span>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <a
                  href={BRAND.creator.links.youtube}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="save-cta"
                >
                  <BellRing size={15} />
                  <span>Follow on YouTube</span>
                </a>
                <a
                  href={BRAND.creator.links.facebook}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="social-pill"
                >
                  <ExternalLink size={14} />
                  <span>Follow on Facebook</span>
                </a>
              </div>
            </div>
          </div>
        </section>

        {/* Creator Spotlight — Samiul Fahim Personal Brand */}
        <section className="section" id="creator">
          <div className="creator-card">
            <div className="creator-profile">
              <div className="avatar-ring">
                <img
                  src={BRAND.creator.avatar}
                  alt={BRAND.creator.name}
                  className="creator-avatar"
                  referrerPolicy="no-referrer"
                />
              </div>
              <div>
                <div className="creator-name-row">
                  <h2 className="creator-name">{BRAND.creator.name}</h2>
                  <span className="verified-pill">
                    <BadgeCheck size={12} />
                    CREATOR
                  </span>
                </div>
                <p className="creator-role">{BRAND.creator.role}</p>
                <div className="creator-org">
                  {BRAND.creator.organization} · {BRAND.creator.location}
                </div>
              </div>
            </div>

            <div className="creator-links">
              <a
                href={BRAND.creator.links.portfolio}
                target="_blank"
                rel="noopener noreferrer"
                className="social-pill primary"
              >
                <Globe size={15} />
                <span>Portfolio</span>
              </a>
              <a
                href={BRAND.creator.links.youtube}
                target="_blank"
                rel="noopener noreferrer"
                className="social-pill"
              >
                <Youtube size={15} />
                <span>YouTube</span>
              </a>
              <a
                href={BRAND.creator.links.facebook}
                target="_blank"
                rel="noopener noreferrer"
                className="social-pill"
              >
                <ExternalLink size={15} />
                <span>Facebook</span>
              </a>
              <a
                href={BRAND.creator.links.github}
                target="_blank"
                rel="noopener noreferrer"
                className="social-pill"
              >
                <Github size={15} />
                <span>GitHub</span>
              </a>
              <a href={`mailto:${BRAND.creator.email}`} className="social-pill">
                <Mail size={15} />
                <span>Contact</span>
              </a>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="footer">
        <div className="container footer-inner">
          <div>
            <strong>{BRAND.fullName}</strong> · Personal Brand Utility by {BRAND.creator.name} (
            {BRAND.creator.organization})
          </div>
          <div className="footer-links">
            <button type="button" className="footer-btn" onClick={() => setModal('privacy')}>
              Privacy
            </button>
            <button type="button" className="footer-btn" onClick={() => setModal('terms')}>
              Terms
            </button>
            <a href={`mailto:${BRAND.creator.email}`} className="footer-btn">
              {BRAND.creator.email}
            </a>
            <span>© 2026 {BRAND.creator.name}</span>
          </div>
        </div>
      </footer>

      {/* Modals */}
      {modal && (
        <div className="modal-backdrop" onClick={() => setModal(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3 className="modal-title">
                {modal === 'privacy'
                  ? 'Zero-Leak Privacy Policy'
                  : modal === 'terms'
                  ? 'Terms of Use'
                  : 'Engine API Configuration'}
              </h3>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setModal(null)}
                aria-label="Close modal"
              >
                <X size={16} />
              </button>
            </div>

            {modal === 'privacy' && (
              <div className="modal-body">
                <p>
                  <strong>{BRAND.fullName}</strong> runs on a strict <strong>zero-log</strong>{' '}
                  architecture. We do not use Google Analytics, Meta pixels, ad trackers, or
                  accounts. Submitted URLs and user IP addresses are never written to server logs
                  or databases.
                </p>
                <p>
                  Every download job is protected by a random cryptographic token unique to your
                  session, and temporary files are automatically purged from ephemeral storage
                  within 10 minutes.
                </p>
                <p>
                  Security or privacy inquiries: <strong>{BRAND.creator.email}</strong>
                </p>
              </div>
            )}

            {modal === 'terms' && (
              <div className="modal-body">
                <p>
                  This utility is intended for saving media you own, created, or have explicit
                  permission to download (such as personal archives, Creative Commons, or licensed
                  creator assets).
                </p>
                <p>
                  Users are responsible for respecting copyright law and the Terms of Service of
                  each source platform. Available resolutions depend on the source platform.
                </p>
              </div>
            )}

            {modal === 'settings' && (
              <form className="modal-body" onSubmit={handleSaveApiSettings}>
                <p style={{ marginTop: 0 }}>
                  Connected backend API URL (leave blank when running locally via Vite proxy).
                </p>
                <label
                  htmlFor="api-base-input"
                  style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}
                >
                  <Server size={14} />
                  Backend API Base URL
                </label>
                <input
                  id="api-base-input"
                  type="url"
                  className="modal-input"
                  value={settingsInput}
                  onChange={(e) => setSettingsInput(e.target.value)}
                  placeholder="https://samiul-downloader-api.onrender.com"
                />
                {engineInfo && (
                  <div
                    style={{
                      fontFamily: 'var(--font-mono)',
                      fontSize: '0.76rem',
                      color: 'var(--text-muted)',
                    }}
                  >
                    Status: {engineState.toUpperCase()} · v{engineInfo.version || '2.0'} · yt-dlp{' '}
                    {engineInfo.ytdlp_version} · FFmpeg{' '}
                    {engineInfo.ffmpeg_ready ? 'Ready' : 'Missing'}
                  </div>
                )}
                <div className="modal-actions">
                  <button
                    type="button"
                    className="inline-btn"
                    onClick={() => checkEngineHealth()}
                  >
                    <RefreshCw size={14} />
                    <span>Ping Now</span>
                  </button>
                  <button type="submit" className="save-cta">
                    Save &amp; Connect
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
