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

const THEME_KEY = 'samiul_dl_theme_v3';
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
      return localStorage.getItem(THEME_KEY) || 'light';
    } catch {
      return 'light';
    }
  });

  const [apiBase, setApiBase] = useState(() => getApiBaseUrl());
  const [publicConfig, setPublicConfig] = useState(DEFAULT_PUBLIC_CONFIG);
  const [adminOpen, setAdminOpen] = useState(
    () => window.location.hash === SECRET_ADMIN_HASH
  );

  // Secret 5-tap logo counter
  const logoTapsRef = useRef({ count: 0, last: 0 });

  // Downloader state
  const [url, setUrl] = useState('');
  const [placeholder, setPlaceholder] = useState('ভিডিওর লিংক এখানে পেস্ট করুন...');
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState('');
  const [media, setMedia] = useState(null);
  const [activeMode, setActiveMode] = useState('video');

  // Download job progress state
  const [job, setJob] = useState(null);
  const [activeFormatId, setActiveFormatId] = useState(null);
  const autoTriggeredJobRef = useRef(null);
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

  // Legal modal
  const [modal, setModal] = useState(null);

  const detectedPlatform = useMemo(() => detectPlatform(url), [url]);
  const urlIsValid = useMemo(() => isValidHttpUrl(url), [url]);
  const apiUrl = useCallback((path) => `${apiBase}${path}`, [apiBase]);

  // Apply theme
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  // Hidden admin triggers: URL hash #/samiul-admin or keyboard Ctrl+Shift+A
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

  // Load dynamic public config silently (also silently warms up cloud server!)
  const fetchPublicConfig = useCallback(async () => {
    try {
      const res = await fetch(apiUrl('/api/public-config'));
      if (!res.ok) return;
      const data = await res.json();
      setPublicConfig((prev) => ({ ...prev, ...data }));
      if (data.ga_measurement_id) {
        injectGoogleAnalytics(data.ga_measurement_id);
      }
    } catch {
      // Silent fallback to defaults — never show technical errors to regular visitors
    }
  }, [apiUrl]);

  useEffect(() => {
    fetchPublicConfig();
  }, [fetchPublicConfig]);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    };
  }, []);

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

  const handlePasteAndReady = async () => {
    setError('');
    try {
      const text = await navigator.clipboard.readText();
      if (text && text.trim()) {
        const pasted = text.trim();
        setUrl(pasted);
        if (isValidHttpUrl(pasted)) {
          analyzeUrl(pasted);
        }
      }
    } catch {
      setError('ইনপুট বক্সে ট্যাপ করে Ctrl+V বা Paste চাপুন।');
      inputRef.current?.focus();
    }
  };

  const analyzeUrl = async (targetUrl) => {
    const clean = (targetUrl ?? url).trim();
    if (!isValidHttpUrl(clean)) {
      setError('অনুগ্রহ করে একটি সঠিক ভিডিও লিংক দিন (https:// দিয়ে শুরু)।');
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
        throw new Error(data.detail || 'এই লিংকটি প্রসেস করা যাচ্ছে না।');
      }
      setMedia(data);
      setActiveMode(data.formats?.video?.length ? 'video' : 'audio');
    } catch (err) {
      const msg = err?.message || 'লিংকটি প্রসেস করতে সমস্যা হয়েছে।';
      if (msg.includes('Failed to fetch') || msg.includes('NetworkError')) {
        setError('সার্ভার প্রস্তুত হচ্ছে—অনুগ্রহ করে ২০ সেকেন্ড পর আবার চেষ্টা করুন।');
      } else {
        setError(msg);
      }
    } finally {
      setAnalyzing(false);
    }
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
      stage: 'Preparing your high-quality file...',
      progress: 5,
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
      if (!res.ok) throw new Error(data.detail || 'ডাউনলোড শুরু করা যায়নি।');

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
            setError(statusData.error || 'ডাউনলোড সম্পন্ন করা যায়নি।');
          }
        } catch {
          // wait for next tick
        }
      };

      poll();
      pollTimerRef.current = setInterval(poll, 1100);
    } catch (err) {
      setActiveFormatId(null);
      setJob(null);
      setError(err?.message || 'ডাউনলোড শুরু করতে সমস্যা হয়েছে।');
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
      setFbError('অন্তত ৩ অক্ষরের একটি মতামত লিখুন।');
      return;
    }
    setFbError('');
    setFbSending(true);
    try {
      const res = await fetch(apiUrl('/api/feedback'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: fbName.trim() || 'Guest User',
          rating: fbRating,
          category: fbCategory,
          message: fbMessage.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'সাবমিট করা যায়নি।');
      if (data.rating_summary) {
        setPublicConfig((prev) => ({ ...prev, rating_summary: data.rating_summary }));
      }
      setFbSent(true);
      setFbMessage('');
      setFbName('');
      setTimeout(() => setFbSent(false), 5000);
    } catch (err) {
      setFbError(err.message || 'ফিডব্যাক পাঠানো যায়নি।');
    } finally {
      setFbSending(false);
    }
  };

  // Hidden Admin View (Completely isolated from public DOM)
  if (adminOpen) {
    return (
      <AdminVault
        apiBase={apiBase}
        onApiBaseChange={(next) => setApiBase(next)}
        onConfigRefresh={fetchPublicConfig}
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
    <div>
      {/* Optional Top Announcement (Admin controlled) */}
      {publicConfig.announcement_text && (
        <div className="announcement-bar">{publicConfig.announcement_text}</div>
      )}

      {/* Sticky Header — Zero Technical Clutter */}
      <header className="header">
        <div className="container header-inner">
          <button
            type="button"
            className="brand-btn"
            onClick={handleLogoClick}
            aria-label={BRAND.fullName}
          >
            <span className="brand-logo-wrap">
              <BrandLogo size={40} />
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
              <a href="#coming-soon" className="nav-link highlight">
                Studio v2.0 ✨
              </a>
            )}
          </nav>

          <div className="header-actions">
            <a
              href={BRAND.creator.facebook}
              target="_blank"
              rel="noopener noreferrer"
              className="fb-nav-pill"
              aria-label="Follow Samiul Fahim on Facebook"
            >
              <FacebookIcon size={17} />
              <span>Facebook</span>
            </a>

            <button
              type="button"
              className="theme-btn"
              onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
              title={theme === 'light' ? 'Switch to Dark Mode' : 'Switch to Light Mode'}
              aria-label="Toggle color theme"
            >
              {theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section with 3D Floating Cards */}
      <section className="hero-wrap">
        <div className="hero-floaters" aria-hidden="true">
          <div className="floater floater-1">
            <Film size={16} color="#C52FCD" />
            <span>4K UHD · 60fps</span>
          </div>
          <div className="floater floater-2">
            <Sparkles size={16} color="#00B8D4" />
            <span>TikTok No Watermark</span>
          </div>
          <div className="floater floater-3">
            <Music size={16} color="#FF7171" />
            <span>320 kbps Studio MP3</span>
          </div>
          <div className="floater floater-4">
            <ShieldCheck size={16} color="#10B981" />
            <span>100% Zero-Leak</span>
          </div>
        </div>

        <div className="container hero-content">
          <div className="hero-badge">
            <Zap size={15} />
            <span>বাংলাদেশের #১ ফ্রি ও বিজ্ঞাপনমুক্ত 4K ভিডিও ডাউনলোডার</span>
          </div>

          <h1 className="hero-title">
            যেকোনো প্ল্যাটফর্মের ভিডিও ডাউনলোড করুন{' '}
            <span className="hero-title-grad">সর্বোচ্চ 4K কোয়ালিটিতে!</span>
          </h1>

          <p className="hero-sub">
            YouTube 4K, Facebook HD, TikTok ওয়াটারমার্ক ছাড়া, Instagram Reels ও Pinterest — মাত্র
            ১ ক্লিকে পেস্ট করুন আর সুপার-ফাস্ট সেভ করুন। কোনো বিজ্ঞাপন নেই, কোনো লগইন নেই!
          </p>

          {/* 4px Rainbow Gradient Framed Downloader Workspace */}
          <div className="rainbow-frame">
            <div className="workspace-card">
              <div className="workspace-top">
                <span className="workspace-hint">
                  <Sparkles size={16} color="#EE45AB" />
                  <span>Paste চাপলেই অটো অ্যানালাইজ হয়ে যাবে — কম ক্লিকে সেরা স্পিড</span>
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
                    Private &amp; Secure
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
                <div className="input-box">
                  <Link2 size={19} color="#8B5CF6" style={{ flexShrink: 0 }} />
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
                    aria-label="Video or Audio Link"
                    autoComplete="off"
                    spellCheck="false"
                  />
                  {url ? (
                    <button
                      type="button"
                      className="paste-chip"
                      onClick={() => {
                        setUrl('');
                        setError('');
                        inputRef.current?.focus();
                      }}
                      title="Clear"
                    >
                      <X size={15} />
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="paste-chip"
                      onClick={handlePasteAndReady}
                    >
                      <Clipboard size={15} />
                      <span>Paste</span>
                    </button>
                  )}
                </div>

                <button
                  type="submit"
                  className="glossy-cta"
                  disabled={analyzing || !urlIsValid}
                >
                  {analyzing ? (
                    <>
                      <Loader2 size={19} className="spin" />
                      <span>খোঁজা হচ্ছে...</span>
                    </>
                  ) : (
                    <>
                      <span>ডাউনলোড করুন</span>
                      <ArrowRight size={19} />
                    </>
                  )}
                </button>
              </form>

              <div className="workspace-trust">
                <span className="trust-pill">
                  <ShieldCheck size={16} color="#10B981" />
                  <span>কোনো ডাটা সংরক্ষণ করা হয় না · সম্পূর্ণ নিরাপদ</span>
                </span>
                <span>অনুমোদিত ও ব্যক্তিগত ব্যবহারের জন্য</span>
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
                      <span className="tag-pill grad">{media.platform}</span>
                      {media.no_watermark && (
                        <span className="tag-pill grad">✓ No Watermark</span>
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
                      <Film size={16} />
                      <span>Video (4K / HD MP4)</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeMode === 'audio'}
                      className={`seg-btn ${activeMode === 'audio' ? 'active' : ''}`}
                      onClick={() => setActiveMode('audio')}
                    >
                      <Music size={16} />
                      <span>Audio (MP3 / M4A)</span>
                    </button>
                  </div>

                  <span style={{ fontSize: '0.84rem', color: 'var(--ink-muted)', fontWeight: 600 }}>
                    যেকোনো কোয়ালিটিতে ক্লিক করলেই সেভ শুরু হবে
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

                        <div className="quality-foot">
                          {opt.recommended ? (
                            <span className="best-tag">
                              <Crown size={13} />
                              BEST QUALITY
                            </span>
                          ) : (
                            <span style={{ color: 'var(--ink-muted)', fontWeight: 500 }}>
                              Fast Save
                            </span>
                          )}
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                            {isBusy ? (
                              <Loader2 size={15} className="spin" />
                            ) : (
                              <Download size={15} />
                            )}
                            <span>{isBusy ? 'Preparing' : 'Save'}</span>
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {job && (
                  <div className="job-panel">
                    <div className="job-head">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                        {job.status === 'ready' ? (
                          <CheckCircle2 size={18} color="#10B981" />
                        ) : job.status === 'error' ? (
                          <AlertCircle size={18} color="#EF4444" />
                        ) : (
                          <Loader2 size={18} className="spin" color="#EE45AB" />
                        )}
                        <span>{job.stage}</span>
                      </span>
                      <span style={{ fontFamily: 'var(--font-mono)', color: '#EE45AB' }}>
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

                      {job.status === 'ready' && job.download_url && (
                        <button
                          type="button"
                          className="glossy-cta sm"
                          onClick={() => triggerFileDownload(job.download_url, job.filename)}
                        >
                          <Download size={15} />
                          <span>Save Again</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Impact Metrics Bar (Programming Hero 4px Gradient Frame) */}
          <div className="impact-frame">
            <div className="impact-grid">
              <div className="impact-item">
                <div className="impact-num grad-cyan">4K UHD</div>
                <div className="impact-label">সর্বোচ্চ ৬০fps কোয়ালিটি</div>
              </div>
              <div className="impact-item">
                <div className="impact-num grad-peach">No Watermark</div>
                <div className="impact-label">ক্লিন TikTok ও Reels</div>
              </div>
              <div className="impact-item">
                <div className="impact-num grad-magenta">0 Ads</div>
                <div className="impact-label">আজীবন বিজ্ঞাপনমুক্ত</div>
              </div>
              <div className="impact-item">
                <div className="impact-num grad-emerald">{ratingAvg} ★</div>
                <div className="impact-label">ইউজার রেটিং ও বিশ্বাস</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <main className="container">
        {/* 4-Step Pastel 3D Cards */}
        <section className="section">
          <div className="section-center">
            <span className="section-kicker">SUPER SIMPLE · ZERO CONFUSION</span>
            <h2 className="section-title">কেন সবাই সামিউল ডাউনলোডার বেছে নিচ্ছে?</h2>
            <p className="section-sub">
              কম ক্লিক, দারুণ স্পিড, আর একদম ক্লিন অভিজ্ঞতা — মোবাইল কিংবা পিসি, সব জায়গায় সমান স্মুথ।
            </p>
          </div>

          <div className="steps-4-grid">
            <div className="step-3d-card s1">
              <div className="step-num-big">01</div>
              <h3>১ ক্লিকে পেস্ট ও স্ক্যান</h3>
              <p>Paste বাটনে চাপলেই লিংক অটোমেটিক স্ক্যান হয়ে সব কোয়ালিটি চোখের সামনে চলে আসবে।</p>
            </div>
            <div className="step-3d-card s2">
              <div className="step-num-big">02</div>
              <h3>সত্যিকারের 4K ও HD</h3>
              <p>যেকোনো ভিডিওর সর্বোচ্চ রেজোলিউশন (4K, 2K, 1080p) ও ক্রিস্টাল ক্লিয়ার অডিও।</p>
            </div>
            <div className="step-3d-card s3">
              <div className="step-num-big">03</div>
              <h3>ওয়াটারমার্ক ছাড়াই TikTok</h3>
              <p>TikTok, Facebook Reels, Instagram ও Pinterest ভিডিও সেভ করুন একদম ক্লিন।</p>
            </div>
            <div className="step-3d-card s4">
              <div className="step-num-big">04</div>
              <h3>১০০% প্রাইভেসি গ্যারান্টি</h3>
              <p>কোনো অ্যাকাউন্ট বা পার্সোনাল ডাটা নেওয়া হয় না—ফাইল অটোমেটিক ডিলিট হয়ে যায়।</p>
            </div>
          </div>
        </section>

        {/* 12+ Supported Platforms with Official Vector Icons */}
        <section className="section" id="platforms">
          <div className="section-center">
            <span className="section-kicker">ALL-ROUNDER PLATFORM SUPPORT</span>
            <h2 className="section-title">সব জনপ্রিয় প্ল্যাটফর্ম এক জায়গায়</h2>
            <p className="section-sub">
              যেকোনো প্ল্যাটফর্মে ট্যাপ করে এখনই লিংক পেস্ট করুন — Pinterest, TikTok, Facebook, YouTube সহ আরও অনেক কিছু!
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
                  <PlatformIcon id={p.id} size={21} />
                </span>
                <div>
                  <div className="platform-name">{p.name}</div>
                  <div className="platform-tag">{p.tag}</div>
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* 100% Zero-Leak Security Architecture */}
        <section className="section" id="security">
          <div className="section-center">
            <span className="section-kicker">BANK-GRADE PRIVACY</span>
            <h2 className="section-title">১০০% নিরাপদ — কোনো ডাটা লিক হবে না</h2>
            <p className="section-sub">
              আপনার প্রাইভেসি আমাদের সর্বোচ্চ অগ্রাধিকার। কোনো স্প্যাম পপআপ, ম্যালওয়্যার বা গোপন ট্র্যাকিং নেই।
            </p>
          </div>

          <div className="security-grid">
            <div className="sec-card">
              <div className="sec-icon">
                <EyeOff size={21} />
              </div>
              <h3>Zero-Log নীতি</h3>
              <p>আপনার দেওয়া কোনো ভিডিও লিংক বা আইপি কখনো সংরক্ষণ বা শেয়ার করা হয় না।</p>
            </div>
            <div className="sec-card">
              <div className="sec-icon">
                <KeyRound size={21} />
              </div>
              <h3>প্রাইভেট সেশন টোকেন</h3>
              <p>প্রতিটি ডাউনলোড একটি এনক্রিপ্টেড ওয়ান-টাইম টোকেন দিয়ে সুরক্ষিত থাকে।</p>
            </div>
            <div className="sec-card">
              <div className="sec-icon">
                <Flame size={21} />
              </div>
              <h3>অটো-ডিলিট সিস্টেম</h3>
              <p>ডাউনলোড শেষ হলেই অস্থায়ী ফাইল স্বয়ংক্রিয়ভাবে সম্পূর্ণ মুছে ফেলা হয়।</p>
            </div>
            <div className="sec-card">
              <div className="sec-icon">
                <Lock size={21} />
              </div>
              <h3>এনক্রিপ্টেড HTTPS</h3>
              <p>শুরু থেকে শেষ পর্যন্ত সম্পূর্ণ এনক্রিপ্টেড কানেকশনে সরাসরি আপনার ডিভাইসে সেভ হয়।</p>
            </div>
          </div>
        </section>

        {/* Heartfelt Bengali Donation / Support Section (Admin Controllable!) */}
        {publicConfig.show_donation && (
          <section className="section" id="support">
            <div className="donation-frame">
              <div className="donation-box">
                <div>
                  <span className="donation-pill">
                    <Heart size={15} fill="#E2136E" color="#E2136E" />
                    <span>সাপোর্ট করুন · সম্পূর্ণ ঐচ্ছিক</span>
                  </span>
                  <h2 className="donation-title">{publicConfig.donation_title}</h2>
                  <p className="donation-msg">{publicConfig.donation_message}</p>
                </div>

                <div className="pay-list">
                  {(publicConfig.donation_methods || []).map((m) => (
                    <div key={m.id} className="pay-card">
                      <div className="pay-left">
                        <span className="pay-dot" style={{ backgroundColor: m.color || '#E2136E' }} />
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
                            <span>কপি হয়েছে</span>
                          </>
                        ) : (
                          <>
                            <Copy size={14} />
                            <span>কপি করুন</span>
                          </>
                        )}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Interactive 5-Star Rating & Feedback Section */}
        {publicConfig.show_feedback && (
          <section className="section" id="feedback">
            <div className="feedback-card">
              <div className="star-summary-box">
                <span className="section-kicker">USER RATING &amp; FEEDBACK</span>
                <div className="star-big-num">{ratingAvg}</div>
                <div className="star-row-display" aria-label={`Rated ${ratingAvg} out of 5`}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <Star key={n} size={22} fill="#F59E0B" color="#F59E0B" />
                  ))}
                </div>
                <div style={{ fontWeight: 700, fontSize: '0.92rem', marginBottom: 8 }}>
                  {ratingCount > 0
                    ? `${ratingCount}+ রিভিউ থেকে প্রাপ্ত রেটিং`
                    : 'বাংলাদেশের ক্রিয়েটরদের ভালোবাসা'}
                </div>
                <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>
                  কোনো নতুন ফিচার চান বা কোনো জায়গায় আরও উন্নতি দেখতে চান? আমাদের জানান—আপনার
                  মতামতই আমাদের সবচেয়ে বড় শক্তি!
                </p>
              </div>

              <form className="fb-form" onSubmit={handleFeedbackSubmit}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.88rem', marginBottom: 6 }}>
                    আপনার রেটিং দিন:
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
                            size={28}
                            fill={active ? '#F59E0B' : 'none'}
                            color={active ? '#F59E0B' : '#94A3B8'}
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
                  {['4K Quality', 'Speed ⚡', 'New Feature ✨', 'Design 🎨', 'Bug Fix'].map((c) => (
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
                  placeholder="আপনার নাম (ঐচ্ছিক)"
                  maxLength={60}
                />

                <textarea
                  rows={3}
                  className="fb-textarea"
                  value={fbMessage}
                  onChange={(e) => setFbMessage(e.target.value)}
                  placeholder="আপনার অভিজ্ঞতা বা নতুন কোনো আইডিয়া লিখুন..."
                  required
                />

                {fbError && <div style={{ color: '#EF4444', fontSize: '0.85rem', fontWeight: 600 }}>{fbError}</div>}
                {fbSent && (
                  <div style={{ color: '#10B981', fontSize: '0.88rem', fontWeight: 700 }}>
                    ধন্যবাদ! আপনার মূল্যবান রেটিং ও ফিডব্যাক সফলভাবে জমা হয়েছে ❤️
                  </div>
                )}

                <button type="submit" className="glossy-cta sm" disabled={fbSending}>
                  <Send size={15} />
                  <span>{fbSending ? 'পাঠানো হচ্ছে...' : 'ফিডব্যাক পাঠান'}</span>
                </button>
              </form>
            </div>
          </section>
        )}
      </main>

      {/* Cosmic Violet Coming Soon Monolith (Overlapping Pure Black Footer!) */}
      {publicConfig.show_coming_soon && (
        <section className="cosmic-section" id="coming-soon">
          <div className="container">
            <div className="cosmic-monolith">
              <div className="cosmic-badge">
                <span className="pulse-dot" />
                <span>COMING SOON · SAMIUL STUDIO v2.0</span>
              </div>
              <h2 className="section-title" style={{ color: '#FFFFFF', marginBottom: 10 }}>
                দারুণ কিছু আসছে খুব শীঘ্রই! 🚀
              </h2>
              <p style={{ margin: 0, maxWidth: 640, color: 'rgba(255,255,255,0.82)' }}>
                বাংলাদেশের কনটেন্ট ক্রিয়েটর ও ভিডিও এডিটরদের জন্য সম্পূর্ণ AI-পাওয়ার্ড নেক্সট-জেন
                আপডেট তৈরি হচ্ছে—একদম ফ্রিতে!
              </p>

              <div className="cosmic-grid">
                <div className="cosmic-card">
                  <Bot size={24} color="#FFAD49" />
                  <h3>Telegram Instant Bot</h3>
                  <p>টেলিগ্রামে লিংক পাঠালেই মুহূর্তের মধ্যে 4K ভিডিও ইনবক্সে চলে আসবে।</p>
                </div>
                <div className="cosmic-card">
                  <Wand2 size={24} color="#EE45AB" />
                  <h3>AI Bangla Captions</h3>
                  <p>যেকোনো ডাউনলোড করা ভিডিওর অটো বাংলা ও ইংরেজি সাবটাইটেল তৈরি হবে।</p>
                </div>
                <div className="cosmic-card">
                  <Scissors size={24} color="#00E5FF" />
                  <h3>Smart Clip Trimmer</h3>
                  <p>বড় ভিডিও থেকে শুধু পছন্দের ১৫ সেকেন্ড কেটে সরাসরি সেভ করার সুবিধা।</p>
                </div>
                <div className="cosmic-card">
                  <Layers size={24} color="#A78BFA" />
                  <h3>Playlist Batch Saver</h3>
                  <p>পুরো প্লেলিস্টের সব ভিডিও একসাথে কিউ দিয়ে ১ ক্লিকে ডাউনলোড।</p>
                </div>
              </div>

              <div className="cosmic-footer-row">
                <span style={{ color: 'rgba(255,255,255,0.85)', fontWeight: 600 }}>
                  নতুন আপডেটের খবর সবার আগে পেতে সামিউল ফাহিমের সাথে যুক্ত থাকুন!
                </span>
                <a
                  href={BRAND.creator.facebook}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="glossy-cta sm"
                >
                  <FacebookIcon size={17} />
                  <span>Follow on Facebook</span>
                </a>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Pure Black Luxury Footer + Personal Brand Spotlight (ONLY Facebook!) */}
      <footer
        className="black-footer"
        style={!publicConfig.show_coming_soon ? { paddingTop: 56 } : undefined}
      >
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
                  <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '1.35rem', margin: 0 }}>
                    {BRAND.creator.name}
                  </h2>
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      padding: '3px 10px',
                      borderRadius: 999,
                      background: 'rgba(238, 69, 171, 0.18)',
                      color: '#F472B6',
                      fontSize: '0.7rem',
                      fontWeight: 700,
                      fontFamily: 'var(--font-mono)',
                    }}
                  >
                    <BadgeCheck size={13} /> CREATOR
                  </span>
                </div>
                <p style={{ margin: '4px 0 3px', color: 'rgba(255,255,255,0.78)', fontSize: '0.9rem' }}>
                  {BRAND.creator.role}
                </p>
                <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: 'rgba(255,255,255,0.52)' }}>
                  {BRAND.creator.organization} · {BRAND.creator.location}
                </div>
              </div>
            </div>

            <a
              href={BRAND.creator.facebook}
              target="_blank"
              rel="noopener noreferrer"
              className="glossy-cta sm"
            >
              <FacebookIcon size={17} />
              <span>Connect on Facebook</span>
            </a>
          </div>

          <div className="footer-bottom">
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
              <BrandLogo size={26} />
              <span>
                <strong style={{ color: '#FFFFFF' }}>{BRAND.fullName}</strong> · Made with ❤️ in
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
              <h3 style={{ fontFamily: 'var(--font-display)', margin: 0, fontSize: '1.22rem' }}>
                {modal === 'privacy' ? 'Privacy Policy' : 'Terms of Use'}
              </h3>
              <button
                type="button"
                className="theme-btn"
                onClick={() => setModal(null)}
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>
            {modal === 'privacy' ? (
              <p style={{ color: 'var(--ink-secondary)', margin: 0, lineHeight: 1.7 }}>
                <strong>{BRAND.fullName}</strong> respects your privacy 100%. We never ask for
                accounts, never log your submitted video URLs, and protect every download with an
                encrypted one-time session token. Temporary files are automatically erased shortly
                after download.
              </p>
            ) : (
              <p style={{ color: 'var(--ink-secondary)', margin: 0, lineHeight: 1.7 }}>
                Please use {BRAND.fullName} only for personal, licensed, Creative Commons, or
                content you have permission to save. Users are responsible for following copyright
                laws and source platform guidelines.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
