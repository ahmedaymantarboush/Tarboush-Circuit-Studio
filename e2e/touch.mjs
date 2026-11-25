#!/usr/bin/env node
/**
 * Canvas touch-gesture tests (real touch events through CDP Input.dispatchTouchEvent, phone viewport).
 * Usage: node e2e/touch.mjs [--url http://localhost:5199]   Exit 1 if any check fails.
 * Observables (no test ids needed): the canvas root has touch-action:none and its background-size/position mirror zoom/pan.
 */
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
let base = args.includes('--url') ? args[args.indexOf('--url') + 1] : '';
let server;
if (!base) {
  const port = 5200 + Math.floor(Math.random() * 700);
  server = spawn('npx', ['vite', '--port', String(port), '--strictPort'], { cwd: path.join(here, '..'), stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('vite did not start')), 40000); server.stdout.on('data', (d) => { if (String(d).includes('Local')) { clearTimeout(t); res(); } }); });
  base = `http://localhost:${port}`;
}
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); };

for (const vp of [{ n: 'phone-390x844', w: 390, h: 844 }, { n: 'phone-360x640', w: 360, h: 640 }]) {
  const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  const jserrors = []; page.on('pageerror', (e) => jserrors.push(String(e)));
  await page.goto(`${base}/#/editor`, { waitUntil: 'load' });
  await page.waitForTimeout(1200);
  const canvas = page.locator('div[style*="touch-action: none"]').first();
  const state = () => canvas.evaluate((el) => { const s = el.style; const size = parseFloat(s.backgroundSize) / 22; const pos = s.backgroundPosition.split(' ').map(parseFloat); return { zoom: size, px: pos[0], py: pos[1] }; });
  const box = await canvas.boundingBox();
  check(`[${vp.n}] canvas present and fills most of the screen`, !!box && box.width >= vp.w * 0.95 && box.height >= vp.h * 0.4, JSON.stringify(box));
  if (!box) { await ctx.close(); continue; }
  const cx = box.x + box.width / 2, cy = box.y + box.height * 0.45;

  // 1. two-finger pinch out zooms in
  const z0 = await state();
  await touch('touchStart', [[cx - 30, cy], [cx + 30, cy]]);
  for (let i = 1; i <= 8; i++) await touch('touchMove', [[cx - 30 - i * 8, cy], [cx + 30 + i * 8, cy]]);
  await touch('touchEnd', []);
  const z1 = await state();
  check(`[${vp.n}] pinch-out zooms in`, z1.zoom > z0.zoom * 1.3, `${z0.zoom.toFixed(2)} -> ${z1.zoom.toFixed(2)}`);

  // 2. pinch in zooms out, clamped to [0.35, 2.4]
  await touch('touchStart', [[cx - 120, cy], [cx + 120, cy]]);
  for (let i = 1; i <= 14; i++) await touch('touchMove', [[cx - 120 + i * 8, cy], [cx + 120 - i * 8, cy]]);
  await touch('touchEnd', []);
  const z2 = await state();
  check(`[${vp.n}] pinch-in zooms out within limits`, z2.zoom < z1.zoom && z2.zoom >= 0.34 && z2.zoom <= 2.41, `${z1.zoom.toFixed(2)} -> ${z2.zoom.toFixed(2)}`);

  // 3. two-finger drag pans without changing zoom much
  const p0 = await state();
  await touch('touchStart', [[cx - 40, cy], [cx + 40, cy]]);
  for (let i = 1; i <= 8; i++) await touch('touchMove', [[cx - 40 + i * 6, cy + i * 4], [cx + 40 + i * 6, cy + i * 4]]);
  await touch('touchEnd', []);
  const p1 = await state();
  check(`[${vp.n}] two-finger drag pans`, Math.abs(p1.px - p0.px) > 20 && Math.abs(p1.zoom - p0.zoom) < 0.05, `pan ${Math.round(p0.px)},${Math.round(p0.py)} -> ${Math.round(p1.px)},${Math.round(p1.py)}`);

  // 4. one-finger drag on empty canvas pans (what ordinary people try first)
  const e0 = await state();
  const ex = box.x + 12, ey = box.y + box.height * 0.75; // empty area near the left edge, below the board
  await touch('touchStart', [[ex, ey]]);
  for (let i = 1; i <= 8; i++) await touch('touchMove', [[ex + i * 8, ey + i * 3]]);
  await touch('touchEnd', []);
  const e1 = await state();
  check(`[${vp.n}] one-finger drag on empty canvas pans`, Math.abs(e1.px - e0.px) > 20, `pan x ${Math.round(e0.px)} -> ${Math.round(e1.px)}`);

  // 5. gestures must not scroll or zoom the page itself
  const pageState = await page.evaluate(() => ({ sx: window.scrollX, sy: window.scrollY, vv: window.visualViewport?.scale ?? 1 }));
  check(`[${vp.n}] page itself did not scroll/zoom during gestures`, pageState.sx === 0 && pageState.sy === 0 && Math.abs(pageState.vv - 1) < 0.01, JSON.stringify(pageState));

  // 6. a part can be dragged by one finger (R1 resistor label as handle)
  const part = page.getByText(/^R1\b/).first();
  if (await part.count()) {
    const b0 = await part.boundingBox();
    if (b0) {
      const sx = b0.x + b0.width / 2, sy = b0.y - 12; // R1 label sits under the resistor body; the body is the handle
      await touch('touchStart', [[sx, sy]]);
      for (let i = 1; i <= 8; i++) await touch('touchMove', [[sx + i * 5, sy + i * 5]]);
      await touch('touchEnd', []);
      await page.waitForTimeout(150);
      const b1 = await part.boundingBox();
      // the finger moved 40px in x and y; at the current zoom the part must follow it 1:1 (within 12px)
      const moved = b1 && Math.abs(b1.x - b0.x - 40) <= 12 && Math.abs(b1.y - b0.y - 40) <= 12;
      check(`[${vp.n}] one-finger drag moves a part 1:1 with the finger`, !!moved, b1 ? `${Math.round(b0.x)},${Math.round(b0.y)} -> ${Math.round(b1.x)},${Math.round(b1.y)}` : 'part vanished');
    }
  } else check(`[${vp.n}] one-finger drag moves a part 1:1 with the finger`, false, 'no part labelled R1 found in the default project (test needs a default part)');

  // 7. tap targets of the canvas toolbar and mobile tabs
  const small = await page.evaluate(() => [...document.querySelectorAll('button, select, [role=button]')].map((el) => ({ el, r: el.getBoundingClientRect(), s: getComputedStyle(el) }))
    .filter(({ r, s }) => r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && (r.width < 44 || r.height < 44))
    .map(({ el, r }) => `${(el.getAttribute('aria-label') || el.title || el.textContent || el.tagName).trim().slice(0, 24)} ${Math.round(r.width)}x${Math.round(r.height)}`));
  check(`[${vp.n}] every visible button/select is at least 44x44`, small.length === 0, small.length ? `${small.length} too small, e.g. ${small.slice(0, 6).join('; ')}` : '');
  const tabs = await page.locator('.mobile-bottom-tabs button').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
  check(`[${vp.n}] bottom tabs are 44px tall and reachable`, tabs.length >= 4 && tabs.every(([w, h]) => w >= 44 && h >= 44), JSON.stringify(tabs));

  check(`[${vp.n}] no JS errors during gestures`, jserrors.length === 0, jserrors[0] ?? '');
  await ctx.close();
}
await browser.close();
server?.kill();
const failed = results.filter((r) => !r.ok);
console.log(`\ntouch: ${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
