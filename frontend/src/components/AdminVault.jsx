import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  BarChart3,
  Check,
  Download,
  Eye,
  EyeOff,
  HeartHandshake,
  KeyRound,
  Lock,
  LogOut,
  MessageSquare,
  Plus,
  RefreshCw,
  Save,
  Server,
  ShieldCheck,
  Sliders,
  Star,
  Trash2,
  Users,
} from 'lucide-react';
import { setApiBaseUrl } from '../config';

const ADMIN_TOKEN_KEY = 'samiul_vault_session_v4';

export default function AdminVault({ apiBase, onApiBaseChange, onConfigRefresh, onClose }) {
  const [token, setToken] = useState(() => {
    try {
      return sessionStorage.getItem(ADMIN_TOKEN_KEY) || '';
    } catch {
      return '';
    }
  });
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [authError, setAuthError] = useState('');
  const [loading, setLoading] = useState(false);

  const [tab, setTab] = useState('analytics'); // analytics | donations | feedback | site | security
  const [settings, setSettings] = useState(null);
  const [feedbacks, setFeedbacks] = useState([]);
  const [ratingSummary, setRatingSummary] = useState({ average: 4.9, count: 0 });
  const [analytics, setAnalytics] = useState(null);
  const [diagnostics, setDiagnostics] = useState(null);
  const [toast, setToast] = useState('');

  const [newLabel, setNewLabel] = useState('');
  const [newNumber, setNewNumber] = useState('');
  const [newNote, setNewNote] = useState('Send Money');
  const [newColor, setNewColor] = useState('#E2136E');

  const [curPwd, setCurPwd] = useState('');
  const [nextPwd, setNextPwd] = useState('');
  const [endpointInput, setEndpointInput] = useState(apiBase);
  const [ytCookiesInput, setYtCookiesInput] = useState('');

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3200);
  };

  const fetchOverview = useCallback(
    async (activeToken) => {
      if (!activeToken) return;
      setLoading(true);
      setAuthError('');
      try {
        const res = await fetch(`${apiBase}/api/vault/overview`, {
          headers: { Authorization: `Bearer ${activeToken}` },
        });
        if (res.status === 401) {
          sessionStorage.removeItem(ADMIN_TOKEN_KEY);
          setToken('');
          setAuthError('Session expired. Please sign in again.');
          return;
        }
        if (!res.ok) throw new Error('Unable to load admin data.');
        const data = await res.json();
        setSettings(data.settings);
        setFeedbacks(data.feedbacks || []);
        setRatingSummary(data.rating_summary || { average: 4.9, count: 0 });
        setAnalytics(data.analytics || null);
        setDiagnostics(data.diagnostics || null);
      } catch (err) {
        setAuthError(err.message || 'Cannot connect to backend server.');
      } finally {
        setLoading(false);
      }
    },
    [apiBase]
  );

  useEffect(() => {
    if (token) fetchOverview(token);
  }, [token, fetchOverview]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setAuthError('');
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/vault/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Invalid password.');
      sessionStorage.setItem(ADMIN_TOKEN_KEY, data.token);
      setToken(data.token);
      setPassword('');
    } catch (err) {
      setAuthError(err.message || 'Login failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = () => {
    sessionStorage.removeItem(ADMIN_TOKEN_KEY);
    setToken('');
    setSettings(null);
  };

  const saveSettings = async (nextSettings) => {
    const payload = nextSettings || settings;
    if (!payload) return;
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/vault/settings`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error('Failed to save settings.');
      const data = await res.json();
      setSettings(data.settings);
      onConfigRefresh?.();
      showToast('Saved & encrypted!');
    } catch (err) {
      setAuthError(err.message || 'Save failed.');
    } finally {
      setLoading(false);
    }
  };

  const addDonationMethod = () => {
    if (!newLabel.trim() || !newNumber.trim()) return;
    const item = {
      id: `pay_${Date.now().toString(36)}`,
      label: newLabel.trim(),
      number: newNumber.trim(),
      note: newNote.trim() || 'Send Money',
      color: newColor || '#E2136E',
    };
    const updated = {
      ...settings,
      donation_methods: [...(settings.donation_methods || []), item],
    };
    setSettings(updated);
    setNewLabel('');
    setNewNumber('');
    saveSettings(updated);
  };

  const removeDonationMethod = (id) => {
    const updated = {
      ...settings,
      donation_methods: (settings.donation_methods || []).filter((m) => m.id !== id),
    };
    setSettings(updated);
    saveSettings(updated);
  };

  const updateMethodField = (id, field, value) => {
    setSettings((prev) => ({
      ...prev,
      donation_methods: (prev.donation_methods || []).map((m) =>
        m.id === id ? { ...m, [field]: value } : m
      ),
    }));
  };

  const deleteFeedback = async (id) => {
    try {
      const res = await fetch(`${apiBase}/api/vault/feedback/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setFeedbacks((prev) => prev.filter((f) => f.id !== id));
        if (data.rating_summary) setRatingSummary(data.rating_summary);
        onConfigRefresh?.();
        showToast('Feedback removed.');
      }
    } catch {
      // ignore
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setAuthError('');
    try {
      const res = await fetch(`${apiBase}/api/vault/password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ current_password: curPwd, new_password: nextPwd }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Password update failed.');
      sessionStorage.setItem(ADMIN_TOKEN_KEY, data.token);
      setToken(data.token);
      setCurPwd('');
      setNextPwd('');
      showToast('Admin password updated!');
    } catch (err) {
      setAuthError(err.message);
    }
  };

  const handleSaveEndpoint = (e) => {
    e.preventDefault();
    const cleaned = setApiBaseUrl(endpointInput);
    onApiBaseChange(cleaned);
    showToast('Endpoint updated!');
  };

  if (!token) {
    return (
      <div className="vault-overlay">
        <div className="vault-login-card">
          <button type="button" className="vault-back-btn" onClick={onClose}>
            <ArrowLeft size={16} />
            <span>Back to Site</span>
          </button>

          <div className="vault-lock-icon">
            <Lock size={26} />
          </div>
          <h1 className="vault-title">Samiul Control Vault</h1>
          <p className="vault-sub">
            Encrypted owner console. Protected by PBKDF2-SHA256 &amp; origin-locked authentication.
          </p>

          <form onSubmit={handleLogin} className="vault-form">
            <div className="vault-input-wrap">
              <KeyRound size={17} />
              <input
                type={showPwd ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter admin password..."
                required
                autoFocus
              />
              <button
                type="button"
                className="vault-eye"
                onClick={() => setShowPwd((v) => !v)}
                aria-label="Toggle password visibility"
              >
                {showPwd ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>

            {authError && <div className="vault-error">{authError}</div>}

            <button type="submit" className="vault-primary-btn" disabled={loading || !password}>
              <ShieldCheck size={17} />
              <span>{loading ? 'Verifying...' : 'Unlock Control Center'}</span>
            </button>
          </form>
        </div>
      </div>
    );
  }

  const platformEntries = Object.entries(analytics?.platforms || {}).sort((a, b) => b[1] - a[1]);

  return (
    <div className="vault-overlay">
      <div className="vault-shell">
        <div className="vault-topbar">
          <div className="vault-topbar-left">
            <button type="button" className="vault-ghost-btn" onClick={onClose}>
              <ArrowLeft size={16} />
              <span>Live Site</span>
            </button>
            <div>
              <h1 className="vault-dash-title">Samiul Control Center</h1>
              <span className="vault-enc-badge">
                <ShieldCheck size={13} /> Origin-Locked · Encrypted Vault
              </span>
            </div>
          </div>

          <div className="vault-topbar-right">
            <button
              type="button"
              className="vault-ghost-btn"
              onClick={() => fetchOverview(token)}
            >
              <RefreshCw size={15} />
              <span>Refresh</span>
            </button>
            <button type="button" className="vault-danger-btn" onClick={handleLogout}>
              <LogOut size={15} />
              <span>Lock</span>
            </button>
          </div>
        </div>

        {toast && (
          <div className="vault-toast">
            <Check size={16} />
            <span>{toast}</span>
          </div>
        )}
        {authError && <div className="vault-error">{authError}</div>}

        <div className="vault-tabs">
          <button
            type="button"
            className={`vault-tab ${tab === 'analytics' ? 'active' : ''}`}
            onClick={() => setTab('analytics')}
          >
            <BarChart3 size={16} />
            <span>Visitors &amp; Analytics</span>
          </button>
          <button
            type="button"
            className={`vault-tab ${tab === 'donations' ? 'active' : ''}`}
            onClick={() => setTab('donations')}
          >
            <HeartHandshake size={16} />
            <span>Donations</span>
          </button>
          <button
            type="button"
            className={`vault-tab ${tab === 'feedback' ? 'active' : ''}`}
            onClick={() => setTab('feedback')}
          >
            <MessageSquare size={16} />
            <span>Feedback ({feedbacks.length})</span>
          </button>
          <button
            type="button"
            className={`vault-tab ${tab === 'site' ? 'active' : ''}`}
            onClick={() => setTab('site')}
          >
            <Sliders size={16} />
            <span>Site &amp; GA4</span>
          </button>
          <button
            type="button"
            className={`vault-tab ${tab === 'security' ? 'active' : ''}`}
            onClick={() => setTab('security')}
          >
            <Activity size={16} />
            <span>Security &amp; Engine</span>
          </button>
        </div>

        {tab === 'analytics' && (
          <div className="vault-card">
            <h2>Live Visitor &amp; Download Traffic</h2>
            <p style={{ marginTop: 0 }}>
              Privacy-safe anonymous counters — plus connect your Google Analytics 4 ID in the
              <strong> Site &amp; GA4</strong> tab for full country/device charts.
            </p>

            <div className="vault-stats-4">
              <div className="vault-stat-box">
                <Users size={18} color="#10B981" />
                <div className="vault-stat-num">{analytics?.today_visits ?? 0}</div>
                <span>Today&apos;s Visitors</span>
              </div>
              <div className="vault-stat-box">
                <BarChart3 size={18} color="#06B6D4" />
                <div className="vault-stat-num">{analytics?.total_visits ?? 0}</div>
                <span>Total Visitors</span>
              </div>
              <div className="vault-stat-box">
                <Download size={18} color="#818CF8" />
                <div className="vault-stat-num">{analytics?.total_downloads ?? 0}</div>
                <span>Total Downloads</span>
              </div>
              <div className="vault-stat-box">
                <Star size={18} color="#F59E0B" />
                <div className="vault-stat-num">{ratingSummary.average} ★</div>
                <span>{ratingSummary.count} User Reviews</span>
              </div>
            </div>

            <div style={{ marginTop: 22 }}>
              <h3 style={{ margin: '0 0 10px', fontSize: '0.95rem' }}>Downloads by Platform</h3>
              {platformEntries.length === 0 ? (
                <div className="vault-empty">Downloads will appear here by platform in real time.</div>
              ) : (
                <div className="vault-diag-list">
                  {platformEntries.map(([plat, cnt]) => (
                    <div key={plat}>
                      <span>{plat}</span>
                      <strong>{cnt} downloads</strong>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {settings && tab === 'donations' && (
          <div className="vault-card">
            <div className="vault-row-between">
              <div>
                <h2>Donation Section Visibility</h2>
                <p>Instantly show or hide the Support/Donation card on the homepage.</p>
              </div>
              <label className="vault-switch">
                <input
                  type="checkbox"
                  checked={Boolean(settings.show_donation)}
                  onChange={(e) => {
                    const updated = { ...settings, show_donation: e.target.checked };
                    setSettings(updated);
                    saveSettings(updated);
                  }}
                />
                <span>{settings.show_donation ? 'Visible' : 'Hidden'}</span>
              </label>
            </div>

            <div className="vault-field">
              <label>Donation Headline</label>
              <input
                type="text"
                value={settings.donation_title || ''}
                onChange={(e) => setSettings({ ...settings, donation_title: e.target.value })}
              />
            </div>

            <div className="vault-field">
              <label>Motivational Message (Bangla / English)</label>
              <textarea
                rows={3}
                value={settings.donation_message || ''}
                onChange={(e) => setSettings({ ...settings, donation_message: e.target.value })}
              />
            </div>

            <h3 style={{ marginTop: 22, marginBottom: 12 }}>Active Payment Numbers</h3>
            <div className="vault-methods-list">
              {(settings.donation_methods || []).map((m) => (
                <div key={m.id} className="vault-method-row">
                  <input
                    type="color"
                    value={m.color || '#E2136E'}
                    onChange={(e) => updateMethodField(m.id, 'color', e.target.value)}
                    className="vault-color"
                  />
                  <input
                    type="text"
                    value={m.label}
                    onChange={(e) => updateMethodField(m.id, 'label', e.target.value)}
                    placeholder="bKash (Personal)"
                  />
                  <input
                    type="text"
                    value={m.number}
                    onChange={(e) => updateMethodField(m.id, 'number', e.target.value)}
                    placeholder="017XX-XXXXXX"
                  />
                  <input
                    type="text"
                    value={m.note || ''}
                    onChange={(e) => updateMethodField(m.id, 'note', e.target.value)}
                    placeholder="Send Money"
                  />
                  <button
                    type="button"
                    className="vault-icon-del"
                    onClick={() => removeDonationMethod(m.id)}
                    title="Remove number"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>

            <div className="vault-add-row">
              <input
                type="color"
                value={newColor}
                onChange={(e) => setNewColor(e.target.value)}
                className="vault-color"
              />
              <input
                type="text"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="Method (e.g. bKash / Upay)"
              />
              <input
                type="text"
                value={newNumber}
                onChange={(e) => setNewNumber(e.target.value)}
                placeholder="Number / Link"
              />
              <input
                type="text"
                value={newNote}
                onChange={(e) => setNewNote(e.target.value)}
                placeholder="Note (Send Money)"
              />
              <button type="button" className="vault-add-btn" onClick={addDonationMethod}>
                <Plus size={16} />
                <span>Add</span>
              </button>
            </div>

            <div style={{ marginTop: 20, display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="vault-primary-btn"
                onClick={() => saveSettings(settings)}
                disabled={loading}
              >
                <Save size={16} />
                <span>Save Donation Settings</span>
              </button>
            </div>
          </div>
        )}

        {settings && tab === 'feedback' && (
          <div className="vault-card">
            <div className="vault-row-between">
              <div>
                <h2>
                  User Ratings &amp; Suggestions ({ratingSummary.average} ★ · {ratingSummary.count}{' '}
                  reviews)
                </h2>
                <p>Read improvement ideas and remove spam in 1 click.</p>
              </div>
              <label className="vault-switch">
                <input
                  type="checkbox"
                  checked={Boolean(settings.show_feedback)}
                  onChange={(e) => {
                    const updated = { ...settings, show_feedback: e.target.checked };
                    setSettings(updated);
                    saveSettings(updated);
                  }}
                />
                <span>{settings.show_feedback ? 'Form Active' : 'Hidden'}</span>
              </label>
            </div>

            {feedbacks.length === 0 ? (
              <div className="vault-empty">No user feedback submitted yet.</div>
            ) : (
              <div className="vault-fb-list">
                {feedbacks.map((fb) => (
                  <div key={fb.id} className="vault-fb-item">
                    <div>
                      <div className="vault-fb-head">
                        <strong>{fb.name}</strong>
                        <span className="vault-fb-stars">
                          <Star size={13} fill="#F59E0B" color="#F59E0B" /> {fb.rating}/5
                        </span>
                        <span className="vault-fb-cat">{fb.category}</span>
                      </div>
                      <p className="vault-fb-msg">{fb.message}</p>
                    </div>
                    <button
                      type="button"
                      className="vault-icon-del"
                      onClick={() => deleteFeedback(fb.id)}
                      title="Delete feedback"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {settings && tab === 'site' && (
          <div className="vault-card">
            <h2>Branding, Google Analytics (GA4) &amp; Modules</h2>

            <div className="vault-field">
              <label>Google Analytics 4 (GA4) Measurement ID</label>
              <input
                type="text"
                value={settings.ga_measurement_id || ''}
                onChange={(e) => setSettings({ ...settings, ga_measurement_id: e.target.value })}
                placeholder="G-XXXXXXXXXX"
              />
              <small style={{ color: '#94A3B8' }}>
                Paste your Measurement ID from analytics.google.com and click Save — live visitor
                tracking starts immediately!
              </small>
            </div>

            <div className="vault-field">
              <label>Downloaded Filename Branding (in brackets after original title)</label>
              <input
                type="text"
                value={settings.brand_suffix || ''}
                onChange={(e) => setSettings({ ...settings, brand_suffix: e.target.value })}
                placeholder="Samiul Downloader"
              />
              <small style={{ color: '#94A3B8' }}>
                Preview: <code>My Video ({settings.brand_suffix || 'Samiul Downloader'}).mp4</code>
              </small>
            </div>

            <div className="vault-field">
              <label>Top Announcement Ribbon (optional)</label>
              <input
                type="text"
                value={settings.announcement_text || ''}
                onChange={(e) => setSettings({ ...settings, announcement_text: e.target.value })}
                placeholder="Leave blank to hide"
              />
            </div>

            <div className="vault-row-between" style={{ marginTop: 16 }}>
              <div>
                <strong>Coming Soon (Studio v2.0) Showcase</strong>
                <p style={{ margin: 0, fontSize: '0.84rem' }}>
                  Show or hide the v2.0 teaser section.
                </p>
              </div>
              <label className="vault-switch">
                <input
                  type="checkbox"
                  checked={Boolean(settings.show_coming_soon)}
                  onChange={(e) => setSettings({ ...settings, show_coming_soon: e.target.checked })}
                />
                <span>{settings.show_coming_soon ? 'Visible' : 'Hidden'}</span>
              </label>
            </div>

            <div style={{ marginTop: 22, display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="vault-primary-btn"
                onClick={() => saveSettings(settings)}
                disabled={loading}
              >
                <Save size={16} />
                <span>Save Site &amp; GA4 Settings</span>
              </button>
            </div>
          </div>
        )}

        {tab === 'security' && (
          <div className="vault-grid-2">
            <div className="vault-card">
              <h2>Private Engine Diagnostics</h2>
              <p style={{ marginTop: 0 }}>Hidden from public users — visible only to you.</p>
              {diagnostics && (
                <div className="vault-diag-list">
                  <div>
                    <span>Status</span>
                    <strong style={{ color: '#10B981' }}>ONLINE (ORIGIN-LOCKED)</strong>
                  </div>
                  <div>
                    <span>Extractor Version</span>
                    <strong>{diagnostics.ytdlp_version}</strong>
                  </div>
                  <div>
                    <span>4K / MP3 Muxer</span>
                    <strong>{diagnostics.ffmpeg_ready ? 'Ready' : 'Missing'}</strong>
                  </div>
                  <div>
                    <span>YouTube PO-Token</span>
                    <strong style={{ color: diagnostics.pot_provider_active ? '#10B981' : '#F59E0B' }}>
                      {diagnostics.pot_provider_active ? 'Active (Rust)' : 'Fallback'}
                    </strong>
                  </div>
                  <div>
                    <span>Deno JS Solver</span>
                    <strong>{diagnostics.deno_ready ? 'Ready' : 'Node Fallback'}</strong>
                  </div>
                  <div>
                    <span>Cookies Boost</span>
                    <strong>{diagnostics.cookies_configured ? 'Active' : 'Standard'}</strong>
                  </div>
                </div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  saveSettings({ ...settings, yt_cookies_text: ytCookiesInput.trim() });
                  setYtCookiesInput('');
                }}
                style={{ marginTop: 18, paddingTop: 16, borderTop: '1px solid rgba(255,255,255,0.09)' }}
              >
                <div className="vault-field">
                  <label>YouTube 4K Unlock — Paste Netscape cookies.txt (Encrypted)</label>
                  <textarea
                    rows={3}
                    value={ytCookiesInput}
                    onChange={(e) => setYtCookiesInput(e.target.value)}
                    placeholder="# Netscape HTTP Cookie File... (Export from a secondary YouTube account using 'Get cookies.txt LOCALLY')"
                  />
                </div>
                <button type="submit" className="vault-primary-btn" disabled={loading}>
                  <Save size={15} />
                  <span>Save Encrypted YouTube Cookies</span>
                </button>
              </form>

              <form onSubmit={handleSaveEndpoint} style={{ marginTop: 20 }}>
                <div className="vault-field">
                  <label>
                    <Server size={13} /> Backend Endpoint Override
                  </label>
                  <input
                    type="url"
                    value={endpointInput}
                    onChange={(e) => setEndpointInput(e.target.value)}
                    placeholder="https://..."
                  />
                </div>
                <button type="submit" className="vault-ghost-btn">
                  Save Endpoint
                </button>
              </form>
            </div>

            <div className="vault-card">
              <h2>Change Admin Password</h2>
              <p style={{ marginTop: 0 }}>
                Replace the temporary default password with your private master password.
              </p>
              <form onSubmit={handleChangePassword}>
                <div className="vault-field">
                  <label>Current Password</label>
                  <input
                    type="password"
                    value={curPwd}
                    onChange={(e) => setCurPwd(e.target.value)}
                    required
                  />
                </div>
                <div className="vault-field">
                  <label>New Strong Password (min 6 chars)</label>
                  <input
                    type="password"
                    value={nextPwd}
                    onChange={(e) => setNextPwd(e.target.value)}
                    minLength={6}
                    required
                  />
                </div>
                <button type="submit" className="vault-primary-btn">
                  <KeyRound size={16} />
                  <span>Update Password</span>
                </button>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
