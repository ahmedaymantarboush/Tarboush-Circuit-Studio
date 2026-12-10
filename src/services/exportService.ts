import { validInternalLinks } from '../catalog/internalLinks';
import { BB_HALF_KIND, BB_LEGACY_ALIAS, BB_MINI_KIND, BB_MINI_LEGACY_ALIAS, canonicalBreadboardProject } from '../parts/breadboardStrips';
import type {
  BoardDefinition,
  CircuitTelemetry,
  ComponentDefinition,
  LanguageMode,
  BoardCameraConfig,
  TcsBoard,
  TcsComponent,
  TcsFile,
  TcsProject,
  TcsWire,
} from '../types/circuit';
import { findBoardDefinition, getBoardDefinition, unknownBoardKindMessage } from '../catalog/mcuCatalog';
import { boardCardWidth } from '../canvas/boardWidth';
import { getComponentDefinition } from '../catalog/componentCatalog';
import { cleanSimulation } from './simulationSettings';

export interface TcsImportResult {
  project: TcsProject;
  diagnostics: string[];
}

/**
 * Safely imports and heals .tcs JSON files (including serialBaudRate: 0 -> 115200).
 */
/** Largest picture kept on a board's camera setting (characters of the data URL, about 8 MB). */
export const MAX_CAMERA_IMAGE_CHARS = 8_000_000;

/**
 * The project format this build writes, and the newest one it will read.
 *
 * A project that says it is newer is refused rather than normalised. A newer
 * build may have written fields this one does not know: normalising would drop
 * them silently, and a circuit that opens looking almost right is worse than
 * one that does not open at all. Older versions are normalised; that is what the
 * diagnostics are for.
 */
export const PROJECT_FORMAT_VERSION = 1;

/** Why a project must not be opened, or null when it may be. Used by every way a project arrives. */
export function projectVersionRefusal(raw: unknown): string | null {
  const v = raw && typeof raw === 'object' ? (raw as { version?: unknown }).version : undefined;
  if (v === undefined || v === null) return null;
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : Number.NaN;
  if (!Number.isFinite(n)) return `it does not say which version it is (version: ${JSON.stringify(v)})`;
  if (n > PROJECT_FORMAT_VERSION) {
    return `it was saved by a newer version of Circuit Studio (project version ${n}; this build reads up to ${PROJECT_FORMAT_VERSION})`;
  }
  return null;
}

/** True for an object that came from JSON and is not an array or null. */
const isPlainObject = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * Components from an untrusted file: each one has to be an object with a kind.
 * A null, a number or a bare {kind: 42} reaches the canvas and throws there, so
 * it is dropped here with a note instead. This runs for a .tcs file and for a
 * share link, because both are the same untrusted JSON.
 */
function cleanComponents(raw: unknown, diagnostics: string[]): TcsComponent[] {
  if (!Array.isArray(raw)) return [];
  const out: TcsComponent[] = [];
  let dropped = 0;
  raw.forEach((c: any, idx: number) => {
    if (!isPlainObject(c) || typeof c.kind !== 'string' || c.kind === '') {
      dropped++;
      return;
    }
    out.push({
      ...c,
      id: typeof c.id === 'string' && c.id !== '' ? c.id : `comp-${idx + 1}`,
      props: isPlainObject(c.props) ? c.props : {},
    } as TcsComponent);
  });
  if (dropped > 0) diagnostics.push(`Dropped ${dropped} component(s) that could not be read (each one has to be an object with a kind).`);
  return out;
}

/**
 * Wires from an untrusted file: a wire is an object whose two ends are objects.
 * A wire with a null end is a crash in the canvas, not a wire, so it is dropped
 * with a note rather than passed on.
 */
function cleanWires(raw: unknown, diagnostics: string[]): TcsWire[] {
  if (!Array.isArray(raw)) return [];
  const out: TcsWire[] = [];
  let dropped = 0;
  raw.forEach((w: any, idx: number) => {
    if (!isPlainObject(w) || !isPlainObject(w.from) || !isPlainObject(w.to)) {
      dropped++;
      return;
    }
    const cleaned = cleanWireWaypoints(w, diagnostics);
    out.push({ ...cleaned, id: typeof cleaned.id === 'string' && cleaned.id !== '' ? cleaned.id : `wire-${idx + 1}` } as TcsWire);
  });
  if (dropped > 0) diagnostics.push(`Dropped ${dropped} wire(s) that could not be read (a wire needs two ends, each an object with a pin).`);
  return out;
}

/**
 * Source groups from an untrusted file: group id -> list of files. A group that
 * is not a list used to be passed straight to the editor, which then threw while
 * rendering; it is dropped here with a note instead.
 */
function cleanFileGroups(raw: unknown, diagnostics: string[]): Record<string, TcsFile[]> {
  if (!isPlainObject(raw)) return {};
  const out: Record<string, TcsFile[]> = {};
  let dropped = 0;
  for (const [id, files] of Object.entries(raw)) {
    if (!Array.isArray(files)) {
      dropped++;
      continue;
    }
    const kept: TcsFile[] = [];
    for (const f of files) {
      if (!isPlainObject(f)) {
        dropped++;
        continue;
      }
      kept.push({
        ...f,
        name: typeof f.name === 'string' && f.name !== '' ? f.name : 'file',
        content: typeof f.content === 'string' ? f.content : '',
      } as TcsFile);
    }
    out[id] = kept;
  }
  if (dropped > 0) diagnostics.push(`Dropped ${dropped} source entr${dropped === 1 ? 'y' : 'ies'} that could not be read (a source group is a list of files).`);
  return out;
}

/** One rule for both the upload box and loading a file. SVG pictures are allowed: an <img> never runs their scripts. */
export function checkCameraImage(url: unknown): 'ok' | 'too-big' | 'not-image' {
  if (typeof url !== 'string' || !url.startsWith('data:image/')) return 'not-image';
  return url.length <= MAX_CAMERA_IMAGE_CHARS ? 'ok' : 'too-big';
}

/** Copies only source and a data:image picture from a loaded camera setting; anything else is dropped. */
function sanitizeBoardCamera(c: unknown): BoardCameraConfig | undefined {
  if (!c || typeof c !== 'object' || Array.isArray(c)) return undefined;
  const { source, imageDataUrl } = c as { source?: unknown; imageDataUrl?: unknown };
  if (source === 'pattern' || source === 'webcam') return { source };
  if (source !== 'image') return undefined;
  if (checkCameraImage(imageDataUrl) === 'ok') return { source, imageDataUrl: imageDataUrl as string };
  return { source: 'pattern' };
}

/** Imported custom boards are untrusted: keep only usable internalLinks (see validInternalLinks) and say what was dropped, in English and Arabic. */
function cleanBoardLinks(cb: any, diagnostics: string[]): any {
  if (!cb || typeof cb !== 'object' || cb.internalLinks === undefined) return cb;
  const { links, rejected } = validInternalLinks(cb);
  if (rejected > 0) {
    const name = typeof cb.name === 'string' ? cb.name : typeof cb.kind === 'string' ? cb.kind : 'custom board';
    diagnostics.push(`Custom board "${name}": ${rejected} internal link(s) were not valid (each must be two different pins that exist on the board) and were dropped. / اللوحة المخصصة "${name}": تم تجاهل ${rejected} من الوصلات الداخلية لأنها غير صالحة (يجب أن تكون كل وصلة طرفين مختلفين موجودين في اللوحة).`);
  }
  return { ...cb, internalLinks: links.length ? links : undefined };
}

/** Imported custom boards are untrusted like everything else: a non-object entry is dropped with a note, never
 * carried to the canvas. */
function cleanCustomBoards(raw: unknown, diagnostics: string[]): any[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: any[] = [];
  let dropped = 0;
  for (const cb of raw) {
    if (!isPlainObject(cb)) { dropped++; continue; }
    out.push(cleanBoardLinks(cb, diagnostics));
  }
  if (dropped > 0) diagnostics.push(`Dropped ${dropped} custom board entr${dropped === 1 ? 'y' : 'ies'} that could not be read (a custom board is an object).`);
  return out.length ? out : undefined;
}

export function normalizeTcsProject(raw: any): TcsImportResult {
  const diagnostics: string[] = [];
  // A board entry is a board: anything else is dropped here rather than read for its fields. `boards: [null]`
  // used to reach b.serialBaudRate and throw, which made a link an unhandled rejection instead of a notice.
  const rawBoards: unknown[] = Array.isArray(raw?.boards) ? raw.boards : [];
  const badBoards = rawBoards.filter((b) => !isPlainObject(b)).length;
  if (badBoards > 0) diagnostics.push(`Dropped ${badBoards} board entr${badBoards === 1 ? 'y' : 'ies'} that could not be read (a board is an object).`);
  const boards: TcsBoard[] = rawBoards.filter(isPlainObject).map((b: any, idx: number) => {
        let baud = Number(b.serialBaudRate ?? 115200);
        if (!baud || baud <= 0) {
          baud = 115200;
          diagnostics.push(`Fixed board "${b.id ?? idx}" serialBaudRate: 0 -> 115200 bps.`);
        }
        const boardKind = String(b.boardKind ?? 'esp32-s3');
        const lang: LanguageMode = b.languageMode ?? (boardKind.includes('esp') ? 'espidf' : 'arduino');
        return {
          id: String(b.id ?? `board-${idx + 1}`),
          boardKind,
          x: Number(b.x ?? 100 + idx * 280),
          y: Number(b.y ?? 90),
          activeFileGroupId: String(b.activeFileGroupId ?? `group-${b.id ?? idx}`),
          languageMode: lang,
          serialBaudRate: baud,
          libraries: Array.isArray(b.libraries) ? b.libraries.map(String) : [],
          label: b.label ? String(b.label) : undefined,
          revision: b.revision ? String(b.revision) : undefined,
          sdkConfig: b.sdkConfig,
          firmwareBinary: b.firmwareBinary,
          camera: sanitizeBoardCamera(b.camera),
        };
  });

  const declaredVersion = Number(raw?.version ?? PROJECT_FORMAT_VERSION);
  const version = Number.isInteger(declaredVersion) && declaredVersion >= 1 ? declaredVersion : PROJECT_FORMAT_VERSION;
  if (raw?.version !== undefined && version !== declaredVersion) {
    diagnostics.push(`The project's version (${JSON.stringify(raw.version)}) is not a version number; it is read as ${PROJECT_FORMAT_VERSION}.`);
  }

  const project: TcsProject = {
    format: 'tarboush-project',
    version,
    exportedAt: String(raw?.exportedAt ?? new Date().toISOString()),
    name: String(raw?.name ?? 'Untitled Circuit'),
    boards,
    fileGroups: cleanFileGroups(raw?.fileGroups, diagnostics),
    sourceDirs: cleanSourceDirs(raw?.sourceDirs),
    components: cleanComponents(raw?.components, diagnostics),
    wires: cleanWires(raw?.wires, diagnostics),
    activeBoardId: String(raw?.activeBoardId ?? boards[0]?.id ?? ''),
    simulation: cleanSimulation(raw?.simulation),
    customComponents: Array.isArray(raw?.customComponents) ? raw.customComponents : undefined,
    customBoards: cleanCustomBoards(raw?.customBoards, diagnostics),
    notes: raw?.notes,
    hostDevices: raw?.hostDevices && typeof raw.hostDevices === 'object' && !Array.isArray(raw.hostDevices) ? raw.hostDevices : undefined,
  };

  // A board kind nothing defines used to resolve to MCU_CATALOG[0] in silence, so a project saved with a typo ran as an
  // Arduino Uno R3 and its answers looked real. The board is kept - its wires and its layout survive a rename - but it is
  // marked unresolved and the run refuses it by name, once, here.
  for (const b of project.boards) {
    if (findBoardDefinition(b.boardKind, project.customBoards ?? [])) continue;
    b.unresolvedBoardKind = b.boardKind;
    diagnostics.push(`Project "${project.name}", board "${b.label ?? b.id}": ${unknownBoardKindMessage(b.boardKind)}`);
  }

  // The 74HC00 first output used to be called "1Y(NAND)" (the other gate parts call theirs "1Y"). Keep such wires, on the new id.
  const nandIds = new Set(project.components.filter((c: any) => c?.kind === 'ic-74hc00').map((c: any) => c.id));
  for (const w of project.wires as any[]) {
    for (const end of [w?.from, w?.to]) {
      if (end && nandIds.has(end.nodeId) && end.pinId === '1Y(NAND)') {
        end.pinId = '1Y';
        diagnostics.push(`Wire "${w.id}" was on pin 1Y(NAND) of "${end.nodeId}"; it is now on pin 1Y.`);
      }
    }
  }

  // The half breadboard used to expose 6 of its 60 strips (ROW_1, 5, 10, 15, 20, 25). Every strip is a pin now; keep such wires, on the strip they meant.
  const bbIds = new Set(project.components.filter((c: any) => c?.kind === BB_HALF_KIND).map((c: any) => c.id));
  for (const w of project.wires as any[]) {
    for (const end of [w?.from, w?.to]) {
      if (end && bbIds.has(end.nodeId) && Object.prototype.hasOwnProperty.call(BB_LEGACY_ALIAS, end.pinId)) {
        const was = end.pinId;
        end.pinId = BB_LEGACY_ALIAS[was];
        diagnostics.push(`Wire "${w.id}" was on pin ${was} of the half breadboard "${end.nodeId}"; it is now on strip ${end.pinId} (position ${Number(was.slice(4))}, rows a to e), the strip it meant.`);
      }
    }
  }

  // The mini breadboard used to expose 4 of its 17 columns (COL_1, 5, 10, 15), one pin per whole column. Every strip is a pin now. A wire on COL_n goes to
  // the upper strip of column n, so every old net stays what it was; the lower strip of the column is separate now, as on the real board.
  const miniIds = new Set(project.components.filter((c: any) => c?.kind === BB_MINI_KIND).map((c: any) => c.id));
  for (const w of project.wires as any[]) {
    for (const end of [w?.from, w?.to]) {
      if (end && miniIds.has(end.nodeId) && Object.prototype.hasOwnProperty.call(BB_MINI_LEGACY_ALIAS, end.pinId)) {
        const was = end.pinId;
        end.pinId = BB_MINI_LEGACY_ALIAS[was];
        const col = Number(was.slice(4));
        diagnostics.push(`Wire "${w.id}" was on pin ${was} of the mini breadboard "${end.nodeId}"; it is now on strip ${end.pinId} (column ${col}, upper strip, rows a to e). The column used to be one pin. The real board splits it at the centre notch, so the lower strip C${String(col).padStart(2, '0')}_FJ is a separate net now, and nothing is connected to it unless you wire it.`);
      }
    }
  }

  // led-bar-graph used to have one shared GND pin; the real HDSP-4830 has ten separate cathodes K1..K10. Keep such wires, but say so.
  const barIds = new Set(project.components.filter((c: any) => c?.kind === 'led-bar-graph').map((c: any) => c.id));
  for (const w of project.wires as any[]) {
    for (const end of [w?.from, w?.to]) {
      if (end && barIds.has(end.nodeId) && end.pinId === 'GND') {
        diagnostics.push(`Wire "${w.id}" goes to the GND pin of the LED bar graph "${end.nodeId}", which no longer exists: the HDSP-4830 has ten separate cathodes K1 to K10. Move that wire to the cathode of each segment you light.`);
      }
    }
  }

  // A board's pin set can change between versions (the micro:bit was corrected to its real edge connector). Wires saved on a pin id the
  // board no longer has are kept, but each one is listed, in English and Arabic, so the user can reconnect it.
  const boardById = new Map<string, any>((project.boards as any[]).map((b) => [b.id, b]));
  const pinSets = new Map<string, Set<string> | null>();
  const pinsOfBoard = (b: any) => {
    if (!pinSets.has(b.id)) {
      const def = getBoardDefinition(b.boardKind, (project.customBoards as any[]) ?? [], b.revision);
      // An unresolved board has no pin table of its own (the loader refused its kind above), and judging its wires against
      // the fallback board's pins would list every one of them as wrong. So: no pin set, no wire diagnostics for that board.
      pinSets.set(b.id, b.unresolvedBoardKind || !(def.kind === b.boardKind || b.boardKind === 'esp32') ? null : new Set(def.pins.map((p) => p.id)));
    }
    return pinSets.get(b.id);
  };
  for (const wire of project.wires as any[]) {
    for (const end of [wire?.from, wire?.to]) {
      const b = end ? boardById.get(end.nodeId) : undefined;
      const pins = b ? pinsOfBoard(b) : undefined;
      if (!b || !pins || pins.has(end.pinId)) continue;
      const list = [...pins].join(', ');
      const name = getBoardDefinition(b.boardKind, (project.customBoards as any[]) ?? [], b.revision).shortName;
      diagnostics.push(`Wire "${wire.id}" was on pin ${end.pinId} of board "${b.id}" (${name}), which this board does not have. The wire was kept but is not connected to any pin: reconnect it to one of ${list}. / السلك "${wire.id}" كان على الطرف ${end.pinId} في اللوحة "${b.id}" (${name}) وهذا الطرف غير موجود في هذه اللوحة. تم الإبقاء على السلك لكنه غير موصول بأي طرف: أعد توصيله بأحد الأطراف التالية: ${list}.`);
    }
  }

  // The half breadboard used to join its top and bottom rails inside the part; a real board does not (the BB400 sheet has four rails).
  // Say so for saved projects whose behaviour changes: wires on both rails of a pair that no other wiring joins. Nothing is edited.
  const bbs = project.components.filter((c: any) => c?.kind === 'breadboard-half');
  if (bbs.length) {
    const parent = new Map<string, string>();
    const find = (a: string): string => { let r = a; while ((parent.get(r) ?? r) !== r) r = parent.get(r)!; parent.set(a, r); return r; };
    const key = (e: any) => `${e?.nodeId}:${e?.pinId}`;
    for (const w of project.wires as any[]) if (w?.from && w?.to) parent.set(find(key(w.from)), find(key(w.to)));
    const used = new Set<string>();
    for (const w of project.wires as any[]) for (const e of [w?.from, w?.to]) if (e) used.add(key(e));
    for (const c of bbs as any[]) {
      const hit: string[] = [];
      for (const [a, b] of [['TOP_PLUS', 'BOT_PLUS'], ['TOP_MINUS', 'BOT_MINUS']]) {
        const ka = `${c.id}:${a}`;
        const kb = `${c.id}:${b}`;
        if (used.has(ka) && used.has(kb) && find(ka) !== find(kb)) hit.push(`${a} and ${b}`);
      }
      if (hit.length) diagnostics.push(`Half breadboard "${c.id}": ${hit.join(' and ')} are now independent rails, as on a real board (the BB400 sheet has four rails). Older versions joined them inside the part, so this circuit may behave differently. Add a jumper wire between them if you want them joined. Nothing was changed in the project.`);
    }
  }

  // The solver never simulates a capacitor below 1 nF (capFarads). Older versions let the property go down to 100 pF, so such a part
  // was silently simulated as 1 nF. Say so; nothing is edited.
  for (const c of project.components as any[]) {
    if (typeof c?.kind !== 'string' || !c.kind.startsWith('capacitor-')) continue;
    const uf = c.props?.capacitanceUf;
    if (typeof uf === 'number' && Number.isFinite(uf) && uf >= 0 && uf < 0.001) {
      diagnostics.push(`Capacitor "${c.id}" is set to ${mdNum(uf * 1e6)} pF; the simulator does not go below 1 nF, so it is simulated as 1 nF. Set 0.001 uF or more to make the number match.`);
    }
  }

  return { project, diagnostics };
}

/** Folder projects: group id -> relative folder. Anything that is not a plain relative path inside the project is dropped. */
function cleanSourceDirs(v: any): Record<string, string> | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, d] of Object.entries(v)) {
    if (typeof d !== 'string' || d === '' || d.includes('\0') || d.startsWith('/') || d.startsWith('\\') || /^[A-Za-z]:/.test(d)) continue;
    const segs = d.replace(/\\/g, '/').split('/').filter((s) => s && s !== '.');
    if (segs.length === 0 || segs.some((s) => s === '..' || s.toLowerCase() === '.git' || s.toLowerCase() === 'node_modules')) continue;
    out[k] = segs.join('/');
  }
  return Object.keys(out).length ? out : undefined;
}

export const MAX_WIRE_WAYPOINTS = 64;

/** Checks a loaded wire's bend points: numbers only, at most 64, bad entries dropped with a note. */
function cleanWireWaypoints(w: any, diagnostics: string[]): any {
  if (!w || typeof w !== 'object' || !('waypoints' in w)) return w;
  const { waypoints, ...rest } = w;
  const id = String(w.id ?? '?');
  if (!Array.isArray(waypoints)) {
    if (waypoints != null) diagnostics.push(`Removed waypoints on wire "${id}": not a list.`);
    return rest;
  }
  const good: { x: number; y: number }[] = [];
  let bad = 0;
  for (const p of waypoints) {
    const rawX = p && typeof p === 'object' ? (p as any).x : undefined;
    const rawY = p && typeof p === 'object' ? (p as any).y : undefined;
    const okRaw = (v: unknown) => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== ''));
    const x = okRaw(rawX) ? Number(rawX) : NaN;
    const y = okRaw(rawY) ? Number(rawY) : NaN;
    if (Number.isFinite(x) && Number.isFinite(y)) good.push({ x, y });
    else bad++;
  }
  if (bad > 0) diagnostics.push(`Dropped ${bad} invalid waypoint(s) on wire "${id}".`);
  if (good.length > MAX_WIRE_WAYPOINTS) {
    diagnostics.push(`Wire "${id}" had ${good.length} waypoints; kept the first ${MAX_WIRE_WAYPOINTS}.`);
    good.length = MAX_WIRE_WAYPOINTS;
  }
  return good.length > 0 ? { ...rest, waypoints: good } : rest;
}

// User text (labels, ids, pin ids, names, props) must never become netlist syntax. Free text is flattened to one line (control characters and
// line separators become spaces) and only ever written after a comment prefix or inside an escaped string; identifiers are generated from
// indexes or reduced to [A-Za-z0-9_]; numbers must be finite and inside a bound or the default is written.
const oneLine = (v: unknown, max = 160): string =>
  String(v ?? '')
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ')
    .trim()
    .slice(0, max);
const plainId = (v: unknown): string => String(v ?? '').replace(/[^A-Za-z0-9_]/g, '_').slice(0, 48) || 'X';
const spiceNum = (v: unknown, fallback: number, min = 1e-12, max = 1e15): string => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?\s*$/.test(v) ? Number(v) : Number.NaN;
  const ok = Number.isFinite(n) && n >= min && n <= max ? n : fallback;
  return String(Number(ok.toPrecision(9)));
};
/** True when a user value was given but spiceNum would not write it (not a plain number, or outside [min, max]). */
const spiceNumReplaced = (v: unknown, min = 1e-12, max = 1e15): boolean => {
  if (v === undefined || v === null || v === '') return false;
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?\s*$/.test(v) ? Number(v) : Number.NaN;
  return !(Number.isFinite(n) && n >= min && n <= max);
};
const kicadStr = (v: unknown): string => oneLine(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
const csvCell = (v: unknown): string => {
  const t = oneLine(v, 240);
  return `"${(/^[=+\-@]/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"`;
};

export function exportBomCsv(
  project: TcsProject,
  customBoards: BoardDefinition[] = [],
  customComponents: ComponentDefinition[] = []
): string {
  const rows: string[] = [
    'Designator,Part Name,Part Number,Category,Quantity,Value / Specs,Datasheet URL',
  ];

  project.boards.forEach((b, i) => {
    const def = getBoardDefinition(b.boardKind, customBoards, b.revision);
    rows.push(
      `U${i + 1},${csvCell(def.name)},${csvCell(def.shortName)},${csvCell(`MCU / DevKit (${def.familyLabel})`)},1,${csvCell(`${def.cpu} @ ${def.clockMhz}MHz`)},${csvCell(def.datasheetUrl)}`
    );
  });

  const grouped = new Map<string, { def: ComponentDefinition; count: number; refs: string[]; spec: string }>();
  project.components.forEach((c, i) => {
    const def = getComponentDefinition(c.kind, customComponents);
    const val = c.props?.resistance
      ? `${c.props.resistance} Ω`
      : c.props?.capacitanceUf
      ? `${c.props.capacitanceUf} µF`
      : Object.values(def.specs).slice(0, 2).join(' | ');
    const key = `${c.kind}::${val}`;
    const existing = grouped.get(key);
    const ref = c.label || `${def.partNumber.slice(0, 2)}${i + 1}`;
    if (existing) {
      existing.count++;
      existing.refs.push(ref);
    } else {
      grouped.set(key, { def, count: 1, refs: [ref], spec: val });
    }
  });

  for (const item of grouped.values()) {
    rows.push(
      `${csvCell(item.refs.join(' '))},${csvCell(item.def.name)},${csvCell(item.def.partNumber)},${csvCell(item.def.category)},${item.count},${csvCell(item.spec)},${csvCell(item.def.datasheetUrl)}`
    );
  }
  return rows.join('\n') + '\n';
}

export function exportSpiceNetlist(
  project: TcsProject,
  customBoards: BoardDefinition[] = [],
  customComponents: ComponentDefinition[] = []
): string {
  project = canonicalBreadboardProject(project); // old breadboard pin ids are the strips they meant
  const lines = [
    `* Tarboush Circuit Studio - SPICE Netlist`,
    `* Project: ${oneLine(project.name)}`,
    `* Exported: ${new Date().toISOString()}`,
    '',
  ];

  const netAlias = new Map<string, string>();
  let netCounter = 1;
  let ncCounter = 1;
  for (const w of project.wires) {
    const k1 = `${w.from.nodeId}:${w.from.pinId}`;
    const k2 = `${w.to.nodeId}:${w.to.pinId}`;
    const isGnd = String(w.from.pinId).includes('GND') || String(w.to.pinId).includes('GND');
    const name = isGnd ? '0' : netAlias.get(k1) ?? netAlias.get(k2) ?? `N${String(netCounter++).padStart(3, '0')}`;
    netAlias.set(k1, name);
    netAlias.set(k2, name);
  }
  // Net names are always generated (N001..., NC001...), never taken from node or pin ids.
  const getNet = (nodeId: string, pinId: string) => {
    if (String(pinId).includes('GND')) return '0';
    const key = `${nodeId}:${pinId}`;
    let n = netAlias.get(key);
    if (!n) {
      n = `NC${String(ncCounter++).padStart(3, '0')}`;
      netAlias.set(key, n);
    }
    return n;
  };
  const missingModels = new Set<string>();

  project.boards.forEach((b, i) => {
    const def = getBoardDefinition(b.boardKind, customBoards, b.revision);
    const volts = spiceNum(def.operatingVoltage, 3.3, 0, 1e4);
    if (spiceNumReplaced(def.operatingVoltage, 0, 1e4)) lines.push(`* Value replaced: the operating voltage of board B${i + 1} is not a usable number, so ${volts} V is written.`);
    lines.push(`* MCU B${i + 1} = ${oneLine(b.id)} (${oneLine(def.name)}, ${volts}V)`);
    lines.push(`V_B${i + 1}_VCC ${getNet(b.id, def.pins.find((p) => p.type === 'vcc')?.id ?? '3V3')} 0 DC ${volts}`);
  });

  project.components.forEach((c, i) => {
    const def = getComponentDefinition(c.kind, customComponents);
    const ref = String(i + 1); // generated designator, independent of the label
    const model = `D_${plainId(def.partNumber)}`;
    lines.push(`* ${ref} = ${oneLine(c.label || c.id)} (${oneLine(c.kind)})`);
    if (def.behavior === 'resistor') {
      if (spiceNumReplaced(c.props?.resistance)) lines.push(`* Value replaced: the resistance of ${ref} is not a usable number, so ${spiceNum(c.props?.resistance, 220)} ohm is written.`);
      lines.push(`R_${ref} ${getNet(c.id, 'A')} ${getNet(c.id, 'B')} ${spiceNum(c.props?.resistance, 220)}`);
    } else if (def.behavior === 'capacitor') {
      if (spiceNumReplaced(c.props?.capacitanceUf, 1e-9, 1e9)) lines.push(`* Value replaced: the capacitance of ${ref} is not a usable number, so ${spiceNum(c.props?.capacitanceUf, 10, 1e-9, 1e9)} uF is written.`);
      lines.push(`C_${ref} ${getNet(c.id, 'A')} ${getNet(c.id, 'B')} ${spiceNum(c.props?.capacitanceUf, 10, 1e-9, 1e9)}u`);
    } else if (c.kind === 'led-bar-graph') {
      missingModels.add(model);
      for (let n = 1; n <= 10; n++) lines.push(`D_${ref}_${n} ${getNet(c.id, `A${n}`)} ${getNet(c.id, `K${n}`)} ${model}`);
    } else if (def.behavior === 'led' || def.behavior === 'diode') {
      missingModels.add(model);
      lines.push(`D_${ref} ${getNet(c.id, 'A')} ${getNet(c.id, 'K')} ${model}`);
    } else if (def.behavior === 'bridge-rectifier') {
      // Four junctions of the full-wave bridge, same model as a rectifier diode.
      missingModels.add(model);
      lines.push(`D_${ref}_1 ${getNet(c.id, 'AC1')} ${getNet(c.id, 'PLUS')} ${model}`);
      lines.push(`D_${ref}_2 ${getNet(c.id, 'AC2')} ${getNet(c.id, 'PLUS')} ${model}`);
      lines.push(`D_${ref}_3 ${getNet(c.id, 'MINUS')} ${getNet(c.id, 'AC1')} ${model}`);
      lines.push(`D_${ref}_4 ${getNet(c.id, 'MINUS')} ${getNet(c.id, 'AC2')} ${model}`);
    } else {
      const pNets = def.pins.map((p) => getNet(c.id, p.id)).join(' ');
      const sub = plainId(def.partNumber);
      missingModels.add(sub);
      lines.push(`X_${ref} ${pNets} ${sub}`);
    }
  });

  if (missingModels.size > 0) {
    lines.push('', `* No .model or .subckt line is written for: ${[...missingModels].join(', ')}. Add the vendor model lines before simulating.`);
  }
  lines.push('.tran 1m 100m', '.end');
  return lines.join('\n') + '\n';
}

export function exportKicadNetlist(
  project: TcsProject,
  customBoards: BoardDefinition[] = [],
  customComponents: ComponentDefinition[] = []
): string {
  project = canonicalBreadboardProject(project); // old breadboard pin ids are the strips they meant
  const comps = [
    ...project.boards.map((b) => {
      const def = getBoardDefinition(b.boardKind, customBoards, b.revision);
      return `    (comp (ref "${kicadStr(b.id)}") (value "${kicadStr(def.shortName)}") (footprint "TarboushStudio:${kicadStr(b.boardKind)}"))`;
    }),
    ...project.components.map((c) => {
      const def = getComponentDefinition(c.kind, customComponents);
      return `    (comp (ref "${kicadStr(c.label || c.id)}") (value "${kicadStr(def.partNumber)}") (footprint "TarboushStudio:${kicadStr(def.packageStyle)}"))`;
    }),
  ].join('\n');

  const nets = project.wires
    .map(
      (w, idx) =>
        `    (net (code "${idx + 1}") (name "NET_${kicadStr(w.id)}") (node (ref "${kicadStr(w.from.nodeId)}") (pin "${kicadStr(w.from.pinId)}")) (node (ref "${kicadStr(w.to.nodeId)}") (pin "${kicadStr(w.to.pinId)}")))`
    )
    .join('\n');

  return `(export (version "E")\n  (design (source "${kicadStr(project.name)}.tcs") (tool "Tarboush Circuit Studio"))\n  (components\n${comps}\n  )\n  (nets\n${nets}\n  )\n)\n`;
}

export function exportMarkdownReport(
  project: TcsProject,
  telemetry: CircuitTelemetry,
  customBoards: BoardDefinition[] = [],
  customComponents: ComponentDefinition[] = []
): string {
  const lines = [
    `# Engineering Report: ${mdText(project.name)}`,
    `Generated by **Tarboush Circuit Studio** on ${new Date().toISOString()}`,
    '',
    `## Power & Electrical Summary`,
    `- **Estimated Total Current**: ${telemetry.totalCurrentMa} mA`,
    `- **Estimated Power**: ${telemetry.totalPowerMw} mW`,
    `- **Electrical Faults / Warnings**: ${telemetry.faults.length}`,
    '',
    `## Microcontrollers (${project.boards.length})`,
    ...project.boards.map((b) => {
      const d = getBoardDefinition(b.boardKind, customBoards, b.revision);
      return `- **${mdText(b.id)}** (${mdText(d.name)}) — Mode: ${mdText(b.languageMode)}, Clock: ${mdNum(d.clockMhz)} MHz, Voltage: ${mdNum(d.operatingVoltage)}V`;
    }),
    '',
    `## Components (${project.components.length})`,
    ...project.components.map((c) => {
      const d = getComponentDefinition(c.kind, customComponents);
      return `- **${mdText(c.label || c.id)}**: ${mdText(d.name)} (${mdText(d.partNumber)})`;
    }),
  ];
  return lines.join('\n') + '\n';
}

function escapeXml(s: unknown): string {
  return oneLine(s, 400).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

/** Each imported number (position, size, pin offset) is finite and inside +-100000, or the fallback is written; derived values (position + size + 60, the canvas size) can reach about 200060, so the 400000 canvas clamp is a backstop that cannot trigger today (pinned by exportSvg.test.ts); if a change ever makes it reachable, a drawing would be cut silently, and the test fails first. Imported data never reaches an attribute raw. */
const SVG_LIMIT = 100000;
const SVG_CANVAS_MAX = 400000;
const svgNum = (v: unknown, fallback = 0): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?\s*$/.test(v) ? Number(v) : Number.NaN;
  return Number.isFinite(n) && Math.abs(n) <= SVG_LIMIT ? Math.round(n * 100) / 100 : fallback;
};

/** User text inside a Markdown line: one line, no HTML, no link syntax, no autolinks, no heading/list/table markers. */
const mdText = (v: unknown, max = 160): string =>
  oneLine(v, max)
    .replace(/[\\`*_{}\[\]()<>#+\-!|~^&"'$%=]/g, (ch) => `&#${ch.charCodeAt(0)};`)
    .replace(/:\/\//g, '&#58;//')
    .replace(/www\./gi, 'www&#46;')
    .replace(/@/g, '&#64;');
const mdNum = (v: unknown): string => (typeof v === 'number' && Number.isFinite(v) ? String(Number(v.toPrecision(9))) : '?');

export function exportSchematicSvg(
  project: TcsProject,
  customBoards: BoardDefinition[] = [],
  customComponents: ComponentDefinition[] = []
): string {
  project = canonicalBreadboardProject(project); // old breadboard pin ids are the strips they meant
  const pinPos = new Map<string, { x: number; y: number }>();
  let maxX = 820;
  let maxY = 560;

  const rects: string[] = [];
  for (const b of project.boards) {
    const def = getBoardDefinition(b.boardKind, customBoards, b.revision);
    const bx = svgNum(b.x), by = svgNum(b.y), bw = svgNum(boardCardWidth(def), 100), bh = svgNum(def.height, 100);
    maxX = Math.max(maxX, bx + bw + 60);
    maxY = Math.max(maxY, by + bh + 60);
    rects.push(
      `<g>`,
      `  <rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="10" fill="${escapeXml(def.bodyColor)}" stroke="${escapeXml(def.accentColor)}" stroke-width="2"/>`,
      `  <text x="${bx + bw / 2}" y="${by + 24}" fill="#ffffff" font-family="sans-serif" font-size="12" font-weight="bold" text-anchor="middle">${escapeXml(def.shortName)} (${escapeXml(String(b.languageMode).toUpperCase())})</text>`,
      `</g>`
    );
    for (const p of def.pins) {
      const po = svgNum(p.offset);
      const inner = p.x !== undefined && p.y !== undefined; // pins with an absolute position inside the body (Mega D22 to D53 block, perfboard)
      const px = inner ? bx + svgNum(p.x) : p.side === 'left' ? bx : p.side === 'right' ? bx + bw : bx + po;
      const py = inner ? by + svgNum(p.y) : p.side === 'top' ? by : p.side === 'bottom' ? by + bh : by + po;
      pinPos.set(`${b.id}:${p.id}`, { x: px, y: py });
      rects.push(`<circle cx="${px}" cy="${py}" r="3.5" fill="#38bdf8"/>`);
    }
  }

  for (const c of project.components) {
    const def = getComponentDefinition(c.kind, customComponents);
    const cx0 = svgNum(c.x), cy0 = svgNum(c.y), cw = svgNum(def.width, 60), ch = svgNum(def.height, 40);
    maxX = Math.max(maxX, cx0 + cw + 60);
    maxY = Math.max(maxY, cy0 + ch + 60);
    rects.push(
      `<g>`,
      `  <rect x="${cx0}" y="${cy0}" width="${cw}" height="${ch}" rx="6" fill="${escapeXml(def.bodyColor)}" stroke="#64748b" stroke-width="1.5"/>`,
      `  <text x="${cx0 + cw / 2}" y="${cy0 + ch / 2 + 4}" fill="#ffffff" font-family="sans-serif" font-size="10.5" font-weight="bold" text-anchor="middle">${escapeXml(c.label || def.partNumber)}</text>`,
      `</g>`
    );
    for (const p of def.pins) {
      const po = svgNum(p.offset);
      const inner = p.x !== undefined && p.y !== undefined; // pins with an absolute position inside the body (Mega D22 to D53 block, perfboard)
      const px = inner ? cx0 + svgNum(p.x) : p.side === 'left' ? cx0 : p.side === 'right' ? cx0 + cw : cx0 + po;
      const py = inner ? cy0 + svgNum(p.y) : p.side === 'top' ? cy0 : p.side === 'bottom' ? cy0 + ch : cy0 + po;
      pinPos.set(`${c.id}:${p.id}`, { x: px, y: py });
      rects.push(`<circle cx="${px}" cy="${py}" r="3" fill="#22c55e"/>`);
    }
  }

  const wirePaths: string[] = [];
  for (const w of project.wires) {
    const p1 = pinPos.get(`${w.from.nodeId}:${w.from.pinId}`);
    const p2 = pinPos.get(`${w.to.nodeId}:${w.to.pinId}`);
    if (!p1 || !p2) continue;
    const mx = (p1.x + p2.x) / 2;
    wirePaths.push(
      `<path d="M ${p1.x} ${p1.y} C ${mx} ${p1.y}, ${mx} ${p2.y}, ${p2.x} ${p2.y}" stroke="${escapeXml(w.color || '#22c55e')}" stroke-width="2.5" fill="none"/>`
    );
  }

  const svgW = Math.min(Math.round(Number.isFinite(maxX) ? maxX : 820), SVG_CANVAS_MAX);
  const svgH = Math.min(Math.round(Number.isFinite(maxY) ? maxY : 560), SVG_CANVAS_MAX);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}">
  <rect width="100%" height="100%" fill="#0D1017"/>
  <text x="20" y="28" fill="#FF9852" font-family="sans-serif" font-size="15" font-weight="bold">Tarboush Circuit Studio — ${escapeXml(project.name)}</text>
  ${wirePaths.join('\n  ')}
  ${rects.join('\n  ')}
</svg>\n`;
}

/**
 * 1-Click Smart Auto-Wire: Connects a peripheral component cleanly to the target MCU!
 */
export function smartAutoWireComponent(
  project: TcsProject,
  comp: TcsComponent,
  board: TcsBoard,
  customBoards: BoardDefinition[] = [],
  customComponents: ComponentDefinition[] = []
): TcsWire[] {
  const bDef = getBoardDefinition(board.boardKind, customBoards, board.revision);
  const cDef = getComponentDefinition(comp.kind, customComponents);
  const newWires: TcsWire[] = [];

  const usedBoardPins = new Set<string>();
  for (const w of project.wires) {
    if (w.from.nodeId === board.id) usedBoardPins.add(w.from.pinId);
    if (w.to.nodeId === board.id) usedBoardPins.add(w.to.pinId);
  }

  const findBoardPin = (types: string[], excludeUsed = true) =>
    bDef.pins.find(
      (p) =>
        types.includes(p.type) &&
        (!excludeUsed || p.type === 'vcc' || p.type === 'gnd' || p.type.startsWith('i2c') || !usedBoardPins.has(p.id))
    );

  const alreadyWiredCompPin = (pinId: string) =>
    project.wires.some(
      (w) =>
        (w.from.nodeId === comp.id && w.from.pinId === pinId) ||
        (w.to.nodeId === comp.id && w.to.pinId === pinId)
    );

  for (const cPin of cDef.pins) {
    if (alreadyWiredCompPin(cPin.id)) continue;
    let targetPin = undefined;
    let signalType: TcsWire['signalType'] = 'digital';
    let color = '#22c55e';

    if (cPin.type === 'vcc') {
      targetPin =
        bDef.pins.find((p) => p.type === 'vcc' && (p.id === '3V3' || p.id === '5V' || p.id === 'VCC')) ??
        findBoardPin(['vcc'], false);
      signalType = 'power';
      color = '#ef4444';
    } else if (cPin.type === 'gnd') {
      targetPin = findBoardPin(['gnd'], false);
      signalType = 'ground';
      color = '#334155';
    } else if (cPin.type === 'i2c_sda') {
      targetPin = findBoardPin(['i2c_sda'], false);
      signalType = 'i2c';
      color = '#eab308';
    } else if (cPin.type === 'i2c_scl') {
      targetPin = findBoardPin(['i2c_scl'], false);
      signalType = 'i2c';
      color = '#f59e0b';
    } else if (cPin.type === 'spi_mosi') {
      targetPin = findBoardPin(['spi_mosi'], false);
      signalType = 'spi';
      color = '#a855f7';
    } else if (cPin.type === 'spi_miso') {
      targetPin = findBoardPin(['spi_miso'], false);
      signalType = 'spi';
      color = '#c084fc';
    } else if (cPin.type === 'spi_sck') {
      targetPin = findBoardPin(['spi_sck'], false);
      signalType = 'spi';
      color = '#9333ea';
    } else if (cPin.type === 'spi_cs') {
      targetPin = findBoardPin(['spi_cs', 'gpio'], true);
      signalType = 'spi';
      color = '#7e22ce';
    } else if (cPin.type === 'uart_tx') {
      targetPin = findBoardPin(['uart_rx'], false); // TX -> RX crossover!
      signalType = 'uart';
      color = '#06b6d4';
    } else if (cPin.type === 'uart_rx') {
      targetPin = findBoardPin(['uart_tx'], false); // RX -> TX crossover!
      signalType = 'uart';
      color = '#0891b2';
    } else if (cPin.type === 'adc') {
      targetPin = findBoardPin(['adc'], true) ?? findBoardPin(['gpio'], true);
      signalType = 'analog';
      color = '#3b82f6';
    } else if (cPin.type === 'pwm') {
      targetPin = findBoardPin(['pwm', 'gpio'], true);
      signalType = 'digital';
      color = '#ec4899';
    } else if (cDef.behavior === 'led') {
      if (cPin.id === 'A') {
        targetPin = findBoardPin(['gpio', 'pwm'], true);
        color = '#22c55e';
      } else {
        targetPin = findBoardPin(['gnd'], false);
        signalType = 'ground';
        color = '#334155';
      }
    } else if (cPin.type === 'gpio' || cPin.type === 'onewire' || cPin.type === 'passive') {
      targetPin = findBoardPin(['gpio', 'pwm'], true);
    }

    if (targetPin) {
      usedBoardPins.add(targetPin.id);
      newWires.push({
        id: `auto-${comp.id}-${cPin.id}-${Date.now().toString(36).slice(-3)}`,
        from: { nodeId: board.id, pinId: targetPin.id },
        to: { nodeId: comp.id, pinId: cPin.id },
        color,
        signalType,
      });
    }
  }
  return newWires;
}

/**
 * Circuit-to-Firmware Auto-Generator: inspects wired components and emits working code in the board's active SDK/Language!
 */
export function generateFirmwareForCircuit(
  project: TcsProject,
  board: TcsBoard,
  customBoards: BoardDefinition[] = [],
  customComponents: ComponentDefinition[] = []
): string {
  const bDef = getBoardDefinition(board.boardKind, customBoards, board.revision);
  const wiredGpioFor = (kindPrefix: string): number | null => {
    for (const c of project.components) {
      if (!c.kind.startsWith(kindPrefix)) continue;
      for (const w of project.wires) {
        const peer =
          w.from.nodeId === c.id && w.to.nodeId === board.id
            ? w.to
            : w.to.nodeId === c.id && w.from.nodeId === board.id
            ? w.from
            : null;
        if (peer) {
          const pin = bDef.pins.find((p) => p.id === peer.pinId);
          if (pin?.gpioNumber !== undefined && peer.pinId !== 'GND' && !peer.pinId.includes('3V3') && !peer.pinId.includes('5V')) {
            return pin.gpioNumber;
          }
        }
      }
    }
    return null;
  };

  const wiredLed = wiredGpioFor('led-');
  const ledGpio = wiredLed ?? bDef.builtInLedGpio ?? 2;
  const onboardLed = wiredLed === null ? bDef.internalLed : undefined; // an on-board LED with no header pin is reached by name, not by a pin number
  const noLedNote = wiredLed === null && !bDef.internalLed && bDef.builtInLedGpio === undefined
    ? `${bDef.shortName} has no on-board LED: pin ${ledGpio} is only a placeholder. Wire an LED to it, or change the number.`
    : '';
  const hasOled = project.components.some((c) => c.kind.startsWith('oled-'));
  const hasLcd = project.components.some((c) => c.kind.startsWith('lcd-'));
  const hasPn532 = project.components.some((c) => c.kind === 'pn532-nfc');
  const hasDht = project.components.some((c) => c.kind.startsWith('dht'));
  const hasServo = project.components.some((c) => c.kind.startsWith('servo-'));

  if (board.languageMode === 'espidf') {
    return `// Auto-Generated ESP-IDF Firmware for ${bDef.name}
#include <stdio.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "driver/gpio.h"
#include "esp_log.h"

static const char *TAG = "STUDIO_AUTO";
#define LED_PIN GPIO_NUM_${ledGpio}

void app_main(void)
{
    gpio_reset_pin(LED_PIN);
    gpio_set_direction(LED_PIN, GPIO_MODE_OUTPUT);
    ESP_LOGI(TAG, "Auto-configured ${bDef.shortName} (${project.components.length} components)");
${hasPn532 ? '    ESP_LOGI(TAG, "PN532 NFC module ready on I2C 0x24");\n' : ''}
    while (1) {
        gpio_set_level(LED_PIN, 1);
        ESP_LOGI(TAG, "GPIO%d -> HIGH", LED_PIN);
        vTaskDelay(pdMS_TO_TICKS(500));

        gpio_set_level(LED_PIN, 0);
        ESP_LOGI(TAG, "GPIO%d -> LOW", LED_PIN);
        vTaskDelay(pdMS_TO_TICKS(500));
    }
}
`;
  }

  if (board.languageMode === 'micropython') {
    return `# Auto-Generated MicroPython for ${bDef.name}
from machine import Pin
import time

${noLedNote ? `# ${noLedNote}\n` : ''}led = Pin(${onboardLed ? '"LED"' : ledGpio}, Pin.OUT)
print("Booted ${bDef.shortName} with ${project.components.length} components")

while True:
    led.value(1)
    print("LED ON")
    time.sleep(0.5)
    led.value(0)
    print("LED OFF")
    time.sleep(0.5)
`;
  }

  if (board.languageMode === 'stm32hal') {
    return `// Auto-Generated STM32 HAL Firmware for ${bDef.name}
#include "main.h"

int main(void) {
  HAL_Init();
  SystemClock_Config();
  MX_GPIO_Init();

  while (1) {
    HAL_GPIO_TogglePin(GPIOC, GPIO_PIN_13);
    HAL_UART_Transmit(&huart1, "STM32 Studio Active\\r\\n", 21, 100);
    HAL_Delay(500);
  }
}
`;
  }

  return `// Auto-Generated Arduino Firmware for ${bDef.name}
${hasLcd ? '#include <LiquidCrystal_I2C.h>\nLiquidCrystal_I2C lcd(0x27, 16, 2);\n' : ''}${hasOled ? '#include <Adafruit_SSD1306.h>\nAdafruit_SSD1306 oled(128, 64);\n' : ''}${hasServo ? '#include <Servo.h>\nServo servo;\n' : ''}${hasDht ? '#include <DHT.h>\nDHT dht(4, DHT22);\n' : ''}
${noLedNote ? `// ${noLedNote}\n` : ''}#define LED_PIN ${onboardLed ? 'LED_BUILTIN' : ledGpio}

void setup() {
  Serial.begin(115200);
  pinMode(LED_PIN, OUTPUT);
${hasLcd ? '  lcd.init();\n  lcd.setCursor(0, 0);\n  lcd.print("Tarboush Studio");\n' : ''}${hasOled ? '  oled.clearDisplay();\n  oled.println("OLED Active!");\n  oled.display();\n' : ''}${hasServo ? '  servo.attach(9);\n' : ''}  Serial.println("Circuit ready!");
}

void loop() {
  digitalWrite(LED_PIN, HIGH);
${hasServo ? '  servo.write(150);\n' : ''}  Serial.println("Cycle HIGH");
  delay(500);
  digitalWrite(LED_PIN, LOW);
${hasServo ? '  servo.write(30);\n' : ''}  Serial.println("Cycle LOW");
  delay(500);
}
`;
}
