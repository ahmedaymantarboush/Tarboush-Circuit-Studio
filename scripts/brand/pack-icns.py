#!/usr/bin/env python3
"""Packs desktop/build/icon.png (1024x1024) into desktop/build/icon.icns without macOS iconutil. Needs ImageMagick `convert`."""
import os, struct, subprocess, tempfile
root = os.path.join(os.path.dirname(__file__), '..', '..')
src = os.path.join(root, 'desktop', 'build', 'icon.png')
# (icns type, pixel size)
TYPES = [('ic07', 128), ('ic08', 256), ('ic09', 512), ('ic10', 1024), ('ic11', 32), ('ic12', 64), ('ic13', 256), ('ic14', 512)]
chunks = b''
with tempfile.TemporaryDirectory() as d:
    for t, px in TYPES:
        out = os.path.join(d, f'{px}.png')
        subprocess.run(['convert', src, '-resize', f'{px}x{px}', out], check=True)
        data = open(out, 'rb').read()
        chunks += t.encode() + struct.pack('>I', len(data) + 8) + data
open(os.path.join(root, 'desktop', 'build', 'icon.icns'), 'wb').write(b'icns' + struct.pack('>I', len(chunks) + 8) + chunks)
print('icns written')
