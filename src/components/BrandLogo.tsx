import React, { useId } from 'react';

export type BrandLogoVariant = 'icon' | 'mark' | 'horizontal' | 'mono' | 'favicon';

interface Props {
  variant?: BrandLogoVariant;
  /** Rendered height in px (width follows the artwork's aspect ratio). */
  size?: number;
  className?: string;
  title?: string;
}

const VIEWBOX: Record<BrandLogoVariant, string> = {
  icon: '0 0 128 128',
  favicon: '0 0 64 64',
  mark: '24 14 88 98',
  mono: '24 14 88 98',
  horizontal: '0 0 460 104',
};
const ASPECT: Record<BrandLogoVariant, number> = { icon: 1, favicon: 1, mark: 88 / 98, mono: 88 / 98, horizontal: 460 / 104 };

/** Cyber-Tarboush MCU mark. Gradient/filter ids are scoped per instance so several logos can share a page. */
const Mark: React.FC<{ id: string; mono?: boolean; glow?: boolean; heavy?: boolean }> = ({ id, mono, glow = true, heavy }) => {
  const ink = mono ? 'currentColor' : `url(#${id}-orange)`;
  const accent = mono ? 'currentColor' : '#E8772E';
  const hot = mono ? 'currentColor' : '#FF9852';
  const dark = mono ? 'none' : '#0D1017';
  const sw = heavy ? 4.5 : 4;
  const swIn = heavy ? 4 : 3.5;
  const swThin = heavy ? 2.5 : 2.2;
  return (
    <>
      <g stroke={mono ? 'currentColor' : '#94A3B8'} strokeWidth={sw} strokeLinecap="round">
        <line x1="40" y1="88" x2="40" y2="102" />
        <line x1="52" y1="88" x2="52" y2="104" />
        <line x1="64" y1="88" x2="64" y2="106" stroke={accent} />
        <line x1="76" y1="88" x2="76" y2="104" />
        <line x1="88" y1="88" x2="88" y2="102" />
      </g>
      <g filter={glow && !mono ? `url(#${id}-glow)` : undefined}>
        <path d="M 64 32 L 64 23 L 84 23 L 102 41 L 102 64" fill="none" stroke={ink} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="102" cy="70" r="6" fill={dark} stroke={accent} strokeWidth={swIn} />
        <circle cx="102" cy="30" r="2.5" fill={accent} opacity="0.6" />
      </g>
      <path
        d="M 45 34 H 83 A 5 5 0 0 1 87.9 38.1 L 94.5 82 A 5 5 0 0 1 89.6 88 H 38.4 A 5 5 0 0 1 33.5 82 L 40.1 38.1 A 5 5 0 0 1 45 34 Z"
        fill={mono ? 'none' : '#141821'}
        stroke={ink}
        strokeWidth={sw}
        strokeLinejoin="round"
      />
      <g stroke={ink} strokeWidth={swIn} strokeLinecap="round" strokeLinejoin="round">
        <line x1="48" y1="48" x2="80" y2="48" />
        <line x1="64" y1="48" x2="64" y2="75" />
        <path d="M 46 60 L 54 60 L 58 66 L 58 76" fill="none" stroke={accent} strokeWidth={swThin} opacity="0.85" />
        <path d="M 82 60 L 74 60 L 70 66 L 70 76" fill="none" stroke={accent} strokeWidth={swThin} opacity="0.85" />
      </g>
      <circle cx="48" cy="48" r="3.5" fill={hot} />
      <circle cx="80" cy="48" r="3.5" fill={hot} />
      <circle cx="64" cy="75" r="4" fill={dark} stroke={hot} strokeWidth="2.5" />
      <circle cx="46" cy="60" r="2.2" fill={accent} />
      <circle cx="82" cy="60" r="2.2" fill={accent} />
      <circle cx="64" cy="34" r="3.5" fill={hot} />
    </>
  );
};

const Tile: React.FC<{ id: string }> = ({ id }) => (
  <>
    <rect x="6" y="6" width="116" height="116" rx="26" fill={`url(#${id}-bg)`} stroke="#262D3D" strokeWidth="2" />
    <rect x="12" y="12" width="104" height="104" rx="20" fill="none" stroke="#E8772E" strokeOpacity="0.15" strokeWidth="1" strokeDasharray="6 4" />
  </>
);

export const BrandLogo: React.FC<Props> = ({ variant = 'mark', size = 24, className, title = 'Tarboush Circuit Studio' }) => {
  const id = `tcs${useId().replace(/:/g, '')}`;
  const height = size;
  const width = Math.round(size * ASPECT[variant]);
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={VIEWBOX[variant]}
      width={width}
      height={height}
      className={className}
      role="img"
      aria-label={title}
      color="#E8772E"
    >
      <title>{title}</title>
      <defs>
        <linearGradient id={`${id}-orange`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FF9852" />
          <stop offset="50%" stopColor="#E8772E" />
          <stop offset="100%" stopColor="#B85214" />
        </linearGradient>
        <linearGradient id={`${id}-bg`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#181C24" />
          <stop offset="100%" stopColor="#0D1017" />
        </linearGradient>
        <filter id={`${id}-glow`} x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="2.5" result="blur" />
          <feComposite in="SourceGraphic" in2="blur" operator="over" />
        </filter>
      </defs>

      {variant === 'icon' && (
        <>
          <Tile id={id} />
          <Mark id={id} />
        </>
      )}
      {variant === 'mark' && <Mark id={id} />}
      {variant === 'mono' && <Mark id={id} mono />}
      {variant === 'favicon' && (
        <>
          <rect x="2" y="2" width="60" height="60" rx="14" fill={`url(#${id}-bg)`} stroke="#262D3D" strokeWidth="1.5" />
          <g transform="translate(-4, -3) scale(0.55)">
            <Mark id={id} glow={false} heavy />
          </g>
        </>
      )}
      {variant === 'horizontal' && (
        <>
          <g transform="translate(4, 4) scale(0.75)">
            <Tile id={id} />
            <Mark id={id} />
          </g>
          <g transform="translate(112, 8)">
            <text x="0" y="46" fontFamily="'Inter','SF Pro Display','Segoe UI',system-ui,-apple-system,sans-serif" fontSize="36" fontWeight="800" letterSpacing="1.5" fill="#F8FAFC">
              TARB<tspan fill="#E8772E">O</tspan>USH
            </text>
            <line x1="2" y1="68" x2="30" y2="68" stroke="#E8772E" strokeWidth="2.5" strokeLinecap="round" />
            <circle cx="35" cy="68" r="3.5" fill="#0D1017" stroke="#E8772E" strokeWidth="2.2" />
            <text x="48" y="73" fontFamily="'JetBrains Mono','Fira Code','Courier New',monospace" fontSize="14" fontWeight="700" letterSpacing="6" fill="#E8772E">
              CIRCUIT STUDIO
            </text>
          </g>
        </>
      )}
    </svg>
  );
};
