export const BRAND = {
  wordmark: 'samiul',
  product: 'DOWNLOADER',
  fullName: 'Samiul Downloader',
  tagline: 'YOUR MEDIA. STUDIO QUALITY.',
  creator: {
    name: 'Samiul Fahim',
    role: 'AI Specialist & Creative Technologist',
    organization: 'ATS 25 Media & Marketing',
    location: 'Barisal, Bangladesh',
    avatar: 'https://avatars.githubusercontent.com/u/253019100?v=4',
    email: 'md.samiulfahim31@gmail.com',
    links: {
      portfolio: 'https://samiulfahim26.netlify.app/',
      youtube: 'https://www.youtube.com/@SAMIULFAHIM26',
      facebook: 'https://www.facebook.com/m.samiulfahim31',
      github: 'https://github.com/samiul-fahim',
    },
  },
};

export const PLATFORMS = [
  {
    id: 'youtube',
    name: 'YouTube',
    tag: 'Up to 4K · 60fps',
    color: '#FF3B30',
    hosts: ['youtube.com', 'youtu.be', 'music.youtube.com'],
    example: 'https://www.youtube.com/watch?v=...',
  },
  {
    id: 'facebook',
    name: 'Facebook',
    tag: 'Reels & HD Video',
    color: '#1877F2',
    hosts: ['facebook.com', 'fb.watch', 'fb.com', 'm.facebook.com'],
    example: 'https://www.facebook.com/reel/...',
  },
  {
    id: 'instagram',
    name: 'Instagram',
    tag: 'Reels & Posts',
    color: '#E1306C',
    hosts: ['instagram.com', 'instagr.am'],
    example: 'https://www.instagram.com/reel/...',
  },
  {
    id: 'tiktok',
    name: 'TikTok',
    tag: 'HD · Clean Audio',
    color: '#00F2EA',
    hosts: ['tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com'],
    example: 'https://www.tiktok.com/@user/video/...',
  },
  {
    id: 'x',
    name: 'X (Twitter)',
    tag: 'HD MP4 & Clips',
    color: '#E5E7EB',
    hosts: ['x.com', 'twitter.com', 't.co'],
    example: 'https://x.com/user/status/...',
  },
  {
    id: 'vimeo',
    name: 'Vimeo',
    tag: 'Cinema Quality',
    color: '#1AB7EA',
    hosts: ['vimeo.com', 'player.vimeo.com'],
    example: 'https://vimeo.com/...',
  },
  {
    id: 'dailymotion',
    name: 'Dailymotion',
    tag: 'Full HD MP4',
    color: '#00A1F1',
    hosts: ['dailymotion.com', 'dai.ly'],
    example: 'https://www.dailymotion.com/video/...',
  },
  {
    id: 'reddit',
    name: 'Reddit',
    tag: 'Video + Audio Sync',
    color: '#FF5700',
    hosts: ['reddit.com', 'redd.it', 'v.redd.it'],
    example: 'https://www.reddit.com/r/...',
  },
  {
    id: 'twitch',
    name: 'Twitch',
    tag: 'Clips & VODs',
    color: '#9146FF',
    hosts: ['twitch.tv', 'clips.twitch.tv'],
    example: 'https://www.twitch.tv/videos/...',
  },
  {
    id: 'soundcloud',
    name: 'SoundCloud',
    tag: '320kbps MP3',
    color: '#FF7700',
    hosts: ['soundcloud.com', 'on.soundcloud.com'],
    example: 'https://soundcloud.com/...',
  },
  {
    id: 'pinterest',
    name: 'Pinterest',
    tag: 'HD Idea Pins',
    color: '#E60023',
    hosts: ['pinterest.com', 'pin.it'],
    example: 'https://www.pinterest.com/pin/...',
  },
  {
    id: 'bilibili',
    name: 'Bilibili',
    tag: 'HD Streams',
    color: '#00A1D6',
    hosts: ['bilibili.com', 'b23.tv'],
    example: 'https://www.bilibili.com/video/...',
  },
];

const API_STORAGE_KEY = 'samiul_downloader_api_base';

/**
 * Resolves the backend API base URL in priority order:
 * 1. User-configured override saved in localStorage (via Settings modal)
 * 2. Build-time VITE_API_BASE_URL (set automatically for GitHub Pages -> Render)
 * 3. Empty string "" (uses Vite local proxy /api -> http://127.0.0.1:8000 in dev)
 */
export function getApiBaseUrl() {
  try {
    const saved = localStorage.getItem(API_STORAGE_KEY);
    if (saved && saved.trim()) {
      return saved.trim().replace(/\/+$/, '');
    }
  } catch {
    // ignore storage access issues
  }
  const envUrl = (import.meta.env.VITE_API_BASE_URL || '').trim();
  return envUrl ? envUrl.replace(/\/+$/, '') : '';
}

export function setApiBaseUrl(url) {
  const clean = (url || '').trim().replace(/\/+$/, '');
  try {
    if (clean) {
      localStorage.setItem(API_STORAGE_KEY, clean);
    } else {
      localStorage.removeItem(API_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
  return clean;
}
