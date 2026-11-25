import React, { useId } from 'react';
import { wordmarkPaths } from './brandWordmark';

export type BrandLogoVariant = 'icon' | 'mark' | 'horizontal' | 'mono' | 'favicon';

interface Props {
  variant?: BrandLogoVariant;
  /** Rendered height in px (width follows the artwork's aspect ratio). */
  size?: number;
  className?: string;
  title?: string;
}

const V = {
  chip: 'var(--logo-chip, #F1F5F9)',
  ac: 'var(--logo-ac, #FF9852)',
  eye: 'var(--logo-eye, #0D1017)',
  word: 'var(--logo-word, #F8FAFC)',
  sub: 'var(--logo-sub, #94A3B8)',
};
const H_W = 483; // horizontal lockup width: mascot + wordmark (matches public/brand/fezbot/horizontal-*.svg)
const VIEWBOX: Record<BrandLogoVariant, string> = {
  icon: '0 0 64 64',
  favicon: '0 0 64 64',
  mark: '0 -10 120 128',
  mono: '0 -10 120 128',
  horizontal: `0 -10 ${H_W} 128`,
};
const ASPECT: Record<BrandLogoVariant, number> = { icon: 1, favicon: 1, mark: 120 / 128, mono: 120 / 128, horizontal: H_W / 128 };

/** Full Fez bot mascot. Colours come from CSS variables (set for light and dark themes in index.css). */
const Bot: React.FC<{ mono?: boolean; maskId: string }> = ({ mono, maskId }) => {
  const chip = mono ? 'currentColor' : V.chip;
  const ac = mono ? 'currentColor' : V.ac;
  const eye = V.eye;
  const face = (
    <>
      <circle cx="44" cy="76" r="11" />
      <circle cx="76" cy="76" r="11" />
    </>
  );
  return (
    <g>
      {mono && (
        <mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="-10" width="120" height="128">
          <rect x="0" y="-10" width="120" height="128" fill="#fff" />
          <g fill="#000">{face}</g>
          <path d="M46 98Q60 108 74 98" fill="none" stroke="#000" strokeWidth="5" strokeLinecap="round" />
        </mask>
      )}
      <g fill={chip} mask={mono ? `url(#${maskId})` : undefined}>
        <rect x="8" y="46" width="14" height="8" rx="3" /><rect x="8" y="70" width="14" height="8" rx="3" /><rect x="8" y="94" width="14" height="8" rx="3" />
        <rect x="98" y="46" width="14" height="8" rx="3" /><rect x="98" y="70" width="14" height="8" rx="3" /><rect x="98" y="94" width="14" height="8" rx="3" />
        <rect x="18" y="34" width="84" height="80" rx="20" />
      </g>
      {!mono && (
        <>
          <g fill={eye}>{face}</g>
          <circle cx="47" cy="78" r="5" fill={ac} /><circle cx="79" cy="78" r="5" fill={ac} />
          <path d="M46 98Q60 108 74 98" fill="none" stroke={eye} strokeWidth="5" strokeLinecap="round" />
        </>
      )}
      <path d="M32 38L38 6Q39 2 43 2H77Q81 2 82 6L88 38Z" fill={ac} />
      <path d="M60 2C62 -10 84 -10 90 4L94 24" fill="none" stroke={ac} strokeWidth="4" strokeLinecap="round" />
      <circle cx="94" cy="28" r="5" fill={ac} />
    </g>
  );
};

/** Simplified small-size mark: no pins, bigger eyes. For favicon and app tile (always the dark-tile palette). */
const BotSmall: React.FC<{ smile?: boolean }> = ({ smile = true }) => (
  <>
    <rect x="9" y="26" width="46" height="32" rx="11" fill="#F1F5F9" />
    <circle cx="24" cy="41" r="7" fill="#0D1017" /><circle cx="40" cy="41" r="7" fill="#0D1017" />
    <circle cx="25.5" cy="42.5" r="3.2" fill="#FF9852" /><circle cx="41.5" cy="42.5" r="3.2" fill="#FF9852" />
    <path d="M17 27L21 9Q21.5 7 23.5 7H40.5Q42.5 7 43 9L47 27Z" fill="#FF9852" />
    <path d="M32 7C33 1 45 1 49 7L51 15" fill="none" stroke="#FF9852" strokeWidth="3" strokeLinecap="round" />
    <circle cx="51" cy="18" r="3.4" fill="#FF9852" />
    {smile && <path d="M27 51Q32 55 37 51" fill="none" stroke="#0D1017" strokeWidth="2.6" strokeLinecap="round" />}
  </>
);

const Wordmark: React.FC<{ text: string; gap: number; stroke: number; color: string; x: number; y: number; scale: number; name?: string }> = ({ text, gap, stroke, color, x, y, scale, name }) => {
  const { items } = wordmarkPaths(text, gap);
  return (
    <g data-wordmark={name} transform={`translate(${x} ${y}) scale(${scale})`} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
      {items.map((it, i) => <path key={i} transform={`translate(${it.x} 0)`} d={it.d} />)}
    </g>
  );
};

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
      data-logo="fezbot"
      color="#E8772E"
    >
      <title>{title}</title>
      {variant === 'icon' && (
        <>
          <rect x="0" y="0" width="64" height="64" rx="14" fill="#0D1017" />
          <g transform="translate(5.3 5.3) scale(0.834)"><BotSmall /></g>
        </>
      )}
      {variant === 'favicon' && (
        <>
          <rect x="0" y="0" width="64" height="64" rx="14" fill="#0D1017" />
          <g transform="translate(6 6) scale(0.8125)"><BotSmall smile={false} /></g>
        </>
      )}
      {variant === 'mark' && <Bot maskId={`${id}-m`} />}
      {variant === 'mono' && <Bot mono maskId={`${id}-m`} />}
      {variant === 'horizontal' && (
        <>
          <Bot maskId={`${id}-m`} />
          <Wordmark text="Tarboush" gap={4} stroke={7} color={V.word} x={150} y={22} scale={1.25} name="title" />
          <Wordmark text="CIRCUIT STUDIO" gap={12} stroke={6} color={V.sub} x={152} y={92} scale={0.5} name="subtitle" />
        </>
      )}
    </svg>
  );
};
