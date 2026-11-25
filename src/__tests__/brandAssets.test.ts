import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const root = path.resolve(__dirname, '..', '..');
const read = (p: string) => fs.readFileSync(path.join(root, p));
const pngSize = (p: string) => { const b = read(p); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
const icoSizes = (p: string) => {
  const b = read(p); const n = b.readUInt16LE(4);
  return Array.from({ length: n }, (_, i) => b[6 + i * 16] || 256).sort((a, b2) => a - b2);
};

describe('Fez bot logo is wired in', () => {
  it('BrandLogo variants draw the fez bot, and the wordmark is paths, not live text', async () => {
    const React = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { BrandLogo } = await import('../components/BrandLogo');
    for (const variant of ['icon', 'mark', 'mono', 'favicon', 'horizontal'] as const) {
      const html = renderToStaticMarkup(React.createElement(BrandLogo, { variant, size: 40 }));
      expect(html, variant).toContain('aria-label="Tarboush Circuit Studio"');
      expect(html, variant).toContain('data-logo="fezbot"');
      expect(html, variant).not.toContain('<text');
    }
    const h = renderToStaticMarkup(React.createElement(BrandLogo, { variant: 'horizontal', size: 60 }));
    expect(h).toContain('data-wordmark');
  });
  it('web icons are the new set', () => {
    const fez = (p: string) => read(p).toString();
    expect(fez('public/favicon.svg')).toBe(fez('public/brand/fezbot/favicon.svg'));
    expect(fez('public/brand/favicon.svg')).toBe(fez('public/brand/fezbot/favicon.svg'));
    expect(fez('public/icons/icon.svg')).toBe(fez('public/brand/fezbot/app-icon-dark.svg'));
    expect(fez('public/brand/logo-icon.svg')).toBe(fez('public/brand/fezbot/app-icon-dark.svg'));
    expect(fez('public/brand/logo-horizontal.svg')).toBe(fez('public/brand/fezbot/horizontal-dark.svg'));
  });
  it('raster icons keep their sizes and come from the new art', () => {
    expect(pngSize('public/icons/icon-192.png')).toEqual([192, 192]);
    expect(pngSize('public/icons/icon-512.png')).toEqual([512, 512]);
    expect(pngSize('public/icons/icon-maskable-512.png')).toEqual([512, 512]);
    expect(pngSize('public/icons/apple-touch-icon.png')).toEqual([180, 180]);
    expect(pngSize('desktop/build/icon.png')).toEqual([1024, 1024]);
    expect(icoSizes('public/favicon.ico')).toEqual([16, 32, 48]);
    expect(icoSizes('desktop/build/icon.ico')).toEqual([16, 24, 32, 48, 64, 128, 256]);
    // the files are not the old chip art (sha256 prefixes of the old files)
    const sha = (p: string) => crypto.createHash('sha256').update(read(p)).digest('hex');
    const oldArt: Record<string, string> = {
      'public/icons/icon-512.png': '54a0ed9bf00e', 'desktop/build/icon.png': '1224a0a00ca1', 'public/favicon.ico': '938e398ea3b5',
      'public/icons/apple-touch-icon.png': '28aea0f5d727', 'public/icons/icon-192.png': '1bf4012bedd7',
      'public/icons/icon-maskable-512.png': '4c36922a8458', 'desktop/build/icon.ico': '940038a00bf3', 'desktop/build/icon.icns': 'b9cde0a7245a',
      'public/og-image.png': '97ab83dc6ad9',
    };
    for (const [file, prefix] of Object.entries(oldArt)) expect(sha(file).startsWith(prefix), file).toBe(false);
  });
});
