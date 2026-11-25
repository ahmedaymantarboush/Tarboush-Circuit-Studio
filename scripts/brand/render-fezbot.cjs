// Renders PNGs from the SVGs in public/brand/fezbot (needs puppeteer-core + a Chrome at CHROME or /usr/bin/google-chrome).
const fs = require('fs'); const path = require('path');
const puppeteer = require(process.env.PUPPETEER_CORE || 'puppeteer-core');
const dir = path.join(__dirname, '..', '..', 'public', 'brand', 'fezbot');
const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
(async () => {
  const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const pg = await b.newPage();
  const shot = async (svgName, size, outName, bg) => {
    const svg = read(svgName).replace(/width="\d+" height="\d+"/, `width="${size}" height="${size}"`);
    await pg.setViewport({ width: size, height: size });
    await pg.setContent(`<body style="margin:0;background:${bg || 'transparent'}">${svg}</body>`);
    await pg.screenshot({ path: path.join(dir, outName), omitBackground: !bg });
  };
  for (const s of [16, 32, 64, 256, 512]) await shot('icon-small-dark.svg', s, `icon-small-dark-${s}.png`);
  for (const s of [16, 32, 64, 256, 512]) await shot('icon-small-light.svg', s, `icon-small-light-${s}.png`);
  for (const s of [32, 64, 256, 512]) await shot('favicon.svg', s, `favicon-${s}.png`);
  await shot('app-icon-dark.svg', 512, 'app-icon-dark-512.png');
  await shot('app-icon-light.svg', 512, 'app-icon-light-512.png');
  await shot('icon-dark.svg', 512, 'icon-dark-512.png');
  await shot('icon-light.svg', 512, 'icon-light-512.png');
  await b.close();
})();
