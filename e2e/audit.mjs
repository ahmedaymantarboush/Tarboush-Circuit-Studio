#!/usr/bin/env node
/**
 * Responsive audit. Usage: node e2e/audit.mjs [--url http://localhost:5199] [--only phone-360x640,home] [--strict]
 * Starts `vite` itself when --url is not given. Local only; touches no network besides the dev server.
 * Fails (exit 1) on: horizontal scroll, controls hanging outside the viewport, overlapping controls,
 * touch targets under 44px (touch viewports). Writes e2e/out/report.json, report.md and screenshots.
 */
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VIEWPORTS, ROUTES } from './viewports.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, 'out');
const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const only = (arg('--only', '') || '').split(',').filter(Boolean);
const vpOnly = (arg('--vp', '') || '').split(',').filter(Boolean);
const MIN_TARGET = Number(arg('--min-target', 44));
let base = arg('--url', '');
fs.mkdirSync(OUT, { recursive: true });

async function startServer() {
  const port = 5200 + Math.floor(Math.random() * 700);
  const p = spawn('npx', ['vite', '--port', String(port), '--strictPort'], { cwd: path.join(here, '..'), stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('vite did not start')), 40000);
    p.stdout.on('data', (d) => { if (String(d).includes('Local')) { clearTimeout(t); res(); } });
    p.on('exit', () => rej(new Error('vite exited')));
  });
  return { p, url: `http://localhost:${port}` };
}

/** Runs in the page. Returns issues for the current DOM state. */
function inspect({ minTarget, touch }) {
  const vw = window.innerWidth, vh = window.innerHeight;
  const issues = [];
  const vis = (el) => {
    const s = getComputedStyle(el);
    if (s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) === 0 || s.pointerEvents === 'none') return null;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return null;
    return r;
  };
  const desc = (el) => {
    const t = (el.getAttribute('aria-label') || el.textContent || el.getAttribute('title') || el.getAttribute('placeholder') || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    return `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''}${t ? ` "${t}"` : ''}`;
  };
  const de = document.documentElement;
  if (de.scrollWidth > vw + 1) {
    const wide = [...document.body.querySelectorAll('*')].filter((e) => { const r = e.getBoundingClientRect(); return r.right > vw + 1 && r.width > 0 && vis(e); })
      .slice(0, 5).map(desc);
    issues.push({ type: 'h-scroll', severity: 'high', detail: `scrollWidth ${de.scrollWidth} > viewport ${vw}`, items: wide });
  }
  const sel = 'button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button], [role=tab], [role=menuitem], [tabindex]:not([tabindex="-1"])';
  // A control hidden behind a modal/overlay is not part of this state: keep only controls reachable at their centre.
  const reachable = (el, r) => {
    const x = Math.min(Math.max(r.left + r.width / 2, 0), vw - 1), y = Math.min(Math.max(r.top + r.height / 2, 0), vh - 1);
    const t = document.elementFromPoint(x, y);
    return !t || el === t || el.contains(t) || t.contains(el);
  };
  const ctrls = [...document.querySelectorAll(sel)].map((el) => ({ el, r: vis(el) })).filter((x) => x.r && (x.r.top > vh || x.r.bottom < 0 || reachable(x.el, x.r)));
  // controls outside the viewport horizontally (unreachable without scroll), ignoring ones inside scrollable containers
  const inScroller = (el) => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const s = getComputedStyle(p); if (/(auto|scroll)/.test(s.overflowX) && p.scrollWidth > p.clientWidth) return true; } return false; };
  for (const { el, r } of ctrls) {
    if ((r.right > vw + 1 || r.left < -1) && !inScroller(el)) issues.push({ type: 'offscreen-control', severity: 'high', detail: desc(el), items: [`left ${Math.round(r.left)} right ${Math.round(r.right)} of ${vw}`] });
  }
  // small targets
  for (const { el, r } of ctrls) {
    if (r.top > vh * 3) continue;
    // inline text links inside paragraphs are exempt (WCAG 2.5.8 inline exception)
    if (el.tagName === 'A' && getComputedStyle(el).display === 'inline') continue;
    if (el.tagName === 'INPUT' && /checkbox|radio/.test(el.type) && el.closest('label')) { const lr = el.closest('label').getBoundingClientRect(); if (lr.width >= minTarget && lr.height >= minTarget) continue; }
    if (r.width < minTarget - 0.5 || r.height < minTarget - 0.5) {
      issues.push({ type: 'small-target', severity: touch ? 'medium' : 'low', detail: desc(el), items: [`${Math.round(r.width)}x${Math.round(r.height)}`] });
    }
  }
  // overlapping controls (neither contains the other, overlap > 30% of the smaller one)
  for (let i = 0; i < ctrls.length; i++) for (let j = i + 1; j < ctrls.length; j++) {
    const a = ctrls[i], b = ctrls[j];
    if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
    const ox = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
    const oy = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
    if (ox <= 2 || oy <= 2) continue;
    const small = Math.min(a.r.width * a.r.height, b.r.width * b.r.height);
    if ((ox * oy) / small > 0.3) {
      // is the top element at the overlap centre actually one of them? (covered controls only count if really covered)
      const cx = Math.max(a.r.left, b.r.left) + ox / 2, cy = Math.max(a.r.top, b.r.top) + oy / 2;
      const top = document.elementFromPoint(cx, cy);
      if (!top) continue;
      issues.push({ type: 'overlap', severity: 'high', detail: `${desc(a.el)}  X  ${desc(b.el)}`, items: [`overlap ${Math.round(ox)}x${Math.round(oy)}`] });
    }
  }
  // tiny text
  let tiny = 0; const tinyEx = [];
  for (const el of document.querySelectorAll('body *')) {
    if (!el.childNodes.length || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    if (!vis(el)) continue;
    const fs = parseFloat(getComputedStyle(el).fontSize);
    if (fs < 11) { tiny++; if (tinyEx.length < 3) tinyEx.push(`${fs}px ${desc(el)}`); }
  }
  if (tiny) issues.push({ type: 'tiny-text', severity: 'low', detail: `${tiny} text nodes under 11px`, items: tinyEx });
  // modal that does not fit
  for (const m of document.querySelectorAll('.modal-card, [role=dialog]')) {
    const r = vis(m); if (!r) continue;
    if (r.width > vw + 1 || r.height > vh + 1 || r.left < -1 || r.top < -1) issues.push({ type: 'modal-overflow', severity: 'high', detail: desc(m), items: [`${Math.round(r.width)}x${Math.round(r.height)} in ${vw}x${vh}`] });
  }
  // low-contrast text (rough: WCAG ratio < 4.5 vs nearest opaque background), sample first 400 text nodes
  const parse = (c) => { const m = c.match(/[\d.]+/g); return m ? m.map(Number) : null; };
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  // Candidate backgrounds: the nearest opaque colour, or every colour stop of the nearest gradient (worst case wins), so gradient buttons are not read as transparent.
  const bgsOf = (el) => { for (let p = el; p; p = p.parentElement) { const cs = getComputedStyle(p); const img = cs.backgroundImage; if (img && img.includes('gradient')) { const stops = (img.match(/rgba?\([^)]*\)/g) || []).map(parse).filter((c) => c && (c.length === 3 || c[3] > 0.95)); if (stops.length) return stops; } const c = parse(cs.backgroundColor); if (c && (c.length === 3 || c[3] > 0.95)) return [c]; } return [[255, 255, 255]]; };
  let low = 0; const lowEx = []; let n = 0;
  for (const el of document.querySelectorAll('body *')) {
    if (n > 400) break;
    if (![...el.childNodes].some((x) => x.nodeType === 3 && x.textContent.trim())) continue;
    if (!vis(el)) continue; n++;
    const st = getComputedStyle(el); const fg = parse(st.color); if (!fg || fg.length === 4 && fg[3] < 0.95) continue;
    const l1 = lum(fg); const ratio = Math.min(...bgsOf(el).map((bg) => { const l2 = lum(bg); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); }));
    const big = parseFloat(st.fontSize) >= 18.66 || (parseFloat(st.fontSize) >= 14 && Number(st.fontWeight) >= 700);
    if (ratio < (big ? 3 : 4.5)) { low++; if (lowEx.length < 3) lowEx.push(`${ratio.toFixed(1)}:1 ${desc(el)}`); }
  }
  if (low) issues.push({ type: 'low-contrast', severity: 'medium', detail: `${low} text nodes under WCAG AA`, items: lowEx });
  return issues;
}

async function main() {
  let server;
  if (!base) { server = await startServer(); base = server.url; }
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const report = [];
  try {
    for (const vp of VIEWPORTS) {
      if (vpOnly.length && !vpOnly.includes(vp.name)) continue;
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.touch, isMobile: vp.mobile, deviceScaleFactor: 1 });
      await ctx.addInitScript(() => { try { localStorage.setItem('tcs-guided-tour-seen-v1', '1'); } catch {} });
      for (const route of ROUTES) {
        if (only.length && !only.includes(vp.name) && !only.includes(route)) continue;
        const page = await ctx.newPage();
        const errors = [];
        page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
        await page.goto(`${base}/#/${route}`, { waitUntil: 'load' });
        await page.waitForTimeout(900);
        const shot = `${vp.name}__${route}.png`;
        await page.screenshot({ path: path.join(OUT, shot) });
        const issues = await page.evaluate(inspect, { minTarget: MIN_TARGET, touch: vp.touch });
        for (const e of errors) issues.push({ type: 'js-error', severity: 'high', detail: e, items: [] });
        // modals reachable from the editor: open every top-level menu once
        report.push({ viewport: vp.name, route, state: 'page', shot, issues });
        await page.close();
      }
      // editor states: each top-menu / toolbar button opened once, then audited
      if (!only.length || only.includes(vp.name) || only.includes('editor-states')) {
        const page = await ctx.newPage();
        await page.goto(`${base}/#/editor`, { waitUntil: 'load' });
        await page.waitForTimeout(900);
        const n = await page.locator('header button, .menu-bar button, nav button, .toolbar button').count().catch(() => 0);
        for (let i = 0; i < Math.min(n, 25); i++) {
          const b = page.locator('header button, .menu-bar button, nav button, .toolbar button').nth(i);
          let label = '';
          try { label = ((await b.getAttribute('aria-label')) || (await b.innerText()) || `btn${i}`).trim().replace(/\W+/g, '_').slice(0, 24); await b.click({ timeout: 1500, trial: false }); } catch { continue; }
          await page.waitForTimeout(350);
          const shot = `${vp.name}__editor-state-${i}-${label}.png`;
          await page.screenshot({ path: path.join(OUT, shot) });
          const issues = await page.evaluate(inspect, { minTarget: MIN_TARGET, touch: vp.touch });
          report.push({ viewport: vp.name, route: 'editor', state: `after click "${label}"`, shot, issues });
          await page.keyboard.press('Escape').catch(() => {});
          await page.goto(`${base}/#/editor`).catch(() => {});
          await page.waitForTimeout(200);
        }
        await page.close();
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
    server?.p.kill();
  }
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  const rank = { high: 0, medium: 1, low: 2 };
  const agg = new Map();
  for (const r of report) for (const i of r.issues) {
    const k = `${i.severity}|${i.type}|${r.route}|${i.detail}`.slice(0, 240);
    const e = agg.get(k) ?? { ...i, route: r.route, viewports: new Set(), state: r.state };
    e.viewports.add(r.viewport); agg.set(k, e);
  }
  const rows = [...agg.values()].sort((a, b) => rank[a.severity] - rank[b.severity] || a.route.localeCompare(b.route));
  const md = ['# Responsive audit', '', `Viewports: ${VIEWPORTS.map((v) => v.name).join(', ')}`, `Min touch target: ${MIN_TARGET}px`, '',
    '| Sev | Type | Route/state | Detail | Viewports |', '|---|---|---|---|---|',
    ...rows.map((e) => `| ${e.severity} | ${e.type} | ${e.route} ${e.state === 'page' ? '' : e.state} | ${String(e.detail).replace(/\|/g, '/')} ${e.items?.[0] ? '(' + String(e.items[0]).replace(/\|/g, '/') + ')' : ''} | ${[...e.viewports].join(', ')} |`)];
  fs.writeFileSync(path.join(OUT, 'report.md'), md.join('\n') + '\n');
  const bad = rows.filter((e) => e.severity === 'high' || (args.includes('--strict') && e.severity !== 'low'));
  const bySev = (s) => rows.filter((e) => e.severity === s).length;
  console.log(`audit: ${report.length} states, issues high=${bySev('high')} medium=${bySev('medium')} low=${bySev('low')}; report: ${path.join(OUT, 'report.md')}`);
  fs.writeFileSync(path.join(OUT, `report-${vpOnly.join('+') || 'all'}.json`), JSON.stringify(report));
  process.exit(bad.length ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(2); });
