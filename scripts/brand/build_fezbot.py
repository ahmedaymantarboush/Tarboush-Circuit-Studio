#!/usr/bin/env python3
"""Builds the Fez bot logo set into public/brand/fezbot/. Original artwork drawn from basic shapes;
the wordmark is hand-built monoline rounded strokes (no font file, so no font licence involved).
Run: python3 scripts/brand/build_fezbot.py   then   node scripts/brand/render-fezbot.cjs  for PNGs."""
import os
OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'brand', 'fezbot')
os.makedirs(OUT, exist_ok=True)

DARK = dict(chip='#F1F5F9', ac='#FF9852', eye='#0D1017', word='#F8FAFC', sub='#94A3B8')   # for dark backgrounds
LIGHT = dict(chip='#0F172A', ac='#E8772E', eye='#FFFFFF', word='#0F172A', sub='#475569')  # for light backgrounds

# ---- monoline glyphs: (advance, path). y=0 top, y=40 baseline for caps; lowercase x-height top is y=12.
G = {
 'T': (26, 'M0 0H26M13 0V40'),
 'a': (30, 'M28 26A14 14 0 1 0 0 26A14 14 0 1 0 28 26M28 12V40'),
 'r': (22, 'M2 12V40M2 26Q2 12 20 14'),
 'b': (32, 'M2 0V40M30 26A14 14 0 1 0 2 26A14 14 0 1 0 30 26'),
 'o': (30, 'M28 26A14 14 0 1 0 0 26A14 14 0 1 0 28 26'),
 'u': (30, 'M2 12V28A12 12 0 0 0 26 28M26 12V40'),
 's': (30, 'M24 18Q22 12 14 12Q3 12 3 21Q3 26 14 26Q25 26 25 32Q25 40 14 40Q4 40 2 34'),
 'h': (31, 'M2 0V40M2 26Q2 12 15 12Q27 12 27 26V40'),
 'C': (34, 'M32 8A18 20 0 1 0 32 32'),
 'I': (6, 'M2 0V40'),
 'R': (32, 'M2 40V0H16Q30 0 30 11Q30 22 16 22H2M16 22L30 40'),
 'U': (34, 'M2 0V24A15 16 0 0 0 32 24V0'),
 'S': (32, 'M30 8Q28 0 16 0Q2 0 2 10Q2 20 16 20Q30 20 30 30Q30 40 16 40Q4 40 2 32'),
 'D': (34, 'M2 0V40H14Q32 40 32 20Q32 0 14 0H2'),
 'O': (34, 'M33 20A16 20 0 1 0 1 20A16 20 0 1 0 33 20'),
}
def word(text, gap, stroke, color, x, y, scale=1.0):
    """Returns an SVG group with the text as stroked paths (no <text>)."""
    parts, cx = [], 0
    for ch in text:
        if ch == ' ':
            cx += 22; continue
        adv, d = G[ch]
        parts.append(f'<path transform="translate({cx} 0)" d="{d}"/>')
        cx += adv + gap
    width = (cx - gap) * scale
    g = (f'<g transform="translate({x} {y}) scale({scale})" fill="none" stroke="{color}" stroke-width="{stroke}" '
         f'stroke-linecap="round" stroke-linejoin="round">' + ''.join(parts) + '</g>')
    return g, width

# ---- full mascot (icon-only, detailed). viewBox 0 -10 120 128 ----
def mascot_full(c):
    return f'''<g>
<g fill="{c['chip']}"><rect x="8" y="46" width="14" height="8" rx="3"/><rect x="8" y="70" width="14" height="8" rx="3"/><rect x="8" y="94" width="14" height="8" rx="3"/>
<rect x="98" y="46" width="14" height="8" rx="3"/><rect x="98" y="70" width="14" height="8" rx="3"/><rect x="98" y="94" width="14" height="8" rx="3"/>
<rect x="18" y="34" width="84" height="80" rx="20"/></g>
<circle cx="44" cy="76" r="11" fill="{c['eye']}"/><circle cx="76" cy="76" r="11" fill="{c['eye']}"/>
<circle cx="47" cy="78" r="5" fill="{c['ac']}"/><circle cx="79" cy="78" r="5" fill="{c['ac']}"/>
<path d="M46 98Q60 108 74 98" fill="none" stroke="{c['eye']}" stroke-width="5" stroke-linecap="round"/>
<path d="M32 38L38 6Q39 2 43 2H77Q81 2 82 6L88 38Z" fill="{c['ac']}"/>
<path d="M60 2C62 -10 84 -10 90 4L94 24" fill="none" stroke="{c['ac']}" stroke-width="4" stroke-linecap="round"/>
<circle cx="94" cy="28" r="5" fill="{c['ac']}"/></g>'''
FULL_VB = '0 -10 120 128'

# ---- simplified small-size mascot (favicon / app icon). viewBox 0 0 64 64, no pins, bigger eyes ----
def mascot_small(c, smile=True):
    s = f'''<rect x="9" y="26" width="46" height="32" rx="11" fill="{c['chip']}"/>
<circle cx="24" cy="41" r="7" fill="{c['eye']}"/><circle cx="40" cy="41" r="7" fill="{c['eye']}"/>
<circle cx="25.5" cy="42.5" r="3.2" fill="{c['ac']}"/><circle cx="41.5" cy="42.5" r="3.2" fill="{c['ac']}"/>
<path d="M17 27L21 9Q21.5 7 23.5 7H40.5Q42.5 7 43 9L47 27Z" fill="{c['ac']}"/>
<path d="M32 7C33 1 45 1 49 7L51 15" fill="none" stroke="{c['ac']}" stroke-width="3" stroke-linecap="round"/>
<circle cx="51" cy="18" r="3.4" fill="{c['ac']}"/>'''
    if smile:
        s += f'<path d="M27 51Q32 55 37 51" fill="none" stroke="{c["eye"]}" stroke-width="2.6" stroke-linecap="round"/>'
    return s

def svg(w, h, vb, body, title, bg=None):
    r = f'<rect x="{vb.split()[0]}" y="{vb.split()[1]}" width="{vb.split()[2]}" height="{vb.split()[3]}" fill="{bg}"/>' if bg else ''
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}" width="{w}" height="{h}" role="img" aria-label="{title}">'
            f'<title>{title}</title>{r}{body}</svg>\n')
def save(name, text):
    open(os.path.join(OUT, name), 'w').write(text)

for tag, c in (('dark', DARK), ('light', LIGHT)):
    # icon-only (detailed)
    save(f'icon-{tag}.svg', svg(240, 256, FULL_VB, mascot_full(c), 'Tarboush Circuit Studio'))
    # icon-only (simplified small)
    save(f'icon-small-{tag}.svg', svg(64, 64, '0 0 64 64', mascot_small(c), 'Tarboush Circuit Studio'))
    # horizontal lockup: mascot at left, wordmark right. height 128 box.
    w1, wd1 = word('Tarboush', 4, 7, c['word'], 150, 22, 1.25)
    w2, wd2 = word('CIRCUIT STUDIO', 12, 6, c['sub'], 152, 92, 0.5)
    total = int(150 + max(wd1, wd2) + 10)
    save(f'horizontal-{tag}.svg', svg(total, 128, f'0 -10 {total} 128', mascot_full(c) + w1 + w2, 'Tarboush Circuit Studio'))
    # app icon tile: rounded square, centred simplified mascot
    tile_bg = '#0D1017' if tag == 'dark' else '#FFFFFF'
    inner = mascot_small(DARK if tag == 'dark' else LIGHT)
    border = '' if tag == 'dark' else '<rect x="3" y="3" width="506" height="506" rx="112" fill="none" stroke="#E2E8F0" stroke-width="6"/>'
    save(f'app-icon-{tag}.svg', svg(512, 512, '0 0 512 512',
        f'<rect width="512" height="512" rx="112" fill="{tile_bg}"/>{border}<g transform="translate(51 51) scale(6.4)">{inner}</g>', 'Tarboush Circuit Studio app icon'))
# favicon: orange tile reads on both light and dark browser tabs
save('favicon.svg', svg(64, 64, '0 0 64 64',
    f'<rect width="64" height="64" rx="14" fill="#0D1017"/><g transform="translate(6 6) scale(0.8125)">{mascot_small(DARK, smile=False)}</g>', 'Tarboush Circuit Studio'))
print('ok', sorted(os.listdir(OUT)))
