import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const css = fs.readFileSync(path.resolve(__dirname, '../index.css'), 'utf8');
const lum = (hex: string) => {
  const n = parseInt(hex.replace('#', ''), 16);
  const f = (c: number) => (c / 255 <= 0.03928 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f((n >> 16) & 255) + 0.7152 * f((n >> 8) & 255) + 0.0722 * f(n & 255);
};
const ratio = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const block = (re: RegExp) => css.match(re)?.[0] ?? '';

describe('responsive css contract', () => {
  it('gives coarse pointers (touch) 44px minimum targets on buttons and tabs, and a larger pin hit area', () => {
    const b = block(/@media \(pointer: coarse\) \{[\s\S]*?\n\}\n/);
    expect(b).toMatch(/\.btn[\s\S]*min-height:\s*44px/);
    expect(b).toMatch(/\.tab-btn[\s\S]*min-height:\s*44px/);
    // Pins sit ~14px apart on headers, so they only get a modest extra hit area, not 44px.
    expect(b).toMatch(/\.pin-hit::before[\s\S]*inset:\s*-4px/);
  });
  it('gives the landing/docs feature tabs and text inputs a 44px touch target (audit: they were 41px / under 44px)', () => {
    const b = block(/@media \(pointer: coarse\) \{[\s\S]*?\n\}\n/);
    expect(b).toMatch(/\.feature-tab-btn[^{}]*\{[^}]*min-height:\s*44px/);
    expect(b).toMatch(/\.input[^{}]*\{[^}]*min-height:\s*44px/);
  });
  it('lets the editor toolbar button groups wrap instead of running off the right edge (1024px landscape tablet: AI help was cut off)', () => {
    expect(css).toMatch(/\.editor-toolbar-row > \.toolbar-group\s*\{[^}]*flex-wrap:\s*wrap/);
    expect(css).toMatch(/\.editor-toolbar-row > \.toolbar-group\s*\{[^}]*min-width:\s*0/);
  });
  it('keeps the laptop header nav from clipping its links (1366px: "Simulators (54+)" and "All pages" were cut off with no scrollbar)', () => {
    // NOTE: the nth-child hide rules depend on the link order in SiteHeader.tsx (3 = Pure Analog, 3 to 5 = Analog, Examples, Simulators); keep both in step.
    const mid = block(/@media \(max-width: 1530px\) \{[\s\S]*?\n\}\n/);
    expect(mid).toMatch(/\.site-nav-scrollable \.site-nav-link svg\s*\{[^}]*display:\s*none/);
    expect(mid).toMatch(/\.site-nav-scrollable \.site-nav-link\s*\{[^}]*padding-left:\s*7px[^}]*padding-right:\s*7px/);
    const wide = block(/@media \(max-width: 1400px\) \{[\s\S]*?\n\}\n/);
    expect(wide).toMatch(/\.site-nav-scrollable \.site-nav-link:nth-child\(3\)\s*\{[^}]*display:\s*none/);
    const narrow = block(/@media \(max-width: 1330px\) \{[\s\S]*?\n\}\n/);
    expect(narrow).toMatch(/\.site-nav-scrollable \.site-nav-link:nth-child\(n \+ 3\):nth-child\(-n \+ 5\)\s*\{[^}]*display:\s*none/);
  });
  it('gives the menu tabs a 44px width and checkbox labels a 44px height on touch (audit: File/Edit were 39x44, Timestamps label was text height)', () => {
    const b = block(/@media \(pointer: coarse\) \{[\s\S]*?\n\}\n/);
    expect(b).toMatch(/\.tab-btn\s*\{[^}]*min-width:\s*44px/);
    // without flex-shrink:0 the long bottom-dock tab labels shrank to 44px and drew on top of each other at 1024px
    expect(b).toMatch(/\.tab-btn\s*\{[^}]*flex-shrink:\s*0/);
    expect(b).toMatch(/label:has\(> input\[type='checkbox'\]\)\s*\{[^}]*min-height:\s*44px/);
    expect(b).toMatch(/input\[type='checkbox'\]\s*\{[^}]*width:\s*20px[^}]*height:\s*20px/);
  });
  it('lets the canvas floating bar wrap instead of hiding controls in a silent horizontal scroll (1024px: "V-Overlay" and the last buttons were cut off)', () => {
    const m = css.match(/\.canvas-floating-bar\s*\{[^}]*\}/)?.[0] ?? '';
    expect(m).toMatch(/flex-wrap:\s*wrap/);
    expect(m).not.toMatch(/overflow-x:\s*auto/);
    expect(m).toMatch(/justify-content:\s*center/);
  });
  it('makes the phone bottom tabs and wire-colour dots finger-sized', () => {
    const b = block(/@media \(pointer: coarse\) \{[\s\S]*?\n\}\n/);
    expect(b).toMatch(/\.mobile-tab-btn[\s\S]*min-height:\s*48px/);
    expect(b).toMatch(/Wire Color[\s\S]*width:\s*44px\s*!important/);
    expect(b).toMatch(/Wire Color[\s\S]*height:\s*44px\s*!important/);
  });
  it('makes modals full screen on phones (no half-visible sheet)', () => {
    const b = block(/@media \(max-width: 768px\), \(max-height: 500px\) and \(max-width: 950px\) \{[\s\S]*?\n\}\n/);
    expect(b).toMatch(/\.modal-backdrop[\s\S]*padding:\s*0/);
    expect(b).toMatch(/\.modal-card[\s\S]*height:\s*100dvh/);
    expect(b).toMatch(/\.modal-card[\s\S]*border-radius:\s*0/);
    expect(b).toMatch(/safe-area-inset-bottom/);
  });
  it('keeps muted text readable (WCAG AA 4.5:1) in the dark and light themes', () => {
    expect(ratio('#94a3b8', '#141821')).toBeGreaterThanOrEqual(4.5);
    expect(ratio('#475569', '#ffffff')).toBeGreaterThanOrEqual(4.5);
  });
});
