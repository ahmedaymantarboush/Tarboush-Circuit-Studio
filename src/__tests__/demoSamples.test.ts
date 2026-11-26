import { describe, expect, it } from 'vitest';
import { DEMO_PROJECTS } from '../services/demoProjects';
import { normalizeTcsProject } from '../services/exportService';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { SimulationEngine } from '../simulation/simulationEngine';
import { buildReport } from '../services/buildReport';

// Sample projects are what a new user sees first. They must read like real projects, and must actually work.
const FORBIDDEN_WORDS = /\b(test|tests|testing|trial|demo|demos|todo|sample|samples|placeholder|lorem|untitled)\b|تجربة|تجريب|ديمو|اختبار/i;
const NEW_IOT_IDS = [
  'esp32-s3-camera-viewer', 'i2s-microphone-level-meter', 'i2s-speaker-tone-player', 'voice-activated-led',
  'nfc-card-reader', 'motion-triggered-vibration-alert', 'oled-clock-with-rtc', 'led-strip-controller',
  'data-logger-to-sd-card', 'sh1106-analog-gauge', 'ntag215-access-badge',
];
const kinds = new Set(COMPONENT_CATALOG.map((c) => c.kind));
const boards = new Map(MCU_CATALOG.map((b) => [b.kind, b]));

describe('sample projects: naming', () => {
  it.each(DEMO_PROJECTS.map((d) => [d.id, d] as const))('%s has a real title, description and project name', (_id, d) => {
    for (const [field, text] of [['title', d.title], ['description', d.description], ['project name', d.project.name]] as const) {
      expect(FORBIDDEN_WORDS.test(text), `${field}: "${text}"`).toBe(false);
    }
    expect(d.description.length).toBeGreaterThan(40);
    expect(d.title.length).toBeGreaterThan(8);
  });
  it('ids are unique', () => {
    const ids = DEMO_PROJECTS.map((d) => d.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('the forbidden-word check really catches the words (self-test)', () => {
    for (const bad of ['My test project', 'Trial run', 'Demo blink', 'TODO later', 'تجربة LED', 'Sample sketch']) expect(FORBIDDEN_WORDS.test(bad), bad).toBe(true);
    for (const ok of ['ESP32-S3 Camera Viewer', 'I2S Microphone Level Meter', 'Contest timer']) expect(FORBIDDEN_WORDS.test(ok), ok).toBe(false);
  });
});

describe('sample projects: every one loads, validates and uses real catalog parts', () => {
  it.each(DEMO_PROJECTS.map((d) => [d.id, d] as const))('%s', (_id, d) => {
    const { project, diagnostics } = normalizeTcsProject(JSON.parse(JSON.stringify(d.project)));
    expect(diagnostics, 'import diagnostics').toEqual([]);
    for (const b of project.boards) expect(boards.has(b.boardKind), `board kind ${b.boardKind}`).toBe(true);
    for (const c of project.components) expect(kinds.has(c.kind), `component kind ${c.kind}`).toBe(true);
    const ids = [...project.boards.map((b) => b.id), ...project.components.map((c) => c.id)];
    expect(new Set(ids).size, 'node ids unique').toBe(ids.length);
    const pinsOf = (nodeId: string): Set<string> | undefined => {
      const b = project.boards.find((x) => x.id === nodeId);
      if (b) return new Set(boards.get(b.boardKind)!.pins.map((p) => p.id));
      const c = project.components.find((x) => x.id === nodeId);
      return c ? new Set(COMPONENT_CATALOG.find((x) => x.kind === c.kind)!.pins.map((p) => p.id)) : undefined;
    };
    for (const w of project.wires) {
      for (const e of [w.from, w.to]) {
        const pins = pinsOf(e.nodeId);
        expect(pins, `wire ${w.id}: node ${e.nodeId}`).toBeDefined();
        expect(pins!.has(e.pinId), `wire ${w.id}: pin ${e.nodeId}.${e.pinId}`).toBe(true);
      }
    }
    if (project.boards.length > 0) expect(project.boards.some((b) => b.id === project.activeBoardId), 'activeBoardId exists').toBe(true);
  });
});

describe('new ESP32 & IoT sample projects', () => {
  it('all of them are present, in the ESP32 & IoT category, with a difficulty and badge', () => {
    for (const id of NEW_IOT_IDS) {
      const d = DEMO_PROJECTS.find((x) => x.id === id);
      expect(d, id).toBeDefined();
      expect(d!.category).toBe('ESP32 & IoT');
      expect(d!.badge.length).toBeGreaterThan(0);
    }
  });
  it.each(NEW_IOT_IDS)('%s: firmware passes the build check and boots and runs in the simulator without errors', (id) => {
    const d = DEMO_PROJECTS.find((x) => x.id === id)!;
    const { project } = normalizeTcsProject(JSON.parse(JSON.stringify(d.project)));
    const report = buildReport({
      projectName: project.name,
      boards: project.boards.map((b) => {
        const def = boards.get(b.boardKind)!;
        return { id: b.id, name: def.name, family: def.family, languageMode: b.languageMode, flashKb: def.flashKb, ramKb: def.ramKb, files: project.fileGroups[b.activeFileGroupId] ?? [] };
      }),
      components: project.components.length, wires: project.wires.length, faults: [], now: new Date('2026-01-01T00:00:00Z'),
    });
    expect(report.lines.filter((l) => /error/i.test(l)), 'build check').toEqual([]);
    expect(report.ok).toBe(true);
    const engine = new SimulationEngine(project);
    for (let i = 0; i < 25; i++) engine.step(20);
    const serial = Object.values(engine.getSerialLogs()).join('\n');
    expect(serial.length, 'prints something on the serial monitor').toBeGreaterThan(0);
    expect(serial).not.toMatch(/\b(error|failed|not found|unsupported|undefined|exception)\b/i);
  });
});

describe('Data Logger to SD Card really writes to the wired card', () => {
  const entry = () => DEMO_PROJECTS.find((d) => d.id === 'data-logger-to-sd-card')!;
  const serial = (mutate?: (p: ReturnType<typeof entry>['project']) => void) => {
    const proj = JSON.parse(JSON.stringify(entry().project));
    mutate?.(proj);
    const e = new SimulationEngine(proj);
    for (let i = 0; i < 160; i++) e.step(20); // 3.2 s of simulated time
    return Object.values(e.getSerialLogs()).join('');
  };
  it('mounts the card and logs a line per second', () => {
    const out = serial();
    expect(out).toContain('SD card ready');
    expect(out).toMatch(/Logged line 3:/);
  });
  it('reports a missing card when the CS wire is removed', () => {
    const out = serial((p) => { p.wires = p.wires.filter((w) => !(w.to.pinId === 'CS' || w.from.pinId === 'CS')); });
    expect(out).toContain('SD card not found');
  });
});

describe('weather station sample reads its DHT22 (no hardcoded readings)', () => {
  const serialFor = (temperatureC: number, humidity: number) => {
    const { project } = normalizeTcsProject(JSON.parse(JSON.stringify(DEMO_PROJECTS.find((d) => d.id === 'esp32-weather-station')!.project)));
    project.components.find((c: { kind: string }) => c.kind === 'dht22')!.props = { temperatureC, humidity };
    const e = new SimulationEngine(project);
    for (let i = 0; i < 80; i++) e.step(50);
    return e.getSerialLogs()['esp-wx'] ?? '';
  };

  it('prints the temperature and humidity set on the DHT22', () => {
    const s = serialFor(31.5, 64);
    expect(s).toContain('Temp: 31.5');
    expect(s).toContain('RH: 64');
  });

  // A real DHT library read is NaN unless begin() ran and a powered sensor of the constructor's type sits on that pin.
  const serialWith = (edit: (p: ReturnType<typeof normalizeTcsProject>['project']) => void, sketchEdit?: (src: string) => string) => {
    const { project } = normalizeTcsProject(JSON.parse(JSON.stringify(DEMO_PROJECTS.find((d) => d.id === 'esp32-weather-station')!.project)));
    edit(project);
    if (sketchEdit) { const f = project.fileGroups['grp-wx']?.[0] ?? Object.values(project.fileGroups)[0][0]; f.content = sketchEdit(f.content); }
    const e = new SimulationEngine(project);
    for (let i = 0; i < 80; i++) e.step(50);
    return e.getSerialLogs()['esp-wx'] ?? '';
  };
  const isNan = (s: string) => /Temp: -?nan/i.test(s) && !s.includes('Temp: 24.5');

  it('right wiring and begin(): the values come through', () => {
    expect(serialWith(() => {})).toContain('Temp: 24.5');
  });
  it('DATA on the wrong GPIO reads NaN', () => {
    expect(isNan(serialWith((p) => { p.wires.find((w) => w.id === 'wx5')!.from.pinId = 'GPIO13'; }))).toBe(true);
  });
  it('no begin() reads NaN', () => {
    expect(isNan(serialWith(() => {}, (src) => src.replace('dht.begin();', '')))).toBe(true);
  });
  it('a DHT11 constructor with a DHT22 part on the pin reads NaN', () => {
    const out = serialWith(() => {}, (src) => src.replace('DHT dht(4, DHT22)', 'DHT dht(4, DHT11)'));
    expect(isNan(out), out.slice(0, 80)).toBe(true);
  });
  it('an unpowered sensor reads NaN', () => {
    expect(isNan(serialWith((p) => { p.wires = p.wires.filter((w) => w.id !== 'wx9'); }))).toBe(true);
  });

  it('no GND wire reads NaN even though VCC is powered', () => {
    expect(isNan(serialWith((p) => { p.wires = p.wires.filter((w) => w.id !== 'wx10'); }))).toBe(true);
  });
  it('VCC wired to the ground rail reads NaN (no supply)', () => {
    const out = serialWith((p) => { p.wires.find((w) => w.id === 'wx9')!.from.pinId = 'GND2'; });
    expect(isNan(out), out.slice(0, 80)).toBe(true);
  });
  it('supply swapped (VCC on ground, GND on 3V3) reads NaN: VCC minus GND is negative', () => {
    const out = serialWith((p) => {
      p.wires.find((w) => w.id === 'wx9')!.from.pinId = 'GND2';
      p.wires.find((w) => w.id === 'wx10')!.from.pinId = '3V3';
    });
    expect(isNan(out), out.slice(0, 80)).toBe(true);
  });
  it('GND tied to the 3V3 rail with VCC also on 3V3 reads NaN: no voltage across the part', () => {
    const out = serialWith((p) => { p.wires.find((w) => w.id === 'wx10')!.from.pinId = '3V3'; });
    expect(isNan(out), out.slice(0, 80)).toBe(true);
  });
  it('a properly wired sensor still reads (VCC - GND = 3.3 V meets the AM2302 minimum exactly)', () => {
    expect(serialWith(() => {})).toContain('Temp: 24.5');
  });

  it('follows the part when the readings change', () => {
    const s = serialFor(-5.5, 12);
    expect(s).toContain('Temp: -5.5');
    expect(s).toContain('RH: 12');
    expect(s).not.toContain('24.5');
  });
});

describe('NTAG215 Access Badge: UID compare really works (byte loop, not memcmp)', () => {
  const entry = () => DEMO_PROJECTS.find((d) => d.id === 'ntag215-access-badge')!;
  const run40 = (mutate?: (p: ReturnType<typeof entry>['project']) => void) => {
    const proj = JSON.parse(JSON.stringify(entry().project));
    mutate?.(proj);
    const e = new SimulationEngine(proj);
    for (let i = 0; i < 40; i++) e.step(20);
    return { serial: Object.values(e.getSerialLogs()).join('\n'), states: e.getTelemetry().componentStates };
  };

  it('the badge UID grants access: granted on serial, green LED lit, red dark', () => {
    const { serial, states } = run40();
    expect(serial).toContain('access granted');
    expect(serial).not.toContain('access denied');
    expect(states.led1?.lit).toBe(true);
    expect(states.led2?.lit ?? false).toBe(false);
  });

  it('a wrong UID is denied: denied on serial, red LED lit, green dark', () => {
    const { serial, states } = run40((p) => {
      const tag = p.components.find((c: { kind: string }) => c.kind === 'ntag215-card')!;
      tag.props = { ...tag.props, uid: '04:AA:BB:CC:DD:EE:FF:88' };
    });
    expect(serial).toContain('access denied');
    expect(serial).not.toContain('access granted');
    expect(states.led2?.lit).toBe(true);
    expect(states.led1?.lit ?? false).toBe(false);
  });

  it('a UID differing only in the last byte is denied (the loop really checks all 7 bytes)', () => {
    const { serial, states } = run40((p) => {
      const tag = p.components.find((c: { kind: string }) => c.kind === 'ntag215-card')!;
      tag.props = { ...tag.props, uid: '04:5B:2C:6A:91:4E:81' }; // only the last byte differs from the badge
    });
    expect(serial).toContain('access denied');
    expect(serial).not.toContain('access granted');
    expect(states.led2?.lit).toBe(true);
  });

  it('a shorter (4-byte) UID is denied', () => {
    const { serial } = run40((p) => {
      const tag = p.components.find((c: { kind: string }) => c.kind === 'ntag215-card')!;
      tag.props = { ...tag.props, uid: '04:5B:2C:6A' };
    });
    expect(serial).toContain('access denied');
    expect(serial).not.toContain('access granted');
  });

  it('an 8-byte UID whose first 7 bytes match the badge is denied (pins the length check)', () => {
    const { serial, states } = run40((p) => {
      const tag = p.components.find((c: { kind: string }) => c.kind === 'ntag215-card')!;
      tag.props = { ...tag.props, uid: '04:5B:2C:6A:91:4E:80:11' };
    });
    expect(serial).toContain('access denied');
    expect(serial).not.toContain('access granted');
    expect(states.led2?.lit).toBe(true);
  });
});
