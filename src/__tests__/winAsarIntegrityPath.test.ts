// The Windows asar-integrity payload has to name the asar with the separator Windows looks it up with, and in JSON a
// backslash is written escaped, so the corrected payload is one byte longer than the one electron-builder writes. This
// exercises the rewrite on a small PE built for the test: the payload moves into unused space in .rsrc and the resource
// data entry is repointed at it, and what comes out parses back to the key Windows uses.
import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { fixAsarIntegrityPath, findPayload } = require('../../desktop/asarIntegrityPath.cjs');

// A minimal PE: MZ, a PE header with one .rsrc section, a payload at rva 0x1010, and a data entry pointing at it.
function buildPe({ file = 'resources/app.asar', value = 'a'.repeat(64), space = 256 } = {}) {
  // built the way electron-builder writes it, so the escaped form in the "already Windows" case is real JSON
  const payload = Buffer.from(JSON.stringify([{ file, alg: 'SHA256', value }]), 'latin1');
  // filled with a non-zero byte so the only unused run in the section is the one this test makes
  const buf = Buffer.alloc(0x800, 0xff);
  buf.write('MZ', 0, 'latin1');
  buf.writeUInt32LE(0x40, 0x3c);
  buf.write('PE\0\0', 0x40, 'latin1');
  buf.writeUInt16LE(1, 0x40 + 6); // one section
  buf.writeUInt16LE(0xe0, 0x40 + 20); // optional header size
  const sectionAt = 0x40 + 24 + 0xe0;
  buf.write('.rsrc\0\0\0', sectionAt, 'latin1');
  buf.writeUInt32LE(0x400, sectionAt + 8); // virtual size
  buf.writeUInt32LE(0x1000, sectionAt + 12); // virtual address
  buf.writeUInt32LE(0x400, sectionAt + 16); // raw size
  buf.writeUInt32LE(0x400, sectionAt + 20); // raw offset
  payload.copy(buf, 0x410); // rva 0x1010
  // the data entry sits past the payload, not on top of it
  buf.writeUInt32LE(0x1010, 0x4a0); // OffsetToData
  buf.writeUInt32LE(payload.length, 0x4a4); // Size
  // a run of unused bytes the corrected payload can move into
  buf.fill(0, 0x500, 0x500 + space);
  buf.fill(0, 0x410 + payload.length, 0x4a0);
  return { buf, payload };
}

describe('Windows asar-integrity path', () => {
  it('moves the payload to the Windows spelling and repoints the data entry at it', () => {
    const { buf, payload } = buildPe();
    const { changed, buf: out } = fixAsarIntegrityPath(buf);
    expect(changed).toBe(true);
    // what a reader now finds parses, and names the key Electron looks up on Windows
    // read it the way Electron will: follow the entry to the payload it now names
    let entryAt = -1;
    for (let at = 0x400; at < 0x800 - 16; at += 4) {
      if (out.readUInt32LE(at + 4) === payload.length + 1) entryAt = at;
    }
    expect(entryAt).toBeGreaterThanOrEqual(0);
    const at = 0x400 + (out.readUInt32LE(entryAt) - 0x1000);
    const reread = { start: at, end: at + out.readUInt32LE(entryAt + 4), text: out.toString('latin1', at, at + out.readUInt32LE(entryAt + 4)) };
    expect(JSON.parse(reread.text)[0].file).toBe('resources\\app.asar');
    // the payload really moved and really grew by the escape
    expect(reread.start).not.toBe(0x410);
    expect(reread.end - reread.start).toBe(payload.length + 1);
    // the original payload is still where it was, so nothing that referenced it moved
    expect(out.toString('latin1', 0x410, 0x410 + payload.length)).toBe(payload.toString('latin1'));
  });

  it('leaves a payload that already names the Windows path alone', () => {
    const { buf } = buildPe({ file: 'resources\\app.asar' });
    const { changed } = fixAsarIntegrityPath(buf);
    expect(changed).toBe(false);
  });

  it('refuses a payload it does not recognise instead of shipping an app that cannot start', () => {
    const { buf } = buildPe({ file: 'elsewhere/app.asar' });
    expect(() => fixAsarIntegrityPath(buf)).toThrow(/neither the Linux nor the Windows spelling/);
  });

  it('fails when the section has no room for the longer payload', () => {
    const { buf } = buildPe({ space: 4 });
    expect(() => fixAsarIntegrityPath(buf)).toThrow(/no .*unused run/);
  });
});
