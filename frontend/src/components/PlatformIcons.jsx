import React from 'react';

export function BrandLogo({ size = 40 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="sdLogoBg" x1="4" y1="4" x2="60" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#C52FCD" />
          <stop offset="48%" stopColor="#EE45AB" />
          <stop offset="76%" stopColor="#FF7171" />
          <stop offset="100%" stopColor="#FFAD49" />
        </linearGradient>
        <linearGradient id="sdLogoGloss" x1="32" y1="4" x2="32" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="18" fill="url(#sdLogoBg)" />
      <rect x="5" y="4" width="54" height="26" rx="13" fill="url(#sdLogoGloss)" />
      <path d="M32 15V38" stroke="#FFFFFF" strokeWidth="5.5" strokeLinecap="round" />
      <path d="M21 29L32 40L43 29" stroke="#FFFFFF" strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M19 48H45" stroke="#FFFFFF" strokeWidth="4.8" strokeLinecap="round" strokeOpacity="0.95" />
    </svg>
  );
}

export function FacebookIcon({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M22 12.06C22 6.5 17.52 2 12 2S2 6.5 2 12.06c0 5.02 3.66 9.18 8.44 9.94v-7.03H7.9v-2.91h2.54V9.85c0-2.52 1.49-3.91 3.78-3.91 1.1 0 2.24.2 2.24.2v2.47h-1.26c-1.24 0-1.63.78-1.63 1.57v1.88h2.78l-.44 2.91h-2.34V22c4.78-.76 8.43-4.92 8.43-9.94Z" />
    </svg>
  );
}

export function PlatformIcon({ id, size = 20 }) {
  switch (id) {
    case 'youtube':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M23.5 6.2a3 3 0 0 0-2.1-2.12C19.55 3.6 12 3.6 12 3.6s-7.55 0-9.4.48A3 3 0 0 0 .5 6.2 31.4 31.4 0 0 0 0 12a31.4 31.4 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.12c1.85.48 9.4.48 9.4.48s7.55 0 9.4-.48a3 3 0 0 0 2.1-2.12A31.4 31.4 0 0 0 24 12a31.4 31.4 0 0 0-.5-5.8ZM9.6 15.6V8.4l6.3 3.6-6.3 3.6Z" />
        </svg>
      );
    case 'facebook':
      return <FacebookIcon size={size} />;
    case 'tiktok':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64c.298 0 .593.046.88.13V9.4a6.33 6.33 0 0 0-1-.08A6.34 6.34 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1.04-.1Z" />
        </svg>
      );
    case 'instagram':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M7.8 2h8.4C19.4 2 22 4.6 22 7.8v8.4a5.8 5.8 0 0 1-5.8 5.8H7.8C4.6 22 2 19.4 2 16.2V7.8A5.8 5.8 0 0 1 7.8 2Zm-.2 2A3.6 3.6 0 0 0 4 7.6v8.8C4 18.39 5.61 20 7.6 20h8.8a3.6 3.6 0 0 0 3.6-3.6V7.6C20 5.61 18.39 4 16.4 4H7.6Zm9.65 1.5a1.25 1.25 0 1 1 0 2.5 1.25 1.25 0 0 1 0-2.5ZM12 7a5 5 0 1 1 0 10 5 5 0 0 1 0-10Zm0 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z" />
        </svg>
      );
    case 'pinterest':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12.017 2C6.486 2 2 6.486 2 12.017c0 4.242 2.636 7.868 6.356 9.327-.088-.792-.167-2.008.035-2.872.182-.781 1.176-4.983 1.176-4.983s-.3-.6-.3-1.487c0-1.393.808-2.433 1.814-2.433.855 0 1.268.642 1.268 1.412 0 .86-.548 2.146-.831 3.338-.236.998.5 1.812 1.484 1.812 1.782 0 3.151-1.879 3.151-4.59 0-2.4-1.724-4.078-4.186-4.078-2.852 0-4.526 2.139-4.526 4.35 0 .862.332 1.786.746 2.288.082.1.094.187.069.289-.076.316-.245.998-.278 1.137-.044.183-.146.222-.337.134-1.257-.585-2.043-2.422-2.043-3.898 0-3.174 2.306-6.088 6.649-6.088 3.491 0 6.204 2.488 6.204 5.813 0 3.469-2.187 6.26-5.223 6.26-1.02 0-1.979-.53-2.307-1.156l-.627 2.392c-.227.874-.841 1.97-1.252 2.638.943.292 1.944.449 2.982.449 5.531 0 10.017-4.486 10.017-10.017S17.548 2 12.017 2Z" />
        </svg>
      );
    case 'x':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
        </svg>
      );
    case 'vimeo':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M22.875 9.222c-.425 2.385-3.405 8.31-6.15 11.86-2.85 3.69-5.13 4.44-6.9 2.22-1.14-1.44-2.13-5.64-3.18-9.84-.66-2.64-1.56-2.55-2.67-1.74l-.93-1.2c1.86-1.65 3.72-3.54 4.86-3.66 1.29-.12 2.07.75 2.37 2.61.33 2.04.78 4.98 1.26 6.27.51 1.38 1.2 1.05 2.13-.39.9-1.41 1.44-2.85 1.56-3.66.15-1.14-.33-1.71-1.41-1.71-.51 0-1.05.12-1.62.33 1.08-3.51 3.12-5.22 6.12-5.13 2.22.06 3.27 1.5 2.565 4.042Z" />
        </svg>
      );
    case 'reddit':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12 22C6.477 22 2 17.523 2 12S6.477 2 12 2s10 4.477 10 10-4.477 10-10 10Zm6.67-10.42a1.46 1.46 0 0 0-2.47-1.05 7.12 7.12 0 0 0-3.85-1.23l.65-3.08 2.13.45a1 1 0 1 0 .14-.65l-2.41-.51a.32.32 0 0 0-.38.24l-.73 3.44a7.14 7.14 0 0 0-3.89 1.23 1.46 1.46 0 1 0-1.61 2.39 2.87 2.87 0 0 0 0 .44c0 2.24 2.61 4.06 5.83 4.06s5.83-1.82 5.83-4.06a2.87 2.87 0 0 0 0-.44 1.46 1.46 0 0 0 .76-1.23ZM9.67 13a1 1 0 1 1 0-2 1 1 0 0 1 0 2Zm5.58 2.66a3.85 3.85 0 0 1-3.25.92 3.85 3.85 0 0 1-3.25-.92.28.28 0 0 1 .4-.4c.67.67 2.09.91 2.85.91s2.18-.24 2.85-.91a.28.28 0 0 1 .4.4Zm-.92-2.66a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z" />
        </svg>
      );
    case 'twitch':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M4.265 3 3 6.236v13.223h4.502V22l2.531-2.541h3.939L21 12.395V3H4.265Zm15.047 8.55-2.812 2.813h-4.501l-2.532 2.53v-2.53H5.672V4.688h13.64v6.862Zm-2.812-4.613v4.922h-1.688V6.937h1.688Zm-4.5 0v4.922h-1.688V6.937H12Z" />
        </svg>
      );
    case 'soundcloud':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M11.56 8.87V17h8.76c1.46 0 2.68-1.16 2.68-2.63 0-1.35-.98-2.46-2.29-2.61-.24-2.55-2.38-4.55-5-4.55-1.67 0-3.15.82-4.15 1.66ZM9.3 9.75c-.36 0-.65.29-.65.65v5.95c0 .36.29.65.65.65s.65-.29.65-.65V10.4c0-.36-.29-.65-.65-.65Zm-2.22 1.25c-.36 0-.65.29-.65.65v4.7c0 .36.29.65.65.65s.65-.29.65-.65v-4.7c0-.36-.29-.65-.65-.65Zm-2.22 1.3c-.36 0-.65.29-.65.65v3.4c0 .36.29.65.65.65s.65-.29.65-.65v-3.4c0-.36-.29-.65-.65-.65Zm-2.21 1.45c-.36 0-.65.29-.65.65v1.95c0 .36.29.65.65.65s.65-.29.65-.65V14.4c0-.36-.29-.65-.65-.65Z" />
        </svg>
      );
    default:
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2Zm-2 14.5v-9l7 4.5-7 4.5Z" />
        </svg>
      );
  }
}
