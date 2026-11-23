import { describe, expect, it } from 'vitest';
import { buildProjectFromFiles, fetchPublicRepo, findProjectFile, isTextFile, parseGithubUrl } from '../services/projectFolders';
import { normalizeTcsProject } from '../services/exportService';
import { Avr8HexRunner } from '../simulation/mcuEmulators';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import { decodeSreg, decodeXpsr } from '../simulation/monitor';
import type { FirmwareBinaryInfo, TcsBoard } from '../types/circuit';

describe('opening projects from folders / GitHub', () => {
  it('finds project.tcs (or legacy .vlx) at the folder root only', () => {
    expect(findProjectFile([{ path: 'a/project.tcs', content: '' }, { path: 'main.c', content: '' }])).toBeUndefined();
    expect(findProjectFile([{ path: 'project.tcs', content: '{}' }])?.path).toBe('project.tcs');
    expect(findProjectFile([{ path: 'old.vlx', content: '{}' }])?.path).toBe('old.vlx');
  });

  it('wraps a plain source folder into a project that keeps relative paths', () => {
    const p = buildProjectFromFiles(
      [{ path: 'blink.ino', content: 'void setup(){}' }, { path: 'src/util.h', content: '//' }, { path: 'x.tcs', content: '{}' }],
      'arduino-uno',
      'blink',
    );
    expect(p.boards[0].boardKind).toBe('arduino-uno');
    expect(p.boards[0].languageMode).toBe('arduino');
    expect(p.fileGroups[p.boards[0].activeFileGroupId].map((f) => f.name)).toEqual(['blink.ino', 'src/util.h']);
    expect(normalizeTcsProject(p).project.boards).toHaveLength(1); // survives the importer
  });

  it('recognises text sources and rejects binaries', () => {
    for (const n of ['a.ino', 'CMakeLists.txt', 'sdkconfig.defaults', 'main.py']) expect(isTextFile(n), n).toBe(true);
    for (const n of ['a.png', 'firmware.elf', 'x.zip']) expect(isTextFile(n), n).toBe(false);
  });

  it('parses GitHub URLs', () => {
    expect(parseGithubUrl('https://github.com/owner/repo.git')).toEqual({ owner: 'owner', repo: 'repo', ref: undefined });
    expect(parseGithubUrl('github.com/o/r/tree/dev')).toEqual({ owner: 'o', repo: 'r', ref: 'dev' });
    expect(parseGithubUrl('https://gitlab.com/o/r')).toBeNull();
  });

  it('downloads a public repo through the API and raw CDN', async () => {
    const seen: string[] = [];
    const f = (async (url: string) => {
      seen.push(url);
      const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
      if (url === 'https://api.github.com/repos/o/r') return json({ default_branch: 'main' });
      if (url.includes('/git/trees/main')) return json({ tree: [
        { path: 'project.tcs', type: 'blob', size: 10 }, { path: 'src/main.c', type: 'blob', size: 5 },
        { path: 'logo.png', type: 'blob', size: 5 }, { path: 'node_modules/x.js', type: 'blob', size: 5 }, { path: 'src', type: 'tree' },
      ] });
      if (url.startsWith('https://raw.githubusercontent.com/o/r/main/')) return new Response(`content of ${url.split('/main/')[1]}`);
      return new Response('', { status: 404 });
    }) as unknown as typeof fetch;
    const r = await fetchPublicRepo('https://github.com/o/r', f);
    expect(r.name).toBe('r');
    expect(r.files.map((x) => x.path).sort()).toEqual(['project.tcs', 'src/main.c']);
    expect(r.files.find((x) => x.path === 'src/main.c')!.content).toBe('content of src/main.c');
    expect(seen.some((u) => u.includes('logo.png') || u.includes('node_modules'))).toBe(false);

    const missing = (async () => new Response('', { status: 404 })) as unknown as typeof fetch;
    await expect(fetchPublicRepo('https://github.com/o/nope', missing)).rejects.toThrow(/not found|private/);
  });
});

describe('device monitor — real AVR machine state', () => {
  // sbi DDRB,5 ; sbi PORTB,5 ; rjmp .-2   (little-endian opcodes 0x9A25 0x9A2D 0xCFFF)
  const bytes = [0x25, 0x9a, 0x2d, 0x9a, 0xff, 0xcf];
  const firmware: FirmwareBinaryInfo = {
    format: 'ihex', fileName: 'blink.hex', bytes, baseAddress: 0, entryPoint: 0, totalBytes: bytes.length,
    blocks: [{ address: 0, data: bytes }], checksumValid: true,
  };
  const board: TcsBoard = { id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'hex', serialBaudRate: 9600, libraries: [], firmwareBinary: firmware };
  const cb = { onSerialOut: () => {}, onProtocolEvent: () => {}, readPinVoltage: () => 0 };

  it('exposes registers, I/O, flash, SRAM and EEPROM that change as the CPU runs', () => {
    const def = getBoardDefinition('arduino-uno');
    const r = new Avr8HexRunner(board, def, firmware, cb);
    r.step(2);
    const m = r.getMonitor!();
    expect(m.level).toBe('emulated');
    const io = m.groups.find((g) => g.id === 'io')!.entries;
    expect(io.find((e) => e.name === 'DDRB')!.value).toBe(0x20);
    expect(io.find((e) => e.name === 'PORTB')!.value).toBe(0x20);
    const core = m.groups.find((g) => g.id === 'core')!.entries;
    expect(core.find((e) => e.name === 'PC')!.value).toBeGreaterThanOrEqual(0);
    expect(m.regions.map((x) => x.id)).toEqual(['flash', 'regs', 'sram', 'eeprom']);
    expect(m.regions.find((x) => x.id === 'flash')!.used).toBe(6);
    expect(m.regions.find((x) => x.id === 'eeprom')!.size).toBe(1024);

    expect([...r.readMemory!('flash', 0, 8)]).toEqual([0x25, 0x9a, 0x2d, 0x9a, 0xff, 0xcf, 0xff, 0xff]);
    expect(r.readMemory!('regs', 0x24, 1)[0]).toBe(0x20); // DDRB in data space
    expect(r.readMemory!('eeprom', 0, 4).every((b) => b === 0xff)).toBe(true);
    expect(r.readMemory!('sram', 0, 4)).toHaveLength(4);
  });

  it('decodes status registers', () => {
    expect(decodeSreg(0b10000011)).toBe('I t h s v n Z C');
    expect(decodeXpsr(0x80000000)).toMatch(/^Nzcv/);
  });
});

describe('regression: effects must not return non-functions', () => {
  it('AI panel survives a scrollIntoView that returns a value (React "destroy is not a function")', async () => {
    const React = await import('react');
    const { createRoot } = await import('react-dom/client');
    const { act } = await import('react-dom/test-utils');
    const { AiAgentPanel } = await import('../components/AiAgentPanel');
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const orig = Element.prototype.scrollIntoView;
    (Element.prototype as any).scrollIntoView = () => Promise.resolve(); // what some browsers/polyfills do
    const host = document.createElement('div');
    const root = createRoot(host);
    try {
      await act(async () => {
        root.render(React.createElement(AiAgentPanel, {
          project: { format: 'tarboush-project', version: 1, exportedAt: '', name: 'x', boards: [], fileGroups: {}, components: [], wires: [], activeBoardId: '' },
          customComponents: [],
          telemetry: { nodeVoltages: {}, pinStates: {}, componentStates: {}, faults: [], totalCurrentMa: 0, totalPowerMw: 0 },
          messages: [{ role: 'user', text: 'hi' }], setMessages: () => {}, onApply: () => {},
        }));
      });
      await act(async () => { root.unmount(); });
    } finally {
      Element.prototype.scrollIntoView = orig;
    }
  });
});
