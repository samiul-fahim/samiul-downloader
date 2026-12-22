import { PLATFORMS } from '../config';

export function detectPlatform(rawUrl) {
  if (!rawUrl || !rawUrl.trim()) return null;
  const candidate = rawUrl.trim();
  let host = '';
  try {
    const normalized = /^https?:\/\//i.test(candidate) ? candidate : `https://${candidate}`;
    host = new URL(normalized).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }

  for (const p of PLATFORMS) {
    if (p.hosts.some((h) => host === h || host.endsWith(`.${h}`))) {
      return p;
    }
  }
  if (host.includes('.')) {
    return {
      id: 'generic',
      name: host.split('.')[0].toUpperCase(),
      tag: 'Supported Link',
      color: '#C8FF00',
    };
  }
  return null;
}

export function isValidHttpUrl(rawUrl) {
  if (!rawUrl || !rawUrl.trim()) return false;
  try {
    const u = new URL(rawUrl.trim());
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname.includes('.');
  } catch {
    return false;
  }
}

export function formatViews(count) {
  if (!count || Number.isNaN(Number(count))) return null;
  const n = Number(count);
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)}B views`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M views`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K views`;
  return `${n.toLocaleString()} views`;
}
