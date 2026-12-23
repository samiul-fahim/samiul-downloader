export const BRAND = {
  wordmark: 'Samiul',
  product: 'Downloader',
  fullName: 'Samiul Downloader',
  creator: {
    name: 'Samiul Fahim',
    role: 'AI Specialist & Creative Builder',
    organization: 'ATS 25 Media & Marketing',
    location: 'Barisal, Bangladesh',
    avatar: 'https://avatars.githubusercontent.com/u/253019100?v=4',
    facebook: 'https://www.facebook.com/m.samiulfahim31',
  },
};

export const PLATFORMS = [
  {
    id: 'youtube',
    name: 'YouTube',
    tag: 'Up to 4K · 60fps',
    color: '#FF0033',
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
    id: 'tiktok',
    name: 'TikTok',
    tag: 'No Watermark HD',
    color: '#00D4C8',
    hosts: ['tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com'],
    example: 'https://www.tiktok.com/@user/video/...',
  },
  {
    id: 'instagram',
    name: 'Instagram',
    tag: 'Reels & Stories',
    color: '#E1306C',
    hosts: ['instagram.com', 'instagr.am'],
    example: 'https://www.instagram.com/reel/...',
  },
  {
    id: 'pinterest',
    name: 'Pinterest',
    tag: 'HD Pins & Videos',
    color: '#E60023',
    hosts: ['pinterest.com', 'pin.it'],
    example: 'https://www.pinterest.com/pin/...',
  },
  {
    id: 'x',
    name: 'X (Twitter)',
    tag: 'HD MP4 Clips',
    color: '#111827',
    hosts: ['x.com', 'twitter.com', 't.co'],
    example: 'https://x.com/user/status/...',
  },
  {
    id: 'vimeo',
    name: 'Vimeo',
    tag: 'Cinema 4K',
    color: '#1AB7EA',
    hosts: ['vimeo.com', 'player.vimeo.com'],
    example: 'https://vimeo.com/...',
  },
  {
    id: 'reddit',
    name: 'Reddit',
    tag: 'Video + Audio',
    color: '#FF4500',
    hosts: ['reddit.com', 'redd.it', 'v.redd.it'],
    example: 'https://www.reddit.com/r/...',
  },
  {
    id: 'dailymotion',
    name: 'Dailymotion',
    tag: 'Full HD MP4',
    color: '#0066DC',
    hosts: ['dailymotion.com', 'dai.ly'],
    example: 'https://www.dailymotion.com/video/...',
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
    color: '#FF5500',
    hosts: ['soundcloud.com', 'on.soundcloud.com'],
    example: 'https://soundcloud.com/...',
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

export const DEFAULT_PUBLIC_CONFIG = {
  show_donation: true,
  donation_title: 'আপনার ভালোবাসা ও সাপোর্টেই আমাদের পথচলা ❤️',
  donation_message:
    'এই ওয়েবসাইটটি সবার জন্য সম্পূর্ণ ফ্রি এবং বিজ্ঞাপনমুক্ত রাখতে প্রতি মাসে হাই-স্পিড সার্ভার ও রক্ষণাবেক্ষণ খরচ বহন করতে হয়। কোনো বিরক্তিকর অ্যাড ছাড়াই যাতে আপনারা আজীবন ৪কে কোয়ালিটিতে ফ্রি ডাউনলোড করতে পারেন, তাই আপনার সামান্য ভালোবাসা ও ডোনেশন আমাকে আরও নতুন অসাধারণ ফিচার বানাতে দারুণভাবে অনুপ্রাণিত করবে!',
  donation_methods: [
    { id: 'bkash', label: 'bKash (Personal)', number: '01700-000000', note: 'Send Money', color: '#E2136E' },
    { id: 'nagad', label: 'Nagad (Personal)', number: '01800-000000', note: 'Send Money', color: '#F6921E' },
    { id: 'rocket', label: 'Rocket (Personal)', number: '01900-000000', note: 'Send Money', color: '#8C3494' },
  ],
  show_feedback: true,
  show_coming_soon: true,
  announcement_text: '',
  ga_measurement_id: 'G-X2M552J4RC',
  rating_summary: { average: 4.9, count: 0 },
};

const API_STORAGE_KEY = 'samiul_dl_endpoint_v3';

export function getApiBaseUrl() {
  try {
    const saved = localStorage.getItem(API_STORAGE_KEY);
    if (saved && saved.trim()) {
      return saved.trim().replace(/\/+$/, '');
    }
  } catch {
    // ignore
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
