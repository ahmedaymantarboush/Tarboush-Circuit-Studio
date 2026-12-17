// The Windows asar-integrity resource names the asar with the separator Windows builds its lookup key with.
//
// Electron (shell/common/asar/archive_win.cc) keys its integrity cache by the asar's path relative to the assets directory,
// computed with base::FilePath, so on Windows the key is "resources\app.asar". electron-builder writes that key with
// path.join, which uses the HOST separator, so a Windows package cross-built on Linux carries "resources/app.asar": the
// lookup misses and the app aborts before any window with "Failed to find file integrity info for resources\app.asar".
// Found by running the 16 December Windows build, which never started on any machine.
//
// The rewrite is not a byte swap. In JSON a backslash inside a string is written escaped, so the corrected payload is one
// byte longer than the forward-slash form, and a longer payload cannot be patched in place without moving whatever follows
// it. Instead the corrected payload is written into unused space inside the .rsrc section and the resource data entry is
// repointed at it. The entry is found by matching it against the payload it currently points at, so a layout this code does
// not understand fails the build rather than corrupting the binary.

'use strict';

const path = require('node:path');

const FILE_KEY = 'resources/app.asar';
const FILE_KEY_WINDOWS = 'resources\\app.asar';
// How the payload opens. The entry is located by its OffsetToData pointing at the "[" of this text.
const PAYLOAD_OPEN = Buffer.from('[{"file":"', 'utf8');

function readSections(buf) {
  if (buf.length < 0x40 || buf.toString('latin1', 0, 2) !== 'MZ') throw new Error('not a PE file: no MZ header');
  const peOffset = buf.readUInt32LE(0x3c);
  if (buf.toString('latin1', peOffset, peOffset + 4) !== 'PE\0\0') throw new Error('not a PE file: no PE signature');
  const count = buf.readUInt16LE(peOffset + 6);
  const optSize = buf.readUInt16LE(peOffset + 20);
  const opt = peOffset + 24;
  const sections = [];
  for (let i = 0; i < count; i += 1) {
    const at = opt + optSize + i * 40;
    sections.push({
      name: buf.toString('latin1', at, at + 8).replace(/\0+$/, ''),
      virtualSize: buf.readUInt32LE(at + 8),
      virtualAddress: buf.readUInt32LE(at + 12),
      rawSize: buf.readUInt32LE(at + 16),
      rawOffset: buf.readUInt32LE(at + 20),
    });
  }
  return sections;
}

function offsetToRva(sections, offset) {
  for (const s of sections) {
    if (offset >= s.rawOffset && offset < s.rawOffset + s.rawSize) return s.virtualAddress + (offset - s.rawOffset);
  }
  return null;
}

function rvaToOffset(sections, rva) {
  for (const s of sections) {
    if (rva >= s.virtualAddress && rva < s.virtualAddress + Math.max(s.virtualSize, s.rawSize)) {
      return s.rawOffset + (rva - s.virtualAddress);
    }
  }
  return null;
}

// The payload as it sits in the file: from "[" to the "]" that closes the list. Resource data is not padded inside the
// payload, so the closing bracket is the first one after the opening text.
function findPayload(buf) {
  const open = buf.indexOf(PAYLOAD_OPEN);
  if (open < 0) return null;
  const close = buf.indexOf(Buffer.from(']', 'utf8'), open);
  if (close < 0) return null;
  return { start: open, end: close + 1, text: buf.toString('latin1', open, close + 1) };
}

// The data entry that points at this payload: IMAGE_RESOURCE_DATA_ENTRY is 16 bytes, OffsetToData then Size then CodePage
// then Reserved. Matching both fields against the payload we found keeps this from editing some other entry.
function findDataEntry(buf, sections, rva, size) {
  const rsrc = sections.find((s) => s.name === '.rsrc');
  if (!rsrc) return null;
  const from = rsrc.rawOffset;
  const to = Math.min(rsrc.rawOffset + rsrc.rawSize, buf.length) - 16;
  for (let at = from; at <= to; at += 4) {
    if (buf.readUInt32LE(at) === rva && buf.readUInt32LE(at + 4) === size) return at;
  }
  return null;
}

function zeroRun(buf, rsrc, length) {
  const from = rsrc.rawOffset;
  const to = Math.min(rsrc.rawOffset + rsrc.rawSize, buf.length);
  let runStart = -1;
  for (let at = from; at < to; at += 1) {
    if (buf[at] === 0) {
      if (runStart < 0) runStart = at;
      if (at - runStart + 1 >= length) return runStart;
    } else {
      runStart = -1;
    }
  }
  return -1;
}

// Returns { changed, buf } and throws rather than returning an unpatched buffer that would ship an app that cannot start.
function fixAsarIntegrityPath(buf) {
  const sections = readSections(buf);
  const payload = findPayload(buf);
  if (!payload) {
    throw new Error('the asar integrity payload is not in this executable; a Windows build without it cannot start');
  }
  let parsed;
  try {
    parsed = JSON.parse(payload.text);
  } catch (e) {
    throw new Error(`the asar integrity payload is not valid JSON (${e.message}); the app would abort on it`);
  }
  const entry = Array.isArray(parsed) ? parsed.find((it) => it && typeof it.file === 'string') : null;
  if (!entry) throw new Error('the asar integrity payload names no file');
  if (entry.file === FILE_KEY_WINDOWS) return { changed: false, buf };
  if (entry.file !== FILE_KEY) {
    throw new Error(`the asar integrity payload names "${entry.file}", which is neither the Linux nor the Windows spelling of the asar`);
  }
  // the JSON spelling of the Windows key: the backslash written escaped, which is what makes the payload one byte longer
  const escaped = `"${FILE_KEY_WINDOWS.replace(/\\/g, '\\\\')}"`;
  const corrected = payload.text.replace(`"${FILE_KEY}"`, escaped);
  // A payload that does not parse back to the key Windows looks up is the defect this code exists to remove.
  const check = JSON.parse(corrected);
  if (!Array.isArray(check) || check[0].file !== FILE_KEY_WINDOWS) {
    throw new Error(`the corrected asar integrity payload does not name "${FILE_KEY_WINDOWS}"`);
  }
  const bytes = Buffer.from(corrected, 'latin1');
  if (bytes.length !== payload.text.length + 1) {
    throw new Error(`the corrected payload is ${bytes.length} bytes, expected ${payload.text.length + 1}; the escape is not what this code assumes`);
  }
  const oldRva = offsetToRva(sections, payload.start);
  const entryAt = findDataEntry(buf, sections, oldRva, payload.text.length);
  if (entryAt === null) {
    throw new Error(`no resource data entry points at the asar integrity payload (rva ${oldRva}, ${payload.text.length} bytes)`);
  }
  const rsrc = sections.find((s) => s.name === '.rsrc');
  const at = zeroRun(buf, rsrc, bytes.length);
  if (at < 0) {
    throw new Error(`the .rsrc section has no ${bytes.length}-byte unused run for the corrected payload`);
  }
  const out = Buffer.from(buf);
  bytes.copy(out, at);
  out.writeUInt32LE(offsetToRva(sections, at), entryAt);
  out.writeUInt32LE(bytes.length, entryAt + 4);
  // Read the result back the way Electron will: follow the entry we repointed and parse what it now names. The old payload
  // is still in the file untouched, so reading the first payload in the buffer would read the bytes we just moved away from.
  const newRva = out.readUInt32LE(entryAt);
  const newSize = out.readUInt32LE(entryAt + 4);
  const newOffset = rvaToOffset(sections, newRva);
  if (newOffset === null) throw new Error(`the repointed entry names rva ${newRva}, which is in no section`);
  const rewritten = out.toString('latin1', newOffset, newOffset + newSize);
  let reread;
  try {
    reread = JSON.parse(rewritten);
  } catch (e) {
    throw new Error(`the rewritten asar integrity payload does not parse (${e.message})`);
  }
  if (!Array.isArray(reread) || reread[0].file !== FILE_KEY_WINDOWS) {
    throw new Error('the rewritten payload does not name the Windows asar path');
  }
  return { changed: true, buf: out, payloadAt: at, entryAt };
}

module.exports = { fixAsarIntegrityPath, FILE_KEY, FILE_KEY_WINDOWS, findPayload, readSections, path };
