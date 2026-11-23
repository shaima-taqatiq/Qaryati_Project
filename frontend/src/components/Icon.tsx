import type { CSSProperties } from 'react';

const paths = {
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
    </>
  ),
  moon: <path d="M20.7 13.3A9 9 0 0 1 10.7 3.2 9 9 0 1 0 20.7 13.3Z" />,
  globe: (
    <>
      <circle cx="12" cy="12" r="9" />
      <ellipse cx="12" cy="12" rx="4" ry="9" />
      <path d="M3 12h18" />
    </>
  ),
  arrow: <path d="M19 12H5m6-6-6 6 6 6" />,
  chevron: <path d="m14 7-5 5 5 5" />,
  eye: (
    <>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  eyeOff: (
    <>
      <path d="m3 3 18 18M10.5 5.1 12 5c6.5 0 10 7 10 7a21 21 0 0 1-3 3.7M6 6.7A21 21 0 0 0 2 12s3.5 7 10 7a12 12 0 0 0 5-1.2" />
      <path d="M10 10a3 3 0 0 0 4 4" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="10" width="14" height="11" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2" />
    </>
  ),
  shield: (
    <>
      <path d="M12 2 3.5 6v6c0 5 8.5 10 8.5 10s8.5-5 8.5-10V6L12 2Z" />
      <path d="m8 12 3 3 5-6" />
    </>
  ),
  users: (
    <>
      <circle cx="9" cy="8" r="3" />
      <path d="M3 21v-3a6 6 0 0 1 12 0v3M17 5a3 3 0 0 1 0 6m4 10v-3a6 6 0 0 0-3-5" />
    </>
  ),
  verify: (
    <>
      <rect x="5" y="4" width="14" height="17" rx="2" />
      <path d="M9 4V2h6v2M8 13l3 3 5-6" />
    </>
  ),
  audit: (
    <>
      <path d="M15 3H5v18h14V7l-4-4Z" />
      <path d="M14 3v5h5M8 12h8m-8 4h6" />
    </>
  ),
  grid: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </>
  ),
  book: (
    <>
      <path d="M12 5C8 2 3 3 3 3v16s5-1 9 2c4-3 9-2 9-2V3s-5-1-9 2Zm0 0v16" />
    </>
  ),
  mail: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m3 6 9 7 9-7" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6m0-10v.1" />
    </>
  ),
  check: <path d="m5 12 4 4L19 6" />,
  close: <path d="m6 6 12 12M6 18 18 6" />,
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  leaf: (
    <>
      <path d="M20 3C9 1 3 7 5 14s14 8 15-11Z" />
      <path d="M3 21 15 9m-7 7v-5m4 1h5" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  contrast: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 3v18" />
      <path d="M12 3a9 9 0 0 1 0 18Z" fill="currentColor" stroke="none" />
    </>
  ),
  external: (
    <>
      <path d="M14 3h7v7m0-7L10 14M10 3H3v18h18v-7" />
    </>
  ),
};

export type IconName = keyof typeof paths;
export function Icon({
  name,
  className = '',
  style,
}: {
  name: IconName;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <svg
      className={`icon ${className}`}
      style={style}
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

export function OliveMark({ className = '' }: { className?: string }) {
  return (
    <svg
      className={`olive-mark ${className}`}
      width="46"
      height="46"
      viewBox="0 0 60 60"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M18 47c8-9 16-22 20-36M21 42 13 26m16 4L18 17m17 1-2-9"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <path
        d="M23 39c-9 1-14-5-13-13 8 0 14 5 13 13Zm7-11c-9-1-13-6-12-13 9 1 13 5 12 13Zm6-10c-7-2-10-7-8-13 7 2 10 7 8 13Zm-10 19c2-8 8-12 16-10-1 8-7 12-16 10Zm7-11c1-8 7-12 15-10-2 7-7 12-15 10Z"
        fill="currentColor"
      />
      <ellipse
        cx="16"
        cy="42"
        rx="3.3"
        ry="4.5"
        transform="rotate(-25 16 42)"
        fill="currentColor"
      />
    </svg>
  );
}
