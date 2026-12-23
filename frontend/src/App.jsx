import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BadgeCheck,
  Bot,
  Check,
  CheckCircle2,
  Clipboard,
  Copy,
  Crown,
  Download,
  ExternalLink,
  EyeOff,
  Film,
  Flame,
  Heart,
  Image as ImageIcon,
  KeyRound,
  Layers,
  Link2,
  Loader2,
  Lock,
  Moon,
  Music,
  Scissors,
  Send,
  ShieldCheck,
  Sparkles,
  Star,
  Sun,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import {
  BRAND,
  DEFAULT_PUBLIC_CONFIG,
  PLATFORMS,
  getApiBaseUrl,
} from './config';
import { detectPlatform, formatViews, isValidHttpUrl } from './utils/platform';
import { BrandLogo, FacebookIcon, PlatformIcon } from './components/PlatformIcons';
import AdminVault from './components/AdminVault';

const THEME_KEY = 'samiul_dl_theme_v4';
const SECRET_ADMIN_HASH = '#/samiul-admin';

function injectGoogleAnalytics(gaId) {
  if (!gaId || !/^G-[A-Z0-9]+$/i.test(gaId.trim())) return;
  const cleanId = gaId.trim();
  if (document.getElementById(`ga4-${cleanId}`)) return;

  const s1 = document.createElement('script');
  s1.id = `ga4-${cleanId}`;
  s1.async = true;
  s1.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(cleanId)}`;
  document.head.appendChild(s1);

  window.dataLayer = window.dataLayer || [];
  function gtag() {
    window.dataLayer.push(arguments);
  }
  window.gtag = gtag;
  gtag('js', new Date());
  gtag('config', cleanId, { anonymize_ip: true });
}

export default function App() {
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem(THEME_KEY) || 'dark';
    } catch {
      return 'dark';
    }
  });

  const [apiBase, setApiBase] = useState(() => getApiBaseUrl());
  const [publicConfig, setPublicConfig] = useState(DEFAULT_PUBLIC_CONFIG);
  const [adminOpen, setAdminOpen] = useState(
    () => window.location.hash === SECRET_ADMIN_HASH
  );

  // Ephemeral signed handshake token (blocks external hotlinking of the backend API)
  const sessionTokenRef = useRef('');
  const analyzeAbortRef = useRef(null);
  const logoTapsRef = useRef({ count: 0, last: 0 });

  // Downloader state
  const [url, setUrl] = useState('');
  const [placeholder, setPlaceholder] = useState('Paste video link here...');
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState('');
  const [media, setMedia] = useState(null);
  const [activeMode, setActiveMode] = useState('video');

  // Job & Masked Blob download state
  const [job, setJob] = useState(null);
  const [activeFormatId, setActiveFormatId] = useState(null);
  const [thumbBusy, setThumbBusy] = useState(false);
  const blobUrlRef = useRef('');
  const pollTimerRef = useRef(null);
  const inputRef = useRef(null);

  // Donation copy feedback
  const [copiedId, setCopiedId] = useState('');

  // Feedback & 5-Star Rating state
  const [fbRating, setFbRating] = useState(5);
  const [fbHover, setFbHover] = useState(0);
  const [fbCategory, setFbCategory] = useState('4K Quality');
  const [fbName, setFbName] = useState('');
  const [fbMessage, setFbMessage] = useState('');
  const [fbSending, setFbSending] = useState(false);
  const [fbSent, setFbSent] = useState(false);
  const [fbError, setFbError] = useState('');

  const [modal, setModal] = useState(null);

  const detectedPlatform = useMemo(() => detectPlatform(url), [url]);
  const urlIsValid = useMemo(() => isValidHttpUrl(url), [url]);
  const apiUrl = useCallback((path) => `${apiBase}${path}`, [apiBase]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    const onHash = () => setAdminOpen(window.location.hash === SECRET_ADMIN_HASH);
    const onKey = (e) => {
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        window.location.hash = SECRET_ADMIN_HASH;
        setAdminOpen(true);
      }
    };
    window.addEventListener('hashchange', onHash);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  // Perform signed session handshake + fetch live config (also wakes cloud server silently)
  const initSession = useCallback(async () => {
    try {
      const res = await fetch(apiUrl('/api/s/init'), { method: 'POST' });
      if (!res.ok) return '';
      const data = await res.json();
      if (data.session_token) {
        sessionTokenRef.current = data.session_token;
      }
      if (data.config) {
        setPublicConfig((prev) => ({ ...prev, ...data.config }));
        if (data.config.ga_measurement_id) {
          injectGoogleAnalytics(data.config.ga_measurement_id);
        }
      }
      return data.session_token || '';
    } catch {
      return '';
    }
  }, [apiUrl]);

  useEffect(() => {
    if (DEFAULT_PUBLIC_CONFIG.ga_measurement_id) {
      injectGoogleAnalytics(DEFAULT_PUBLIC_CONFIG.ga_measurement_id);
    }
    initSession();
  }, [initSession]);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
      if (analyzeAbortRef.current) analyzeAbortRef.current.abort();
      if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
    };
  }, []);

  // Helper that ensures a valid signed X-Client-Auth token and auto-retries once on 403 refresh
  const authedFetch = useCallback(
    async (path, options = {}) => {
      let tok = sessionTokenRef.current;
      if (!tok) {
        tok = await initSession();
      }
      const doReq = (t) =>
        fetch(apiUrl(path), {
          ...options,
          headers: {
            ...(options.headers || {}),
            ...(t ? { 'X-Client-Auth': t } : {}),
          },
        });
      let res = await doReq(tok);
      if (res.status === 403) {
        tok = await initSession();
        if (tok) res = await doReq(tok);
      }
      return res;
    },
    [apiUrl, initSession]
  );

  const handleLogoClick = () => {
    const now = Date.now();
    if (now - logoTapsRef.current.last > 1400) {
      logoTapsRef.current = { count: 1, last: now };
    } else {
      logoTapsRef.current = { count: logoTapsRef.current.count + 1, last: now };
    }
    if (logoTapsRef.current.count >= 5) {
      logoTapsRef.current = { count: 0, last: 0 };
      window.location.hash = SECRET_ADMIN_HASH;
      setAdminOpen(true);
      return;
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const analyzeUrl = useCallback(
    async (targetUrl) => {
      const clean = (targetUrl ?? url).trim();
      if (!isValidHttpUrl(clean)) {
        setError('Please paste a valid link starting with https://');
        return;
      }

      // Cleanly cancel any previous in-flight analysis or polling (fixes refresh/race bugs!)
      if (analyzeAbortRef.current) analyzeAbortRef.current.abort();
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }

      const controller = new AbortController();
      analyzeAbortRef.current = controller;

      setError('');
      setAnalyzing(true);
      setJob(null);
      setActiveFormatId(null);

      try {
        const res = await authedFetch('/api/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: clean }),
          signal: controller.signal,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.detail || 'Could not process this link.');
        }
        if (controller.signal.aborted) return;
        setMedia(data);
        if (data.formats?.video?.length) {
          setActiveMode('video');
        } else if (data.formats?.audio?.length) {
          setActiveMode('audio');
        } else if (data.thumbnail) {
          setActiveMode('thumbnail');
        }
        if (data.notice) {
          setError(data.notice);
        }
      } catch (err) {
        if (err?.name === 'AbortError') return;
        const msg = err?.message || 'Unable to analyze this link.';
        if (msg.includes('Failed to fetch') || msg.includes('NetworkError')) {
          setError('Waking up studio servers — please try again in 20 seconds.');
        } else {
          setError(msg);
        }
      } finally {
        if (!controller.signal.aborted) {
          setAnalyzing(false);
        }
      }
    },
    [url, authedFetch]
  );

  // 1-Click Paste: ALWAYS replaces previous link & immediately auto-analyzes!
  const handlePasteReplace = async () => {
    setError('');
    try {
      const text = await navigator.clipboard.readText();
      if (text && text.trim()) {
        const pasted = text.trim();
        setUrl(pasted);
        if (isValidHttpUrl(pasted)) {
          analyzeUrl(pasted);
        } else {
          inputRef.current?.focus();
        }
      }
    } catch {
      inputRef.current?.focus();
      inputRef.current?.select();
      setError('Press Ctrl+V to paste — it replaces the old link automatically.');
    }
  };

  // Masked Blob Download: User NEVER sees any external backend URL in browser download manager!
  const saveMaskedBlob = useCallback(
    async (jobId, jobToken, filename) => {
      try {
        setJob((prev) =>
          prev ? { ...prev, stage: 'Saving privately to your device...', progress: 99 } : prev
        );
        const res = await authedFetch(`/api/files/${jobId}`, {
          headers: { 'X-Job-Token': jobToken },
        });
        if (!res.ok) throw new Error('File transfer expired. Click the quality card again.');

        const blob = await res.blob();
        if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
        const localBlobUrl = URL.createObjectURL(blob);
        blobUrlRef.current = localBlobUrl;

        const a = document.createElement('a');
        a.href = localBlobUrl;
        a.download = filename || 'Video (Samiul Downloader).mp4';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);

        setJob((prev) =>
          prev
            ? {
                ...prev,
                status: 'saved',
                stage: 'Saved to your device!',
                progress: 100,
                blobUrl: localBlobUrl,
              }
            : prev
        );
      } catch (err) {
        setError(err?.message || 'Could not save file. Please click again.');
      }
    },
    [authedFetch]
  );

  const startFormatDownload = async (option) => {
    if (!media) return;
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }

    setError('');
    setActiveFormatId(option.id);
    setJob({
      status: 'queued',
      stage: 'Preparing studio-quality stream...',
      progress: 5,
      optionLabel: `${option.label} ${option.ext}`,
    });

    try {
      const res = await authedFetch('/api/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: media.webpage_url || url.trim(),
          mode: option.mode,
          height: option.height || null,
          bitrate: option.bitrate ?? 320,
          ext: (option.ext || 'mp4').toLowerCase(),
          platform: media.platform || 'Media',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Could not start download.');

      const jobId = data.job_id;
      const jobToken = data.token;
      let triggered = false;

      const poll = async () => {
        try {
          const jr = await authedFetch(`/api/jobs/${jobId}`, {
            headers: { 'X-Job-Token': jobToken },
          });
          if (!jr.ok) return;
          const st = await jr.json();
          setJob((prev) => ({ ...prev, ...st }));

          if (st.status === 'ready' && !triggered) {
            triggered = true;
            clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
            setActiveFormatId(null);
            await saveMaskedBlob(jobId, jobToken, st.filename);
          } else if (st.status === 'error') {
            clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
            setActiveFormatId(null);
            setError(st.error || 'Download could not be completed.');
          }
        } catch {
          // wait for next poll tick
        }
      };

      poll();
      pollTimerRef.current = setInterval(poll, 1000);
    } catch (err) {
      setActiveFormatId(null);
      setJob(null);
      setError(err?.message || 'Failed to start download.');
    }
  };

  const downloadHdThumbnail = async () => {
    if (!media?.thumbnail || thumbBusy) return;
    setThumbBusy(true);
    setError('');
    try {
      const res = await authedFetch('/api/thumbnail', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          thumbnail_url: media.thumbnail,
          title: media.title || 'Thumbnail',
          video_url: media.webpage_url || url.trim(),
        }),
      });
      if (!res.ok) throw new Error('Could not download HD thumbnail.');
      const headerName = res.headers.get('X-Filename');
      const fname = headerName
        ? decodeURIComponent(headerName)
        : `${media.title || 'Thumbnail'} - Thumbnail (Samiul Downloader).jpg`;
      const blob = await res.blob();
      const bUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = bUrl;
      a.download = fname;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(bUrl), 15000);
    } catch (err) {
      setError(err?.message || 'Thumbnail download failed.');
    } finally {
      setThumbBusy(false);
    }
  };

  const handleCopyNumber = async (id, num) => {
    try {
      await navigator.clipboard.writeText(num);
      setCopiedId(id);
      setTimeout(() => setCopiedId(''), 2200);
    } catch {
      // ignore
    }
  };

  const handleFeedbackSubmit = async (e) => {
    e.preventDefault();
    if (!fbMessage.trim() || fbMessage.trim().length < 3) {
      setFbError('Please write a short feedback message.');
      return;
    }
    setFbError('');
    setFbSending(true);
    try {
      const res = await authedFetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: fbName.trim() || 'Guest',
          rating: fbRating,
          category: fbCategory,
          message: fbMessage.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Could not submit feedback.');
      if (data.rating_summary) {
        setPublicConfig((prev) => ({ ...prev, rating_summary: data.rating_summary }));
      }
      setFbSent(true);
      setFbMessage('');
      setFbName('');
      setTimeout(() => setFbSent(false), 5000);
    } catch (err) {
      setFbError(err.message || 'Feedback failed to send.');
    } finally {
      setFbSending(false);
    }
  };

  // Hidden Admin Vault View
  if (adminOpen) {
    return (
      <AdminVault
        apiBase={apiBase}
        onApiBaseChange={(next) => setApiBase(next)}
        onConfigRefresh={initSession}
        onClose={() => {
          window.location.hash = '';
          setAdminOpen(false);
        }}
      />
    );
  }

  const activeOptions = media ? media.formats?.[activeMode] || [] : [];
  const ratingAvg = publicConfig.rating_summary?.average ?? 4.9;
  const ratingCount = publicConfig.rating_summary?.count ?? 0;

  return (
    <div className="app-wrap">
      {/* Architectural Spatial Backdrop */}
      <div className="spatial-backdrop" aria-hidden="true">
        <div className="spatial-grid" />
        <div className="spotlight spotlight-cobalt" />
        <div className="spotlight spotlight-emerald" />
      </div>

      {/* Optional Announcement Ribbon */}
      {publicConfig.announcement_text && (
        <div className="announcement-bar">{publicConfig.announcement_text}</div>
      )}

      {/* Floating Glass Navbar */}
      <header className="header">
        <div className="container header-inner">
          <button
            type="button"
            className="brand-btn"
            onClick={handleLogoClick}
            aria-label={BRAND.fullName}
          >
            <span className="brand-logo-wrap">
              <BrandLogo size={38} />
            </span>
            <span>
              <span className="brand-wordmark">{BRAND.wordmark}</span>
              <span className="brand-sub">{BRAND.product}</span>
            </span>
          </button>

          <nav className="header-nav" aria-label="Main Navigation">
            <a href="#platforms" className="nav-link">
              Platforms
            </a>
            {publicConfig.show_donation && (
              <a href="#support" className="nav-link">
                Support ❤️
              </a>
            )}
            {publicConfig.show_feedback && (
              <a href="#feedback" className="nav-link">
                Feedback
              </a>
            )}
            {publicConfig.show_coming_soon && (
              <a href="#coming-soon" className="nav-link soon">
                Studio v2.0
              </a>
            )}
          </nav>

          <div className="header-actions">
            <a
              href={BRAND.creator.facebook}
              target="_blank"
              rel="noopener noreferrer"
              className="glass-pill-btn fb"
              aria-label="Samiul Fahim on Facebook"
            >
              <FacebookIcon size={16} />
              <span>Facebook</span>
            </a>

            <button
              type="button"
              className="icon-circle"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              aria-label="Toggle color theme"
            >
              {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
            </button>
          </div>
        </div>
      </header>

      <main className="container">
        {/* Hero Section (Bilingual English + Bangla) */}
        <section className="hero">
          <div className="hero-badge">
            <Sparkles size={14} />
            <span>Bangladesh&apos;s #1 Free 4K Downloader · সম্পূর্ণ বিজ্ঞাপনমুক্ত</span>
          </div>

          <h1 className="hero-title">
            Download Any Video in <span className="hero-grad">4K Ultra HD.</span>
          </h1>

          <p className="hero-sub">
            Save YouTube Videos &amp; Shorts, Facebook Reels, TikTok (No Watermark), Instagram &amp;
            Pinterest — <span style={{ fontFamily: 'var(--font-bn)' }}>১ ক্লিকে পেস্ট করুন, সেরা কোয়ালিটিতে আনলিমিটেড সেভ করুন।</span>
          </p>

          {/* Nested Spatial Prompt Console */}
          <div className="console-shell">
            <div className="console-card">
              <div className="console-top">
                <span className="console-label">
                  <Zap size={15} color="#10B981" />
                  <span>Paste any link — auto-replaces old URL &amp; analyzes instantly</span>
                </span>

                {detectedPlatform ? (
                  <span className="detected-pill">
                    <span
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: 999,
                        background: detectedPlatform.color,
                      }}
                    />
                    {detectedPlatform.name}
                  </span>
                ) : (
                  <span className="tag-pill">
                    <Lock size={11} />
                    Private Transfer
                  </span>
                )}
              </div>

              <form
                className="url-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  analyzeUrl(url);
                }}
              >
                <div className="input-well">
                  <Link2 size={18} color="#06B6D4" style={{ flexShrink: 0 }} />
                  <input
                    ref={inputRef}
                    type="url"
                    className="url-input"
                    value={url}
                    onFocus={(e) => e.target.select()}
                    onPaste={(e) => {
                      const pasted = e.clipboardData.getData('text')?.trim();
                      if (pasted && isValidHttpUrl(pasted)) {
                        e.preventDefault();
                        setUrl(pasted);
                        setError('');
                        analyzeUrl(pasted);
                      }
                    }}
                    onChange={(e) => {
                      setUrl(e.target.value);
                      if (error) setError('');
                    }}
                    placeholder={placeholder}
                    aria-label="Video or Audio Link"
                    autoComplete="off"
                    spellCheck="false"
                  />

                  <div className="input-actions">
                    {url && (
                      <button
                        type="button"
                        className="well-btn clear"
                        onClick={() => {
                          setUrl('');
                          setError('');
                          inputRef.current?.focus();
                        }}
                        title="Clear URL"
                        aria-label="Clear URL"
                      >
                        <X size={15} />
                      </button>
                    )}
                    <button
                      type="button"
                      className="well-btn"
                      onClick={handlePasteReplace}
                      title="Paste new link and auto-analyze"
                    >
                      <Clipboard size={14} />
                      <span>{url ? 'Paste New' : 'Paste'}</span>
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  className="spatial-cta"
                  disabled={analyzing || !urlIsValid}
                >
                  {analyzing ? (
                    <>
                      <Loader2 size={18} className="spin" />
                      <span>Analyzing...</span>
                    </>
                  ) : (
                    <>
                      <span>Download</span>
                      <ArrowRight size={18} />
                    </>
                  )}
                </button>
              </form>

              <div className="console-chips">
                <div className="chip-row">
                  <span className="micro-chip">4K &amp; Shorts</span>
                  <span className="micro-chip">No Watermark</span>
                  <span className="micro-chip">HD Thumbnail</span>
                  <span className="micro-chip">320kbps MP3</span>
                  <span className="micro-chip">Zero Ads</span>
                </div>
                <span style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                  <ShieldCheck size={13} style={{ verticalAlign: -2, marginRight: 4 }} color="#10B981" />
                  100% Zero-Log Privacy
                </span>
              </div>

              {error && (
                <div className="error-banner" role="alert">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 9 }}>
                    <AlertCircle size={18} />
                    <span>{error}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setError('')}
                    style={{ border: 0, background: 'transparent', color: 'inherit', cursor: 'pointer' }}
                    aria-label="Dismiss"
                  >
                    <X size={16} />
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Media Result Card */}
          {media && (
            <div className="result-panel" id="results">
              <div className="media-header">
                <div className="thumb-box">
                  {media.thumbnail && (
                    <img src={media.thumbnail} alt={media.title} referrerPolicy="no-referrer" />
                  )}
                  {media.duration_string && (
                    <span className="duration-badge">{media.duration_string}</span>
                  )}
                </div>

                <div className="media-info">
                  <div>
                    <div className="media-badges">
                      <span className="tag-pill accent">{media.platform}</span>
                      {media.no_watermark && (
                        <span className="tag-pill accent">✓ No Watermark</span>
                      )}
                      {media.formats?.video?.[0]?.label && (
                        <span className="tag-pill">Max {media.formats.video[0].label}</span>
                      )}
                    </div>
                    <h2 className="media-title">{media.title}</h2>
                  </div>

                  <div className="media-sub">
                    <strong>{media.uploader}</strong>
                    {formatViews(media.view_count) && (
                      <span>· {formatViews(media.view_count)}</span>
                    )}
                    {media.webpage_url && (
                      <a
                        href={media.webpage_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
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
                  <div className="segmented" role="tablist">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeMode === 'video'}
                      className={`seg-btn ${activeMode === 'video' ? 'active' : ''}`}
                      onClick={() => setActiveMode('video')}
                    >
                      <Film size={15} />
                      <span>Video · MP4</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeMode === 'audio'}
                      className={`seg-btn ${activeMode === 'audio' ? 'active' : ''}`}
                      onClick={() => setActiveMode('audio')}
                    >
                      <Music size={15} />
                      <span>Audio · MP3</span>
                    </button>
                    {media.thumbnail && (
                      <button
                        type="button"
                        role="tab"
                        aria-selected={activeMode === 'thumbnail'}
                        className={`seg-btn ${activeMode === 'thumbnail' ? 'active' : ''}`}
                        onClick={() => setActiveMode('thumbnail')}
                      >
                        <ImageIcon size={15} />
                        <span>HD Thumbnail</span>
                      </button>
                    )}
                  </div>

                  <span style={{ fontSize: '0.82rem', color: 'var(--ink-muted)', fontWeight: 600 }}>
                    {activeMode === 'thumbnail'
                      ? 'Preview full-resolution cover before saving'
                      : 'Tap any quality card to save immediately'}
                  </span>
                </div>

                {activeMode === 'thumbnail' && media.thumbnail ? (
                  <div
                    style={{
                      padding: 20,
                      borderRadius: 20,
                      background: 'var(--bg-elevated)',
                      border: '1px solid var(--accent-border)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 16,
                    }}
                  >
                    <div
                      style={{
                        position: 'relative',
                        width: '100%',
                        aspectRatio: '16 / 9',
                        borderRadius: 16,
                        overflow: 'hidden',
                        background: '#05070B',
                        border: '1px solid var(--border-strong)',
                        boxShadow: '0 20px 50px -20px rgba(0,0,0,0.8)',
                      }}
                    >
                      <img
                        src={media.thumbnail}
                        alt={`${media.title} HD Thumbnail Preview`}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          if (e.currentTarget.src.includes('maxresdefault.jpg')) {
                            e.currentTarget.src = e.currentTarget.src.replace(
                              'maxresdefault.jpg',
                              'hqdefault.jpg'
                            );
                          }
                        }}
                        style={{
                          width: '100%',
                          height: '100%',
                          objectFit: 'cover',
                          display: 'block',
                        }}
                      />
                      <span
                        style={{
                          position: 'absolute',
                          top: 12,
                          left: 12,
                          padding: '5px 12px',
                          borderRadius: 999,
                          background: 'rgba(6, 7, 10, 0.82)',
                          backdropFilter: 'blur(10px)',
                          border: '1px solid rgba(16, 185, 129, 0.45)',
                          color: '#34D399',
                          fontFamily: 'var(--font-mono)',
                          fontSize: '0.72rem',
                          fontWeight: 700,
                        }}
                      >
                        HD COVER PREVIEW · {media.platform}
                      </span>
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: 14,
                      }}
                    >
                      <div>
                        <div
                          style={{
                            fontFamily: 'var(--font-display)',
                            fontWeight: 700,
                            fontSize: '1.08rem',
                          }}
                        >
                          Maximum Resolution HD Thumbnail
                        </div>
                        <div
                          style={{
                            fontSize: '0.84rem',
                            color: 'var(--ink-secondary)',
                            marginTop: 3,
                          }}
                        >
                          Original crisp cover image · Saved privately with zero watermarks.
                        </div>
                      </div>
                      <button
                        type="button"
                        className="spatial-cta sm"
                        onClick={downloadHdThumbnail}
                        disabled={thumbBusy}
                      >
                        {thumbBusy ? (
                          <Loader2 size={15} className="spin" />
                        ) : (
                          <Download size={15} />
                        )}
                        <span>{thumbBusy ? 'Saving HD...' : 'Download HD Thumbnail'}</span>
                      </button>
                    </div>
                  </div>
                ) : (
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

                          <div className="quality-foot">
                            {opt.recommended ? (
                              <span className="best-tag">
                                <Crown size={12} />
                                BEST PICK
                              </span>
                            ) : (
                              <span style={{ color: 'var(--ink-muted)', fontWeight: 500 }}>
                                Fast Save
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
                )}

                {job && (
                  <div className="job-panel">
                    <div className="job-head">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                        {job.status === 'saved' || job.status === 'ready' ? (
                          <CheckCircle2 size={18} color="#10B981" />
                        ) : job.status === 'error' ? (
                          <AlertCircle size={18} color="#EF4444" />
                        ) : (
                          <Loader2 size={18} className="spin" color="#06B6D4" />
                        )}
                        <span>{job.stage}</span>
                      </span>
                      <span style={{ fontFamily: 'var(--font-mono)', color: '#10B981' }}>
                        {Math.round(job.progress || 0)}%
                      </span>
                    </div>

                    <div className="progress-track">
                      <div
                        className="progress-fill"
                        style={{ width: `${Math.max(5, Math.min(100, job.progress || 0))}%` }}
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
                          </span>
                        )}
                      </div>

                      {job.blobUrl && (
                        <a
                          href={job.blobUrl}
                          download={job.filename || 'Video (Samiul Downloader).mp4'}
                          className="spatial-cta sm"
                        >
                          <Download size={15} />
                          <span>Save Again</span>
                        </a>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Dark Bento KPI Strip */}
          <div className="kpi-bento">
            <div className="kpi-card">
              <div className="kpi-num">4K · 60fps</div>
              <div className="kpi-label">True Studio Resolution</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-num">No Watermark</div>
              <div className="kpi-label">Clean TikTok &amp; Reels</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-num">Unlimited</div>
              <div className="kpi-label">Zero Ads · 100% Free</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-num">{ratingAvg} ★</div>
              <div className="kpi-label">Trusted Creator Rating</div>
            </div>
          </div>
        </section>

        {/* Supported Platforms (12+ Official Icons) */}
        <section className="section" id="platforms">
          <div className="section-head">
            <div>
              <span className="section-kicker">ALL-IN-ONE PLATFORM ENGINE</span>
              <h2 className="section-title">12+ Major Platforms Supported</h2>
            </div>
            <p className="section-sub">
              Tap any platform to test immediately — YouTube Shorts &amp; Long Videos, Facebook, TikTok, Instagram, Pinterest &amp; more.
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
                <span className="platform-icon-box" style={{ backgroundColor: p.color }}>
                  <PlatformIcon id={p.id} size={20} />
                </span>
                <div>
                  <div className="platform-name">{p.name}</div>
                  <div className="platform-tag">{p.tag}</div>
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* Zero-Leak Privacy & Security Bento */}
        <section className="section" id="security">
          <div className="section-head">
            <div>
              <span className="section-kicker">ZERO-LEAK SECURITY</span>
              <h2 className="section-title">100% Private. Zero Data Leaks.</h2>
            </div>
            <p className="section-sub">
              No popups, no account login, no stored links — built with encrypted session isolation.
            </p>
          </div>

          <div className="bento-4">
            <div className="bento-card">
              <div className="bento-icon">
                <EyeOff size={20} />
              </div>
              <h3>Zero-Log Privacy</h3>
              <p>Your submitted links and IP addresses are never logged or shared with anyone.</p>
            </div>
            <div className="bento-card">
              <div className="bento-icon">
                <KeyRound size={20} />
              </div>
              <h3>Token-Locked Streams</h3>
              <p>Every download uses a private cryptographic session token locked exclusively to you.</p>
            </div>
            <div className="bento-card">
              <div className="bento-icon">
                <Flame size={20} />
              </div>
              <h3>Auto-Purge Cleanup</h3>
              <p>Processed files exist only briefly and are permanently shredded automatically.</p>
            </div>
            <div className="bento-card">
              <div className="bento-icon">
                <Lock size={20} />
              </div>
              <h3>Clean Direct Save</h3>
              <p>Zero redirect traps or fake buttons — clean encrypted transfer directly to your device.</p>
            </div>
          </div>
        </section>

        {/* Heartfelt Bilingual Donation / Support Section (Admin Controllable) */}
        {publicConfig.show_donation && (
          <section className="section" id="support">
            <div className="donation-card">
              <div>
                <span className="donation-pill">
                  <Heart size={14} fill="currentColor" />
                  <span>Support the Creator · সম্পূর্ণ ঐচ্ছিক</span>
                </span>
                <h2 className="donation-title">{publicConfig.donation_title}</h2>
                <p className="donation-msg">{publicConfig.donation_message}</p>
              </div>

              <div className="pay-list">
                {(publicConfig.donation_methods || []).map((m) => (
                  <div key={m.id} className="pay-card">
                    <div className="pay-left">
                      <span className="pay-bar" style={{ backgroundColor: m.color || '#10B981' }} />
                      <div>
                        <div className="pay-label">{m.label}</div>
                        <div className="pay-num">{m.number}</div>
                        {m.note && <div className="pay-note">{m.note}</div>}
                      </div>
                    </div>
                    <button
                      type="button"
                      className={`copy-btn ${copiedId === m.id ? 'copied' : ''}`}
                      onClick={() => handleCopyNumber(m.id, m.number)}
                    >
                      {copiedId === m.id ? (
                        <>
                          <Check size={14} />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy size={14} />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* Interactive 5-Star Rating & Feedback */}
        {publicConfig.show_feedback && (
          <section className="section" id="feedback">
            <div className="feedback-card">
              <div className="star-summary-box">
                <span className="section-kicker">COMMUNITY RATING</span>
                <div className="star-big-num">{ratingAvg}</div>
                <div className="star-row-display" aria-label={`Rated ${ratingAvg} out of 5`}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <Star key={n} size={20} fill="#F59E0B" color="#F59E0B" />
                  ))}
                </div>
                <div style={{ fontWeight: 700, fontSize: '0.9rem', marginBottom: 8 }}>
                  {ratingCount > 0
                    ? `Based on ${ratingCount}+ user reviews`
                    : 'Loved by creators across Bangladesh'}
                </div>
                <p
                  style={{
                    margin: 0,
                    fontSize: '0.84rem',
                    color: 'var(--ink-secondary)',
                    fontFamily: 'var(--font-bn)',
                  }}
                >
                  কোনো নতুন ফিচার বা উন্নতি চাইলে আমাদের জানান — আপনার ফিডব্যাক সরাসরি সামিউল
                  ফাহিমের কাছে পৌঁছাবে!
                </p>
              </div>

              <form className="fb-form" onSubmit={handleFeedbackSubmit}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.86rem', marginBottom: 6 }}>
                    Rate Your Experience:
                  </div>
                  <div className="star-picker">
                    {[1, 2, 3, 4, 5].map((n) => {
                      const active = (fbHover || fbRating) >= n;
                      return (
                        <button
                          key={n}
                          type="button"
                          className="star-btn"
                          onMouseEnter={() => setFbHover(n)}
                          onMouseLeave={() => setFbHover(0)}
                          onClick={() => setFbRating(n)}
                          aria-label={`Rate ${n} stars`}
                        >
                          <Star
                            size={26}
                            fill={active ? '#F59E0B' : 'none'}
                            color={active ? '#F59E0B' : '#64748B'}
                          />
                        </button>
                      );
                    })}
                    <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, marginLeft: 8 }}>
                      {fbRating}/5
                    </span>
                  </div>
                </div>

                <div className="cat-chips">
                  {['4K Quality', 'Speed', 'New Feature', 'Design', 'Bug Fix'].map((c) => (
                    <button
                      key={c}
                      type="button"
                      className={`cat-chip ${fbCategory === c ? 'active' : ''}`}
                      onClick={() => setFbCategory(c)}
                    >
                      {c}
                    </button>
                  ))}
                </div>

                <input
                  type="text"
                  className="fb-input"
                  value={fbName}
                  onChange={(e) => setFbName(e.target.value)}
                  placeholder="Your name (optional)"
                  maxLength={60}
                />

                <textarea
                  rows={3}
                  className="fb-textarea"
                  value={fbMessage}
                  onChange={(e) => setFbMessage(e.target.value)}
                  placeholder="Share your feedback or feature request..."
                  required
                />

                {fbError && (
                  <div style={{ color: '#F87171', fontSize: '0.84rem', fontWeight: 600 }}>
                    {fbError}
                  </div>
                )}
                {fbSent && (
                  <div style={{ color: '#10B981', fontSize: '0.88rem', fontWeight: 700 }}>
                    Thank you! Your rating &amp; feedback has been received ❤️
                  </div>
                )}

                <button type="submit" className="spatial-cta sm" disabled={fbSending}>
                  <Send size={15} />
                  <span>{fbSending ? 'Sending...' : 'Submit Feedback'}</span>
                </button>
              </form>
            </div>
          </section>
        )}

        {/* Coming Soon — Studio v2.0 */}
        {publicConfig.show_coming_soon && (
          <section className="section" id="coming-soon">
            <div className="soon-panel">
              <div className="soon-pill">
                <span className="pulse-dot" />
                <span>COMING SOON · STUDIO v2.0</span>
              </div>
              <h2 className="section-title" style={{ marginBottom: 8 }}>
                Next-Gen AI Creator Tools Dropping Soon
              </h2>
              <p className="section-sub" style={{ maxWidth: 620 }}>
                Built specifically for editors, filmmakers &amp; Bangladeshi creators — coming free
                inside Samiul Downloader v2.0.
              </p>

              <div className="soon-grid">
                <div className="soon-card">
                  <Bot size={22} color="#10B981" />
                  <h3>Telegram Instant Bot</h3>
                  <p>Forward any link in Telegram and get crisp 4K video back in seconds.</p>
                </div>
                <div className="soon-card">
                  <Wand2 size={22} color="#06B6D4" />
                  <h3>AI Bangla &amp; English Captions</h3>
                  <p>Auto-generate studio SRT subtitles directly alongside downloaded videos.</p>
                </div>
                <div className="soon-card">
                  <Scissors size={22} color="#60A5FA" />
                  <h3>Precision Clip Trimmer</h3>
                  <p>Cut and save only the exact seconds you need from long podcasts or vlogs.</p>
                </div>
                <div className="soon-card">
                  <Layers size={22} color="#A78BFA" />
                  <h3>Batch Playlist Queue</h3>
                  <p>Download entire playlists and creator collections in one clean batch.</p>
                </div>
              </div>

              <div className="soon-foot">
                <span style={{ fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
                  Follow Samiul Fahim on Facebook to get early access when Studio v2.0 launches!
                </span>
                <a
                  href={BRAND.creator.facebook}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="spatial-cta sm"
                >
                  <FacebookIcon size={16} />
                  <span>Follow on Facebook</span>
                </a>
              </div>
            </div>
          </section>
        )}
      </main>

      {/* Creator Spotlight (ONLY Facebook!) & Clean Footer */}
      <footer className="footer">
        <div className="container">
          <div className="creator-bar">
            <div className="creator-left">
              <div className="avatar-ring">
                <img
                  src={BRAND.creator.avatar}
                  alt={BRAND.creator.name}
                  className="creator-avatar"
                  referrerPolicy="no-referrer"
                />
              </div>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '1.3rem', margin: 0 }}>
                    {BRAND.creator.name}
                  </h2>
                  <span className="tag-pill accent">
                    <BadgeCheck size={12} /> CREATOR
                  </span>
                </div>
                <p style={{ margin: '4px 0 2px', color: 'var(--ink-secondary)', fontSize: '0.88rem' }}>
                  {BRAND.creator.role}
                </p>
                <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.73rem', color: 'var(--ink-muted)' }}>
                  {BRAND.creator.organization} · {BRAND.creator.location}
                </div>
              </div>
            </div>

            <a
              href={BRAND.creator.facebook}
              target="_blank"
              rel="noopener noreferrer"
              className="spatial-cta sm"
            >
              <FacebookIcon size={16} />
              <span>Connect on Facebook</span>
            </a>
          </div>

          <div className="footer-bottom">
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 9 }}>
              <BrandLogo size={24} />
              <span>
                <strong style={{ color: 'var(--ink)' }}>{BRAND.fullName}</strong> · Crafted in
                Bangladesh by {BRAND.creator.name}
              </span>
            </div>

            <div className="footer-links">
              <button type="button" className="footer-btn" onClick={() => setModal('privacy')}>
                Privacy
              </button>
              <button type="button" className="footer-btn" onClick={() => setModal('terms')}>
                Terms
              </button>
              <span>© 2026 {BRAND.creator.name}</span>
            </div>
          </div>
        </div>
      </footer>

      {/* Privacy & Terms Modal */}
      {modal && (
        <div className="modal-backdrop" onClick={() => setModal(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 12,
              }}
            >
              <h3 style={{ fontFamily: 'var(--font-display)', margin: 0, fontSize: '1.18rem' }}>
                {modal === 'privacy' ? 'Privacy Policy' : 'Terms of Use'}
              </h3>
              <button
                type="button"
                className="icon-circle"
                onClick={() => setModal(null)}
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>
            {modal === 'privacy' ? (
              <p style={{ color: 'var(--ink-secondary)', margin: 0, lineHeight: 1.7 }}>
                <strong>{BRAND.fullName}</strong> operates on a strict zero-log policy. We do not
                require accounts, never log your submitted URLs, and lock every file download to a
                cryptographic one-time session token. Temporary files are automatically erased.
              </p>
            ) : (
              <p style={{ color: 'var(--ink-secondary)', margin: 0, lineHeight: 1.7 }}>
                Please use {BRAND.fullName} strictly for media you own, created, or have explicit
                permission to download. Users are responsible for complying with copyright laws and
                source platform terms.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
