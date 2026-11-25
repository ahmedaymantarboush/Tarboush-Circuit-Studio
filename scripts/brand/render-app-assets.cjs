// Renders the raster app icons from the SVG masters with headless Chrome (puppeteer-core), for machines without rsvg-convert.
// Output: public/icons/*.png, public/favicon.ico source PNGs, desktop/build/icon.png, og-image.png; ICO files are built by scripts/brand/pack-ico.py.
const fs = require('fs'); const path = require('path');
const puppeteer = require(process.env.PUPPETEER_CORE || 'puppeteer-core');
const root = path.join(__dirname, '..', '..');
const rd = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const tmp = process.env.BRAND_TMP || '/tmp/brand-render';
fs.mkdirSync(tmp, { recursive: true });
(async () => {
  const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox', '--allow-file-access-from-files'], headless: 'new' });
  const pg = await b.newPage();
  const render = async (svgText, w, h, out, bg) => {
    const svg = svgText.replace(/width="[^"]*" height="[^"]*"/, `width="${w}" height="${h}"`);
    await pg.setViewport({ width: w, height: h });
    await pg.setContent(`<body style="margin:0;background:${bg || 'transparent'}">${svg}</body>`);
    await pg.screenshot({ path: out, omitBackground: !bg });
  };
  const icon = rd('public/brand/logo-icon.svg'); const fav = rd('public/brand/favicon.svg');
  await render(icon, 192, 192, path.join(root, 'public/icons/icon-192.png'));
  await render(icon, 512, 512, path.join(root, 'public/icons/icon-512.png'));
  await render(icon, 1024, 1024, path.join(root, 'desktop/build/icon.png'));
  // maskable: full-bleed dark square with the small mark inside the safe zone
  const small = rd('public/brand/fezbot/icon-small-dark.svg');
  const maskable = (s) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s} ${s}" width="${s}" height="${s}"><rect width="${s}" height="${s}" fill="#0D1017"/><g transform="translate(${s * 0.17} ${s * 0.17}) scale(${(s * 0.66) / 64})">${small.replace(/^[\s\S]*?<title>[^<]*<\/title>/, '').replace('</svg>', '')}</g></svg>`;
  await render(maskable(512), 512, 512, path.join(root, 'public/icons/icon-maskable-512.png'), '#0D1017');
  await render(maskable(180), 180, 180, path.join(root, 'public/icons/apple-touch-icon.png'), '#0D1017');
  for (const s of [16, 32, 48]) await render(fav, s, s, path.join(tmp, `fav${s}.png`));
  for (const s of [16, 24, 32, 48, 64, 128, 256]) await render(icon, s, s, path.join(tmp, `ico${s}.png`));
  await render(rd('public/brand/og-image.svg').replace('href="logo-horizontal.svg"', `href="data:image/svg+xml;base64,${Buffer.from(rd('public/brand/logo-horizontal.svg')).toString('base64')}"`), 1200, 630, path.join(root, 'public/og-image.png'), '#0D1017');
  await b.close();
})();
