import type { BehaviorModelType, ComponentCategory, ComponentDefinition, PackageStyle, PinDef, PinType, TcsBoard, TcsComponent, TcsProject, TcsWire } from '../../types/circuit';
import { COMPONENT_CATALOG, COMPONENT_CATEGORIES } from '../../catalog/componentCatalog';
import { MCU_CATALOG, getBoardDefinition, getStarterTemplatesForBoard, isEspBoard, getDefaultSdkConfig } from '../../catalog/mcuCatalog';
import type { AiOperation, EditDetail, FileEdit, PropEntry } from './types';
import { boardFiles, contentHash, filePath, splitPath, snapshotFiles } from './workspace';
import { validateProps } from './validate';

export interface OpResult {
  op: AiOperation;
  ok: boolean;
  /** One-line human description of what the operation does (or why it failed). */
  summary: string;
  /** edit_file: where each change landed (line / column / removed / inserted). */
  edits?: EditDetail[];
  /** Applied, but worth a second look (e.g. a rewrite that drops most of a file). */
  warnings?: string[];
}

export interface ApplyResult {
  /** With `atomic` and any failure this is the unchanged input (a copy). */
  project: TcsProject;
  results: OpResult[];
  /** True when every operation worked, i.e. `project` is the full result. */
  applied: boolean;
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

class OpError extends Error {}
const fail = (msg: string): never => {
  throw new OpError(msg);
};

// ───────────────────────────── text edits ─────────────────────────────

function offsetsOf(haystack: string, needle: string): number[] {
  const out: number[] = [];
  if (!needle) return out;
  for (let i = haystack.indexOf(needle); i !== -1; i = haystack.indexOf(needle, i + needle.length)) out.push(i);
  return out;
}

/** Match `find` exactly; tolerate CRLF/LF mix-ups and an accidentally copied "NN| " line-number gutter. */
function locate(content: string, find: string): string {
  if (content.includes(find)) return find;
  const crlf = find.replace(/\r?\n/g, '\r\n');
  if (crlf !== find && content.includes(crlf)) return crlf;
  const lf = find.replace(/\r\n/g, '\n');
  if (lf !== find && content.includes(lf)) return lf;
  const lines = lf.split('\n');
  if (lines.every((l) => /^\s*\d+\| ?/.test(l))) {
    const stripped = lines.map((l) => l.replace(/^\s*\d+\| ?/, '')).join('\n');
    if (content.includes(stripped)) return stripped;
  }
  return find;
}

/** Which places a find-based edit would touch (same rule the edit itself uses), or a reason string when it cannot be resolved. */
export function resolveFindHits(content: string, e: FileEdit): { needle: string; hits: number[] } | string {
  if (!e.find) return `"find" is required for ${e.kind}`;
  const needle = locate(content, e.find);
  let hits = offsetsOf(content, needle);
  if (hits.length === 0) return 'text to find was not found';
  if (hits.length > 1 && !e.replaceAll) {
    if (e.line === undefined) return `text to find matches ${hits.length} places — give its "line"/"column", add more context, or set replaceAll`;
    const want = { line: Number(e.line), column: Number(e.column ?? 0) };
    const dist = (o: number) => { const p = lineColOf(content, o); return Math.abs(p.line - want.line) * 10000 + Math.abs(p.column - want.column); };
    hits = [hits.reduce((best, o) => (dist(o) < dist(best) ? o : best))];
  } else if (!e.replaceAll) {
    hits = [hits[0]];
  }
  return { needle, hits };
}

export function lineColOf(content: string, offset: number): { line: number; column: number } {
  const before = content.slice(0, offset);
  const line = before.split('\n').length;
  return { line, column: offset - (before.lastIndexOf('\n') + 1) };
}

function offsetAt(content: string, line: number, column: number): number | null {
  const lines = content.split('\n');
  if (!Number.isInteger(line) || !Number.isInteger(column) || line < 1 || line > lines.length) return null;
  if (column < 0 || column > lines[line - 1].replace(/\r$/, '').length) return null;
  let off = 0;
  for (let i = 0; i < line - 1; i++) off += lines[i].length + 1;
  return off + column;
}

export interface EditOutcome {
  content: string;
  details: EditDetail[];
}

/**
 * One edit. Find-based edits locate their text exactly and use the optional (line, column) as a tie-breaker for
 * repeated text; `splice` replaces `deleteLength` characters at an exact (line, column). Every outcome records the
 * resolved position so the UI can say "line 12, column 4".
 */
export function applyFileEdit(content: string, e: FileEdit, index: number): EditOutcome {
  const where = `edit #${index + 1}`;
  const eol = content.includes('\r\n') ? '\r\n' : '\n';
  const text = stripGutter(e.text ?? '').replace(/\r?\n/g, eol);
  const detail = (offset: number, removed: string, inserted: string): EditDetail => ({ kind: e.kind, ...lineColOf(content, offset), removed, inserted });

  switch (e.kind) {
    case 'append':
      return { content: content + text, details: [detail(content.length, '', text)] };
    case 'prepend':
      return { content: text + content, details: [detail(0, '', text)] };

    case 'replace_lines': {
      const lines = content.split(eol);
      const s = Math.trunc(e.startLine ?? NaN);
      const t = Math.trunc(e.endLine ?? e.startLine ?? NaN);
      if (!Number.isFinite(s) || !Number.isFinite(t) || s < 1 || t < s || s > lines.length + 1)
        return fail(`${where}: invalid line range ${e.startLine}-${e.endLine} (file has ${lines.length} lines)`);
      const removedLines = lines.slice(s - 1, Math.min(t, lines.length));
      const replacement = text === '' ? [] : text.replace(new RegExp(`${eol}$`), '').split(eol);
      lines.splice(s - 1, removedLines.length, ...replacement);
      return { content: lines.join(eol), details: [{ kind: e.kind, line: s, column: 0, removed: removedLines.join(eol), inserted: replacement.join(eol) }] };
    }

    case 'splice': {
      const off = offsetAt(content, Number(e.line), Number(e.column));
      if (off === null) return fail(`${where}: line ${e.line}, column ${e.column} is outside the file`);
      const del = Math.max(0, Math.trunc(e.deleteLength ?? (e.find ? e.find.length : 0)));
      if (off + del > content.length) return fail(`${where}: deleting ${del} characters at line ${e.line}, column ${e.column} runs past the end of the file`);
      const removed = content.slice(off, off + del);
      if (e.find && locate(removed, e.find) !== removed && removed !== e.find.replace(/\r?\n/g, eol))
        return fail(`${where}: the text at line ${e.line}, column ${e.column} is ${JSON.stringify(removed.slice(0, 60))}, not the "find" text`);
      return { content: content.slice(0, off) + text + content.slice(off + del), details: [detail(off, removed, text)] };
    }

    case 'replace':
    case 'delete':
    case 'insert_after':
    case 'insert_before': {
      if (!e.find) return fail(`${where}: "find" is required for ${e.kind}`);
      const res = resolveFindHits(content, e);
      if (typeof res === 'string') return fail(`${where}: ${res}`);
      const { needle, hits } = res;
      const replacement = e.kind === 'replace' ? text : e.kind === 'delete' ? '' : e.kind === 'insert_after' ? needle + text : text + needle;
      let out = '';
      let last = 0;
      const details: EditDetail[] = [];
      for (const off of hits) {
        out += content.slice(last, off) + replacement;
        last = off + needle.length;
        details.push(
          e.kind === 'insert_after' ? detail(off + needle.length, '', text)
          : e.kind === 'insert_before' ? detail(off, '', text)
          : detail(off, needle, e.kind === 'delete' ? '' : text),
        );
      }
      return { content: out + content.slice(last), details };
    }
    default:
      return fail(`${where}: unknown edit kind "${String(e.kind)}"`);
  }
}

// ───────────────────────────── operations ─────────────────────────────

function fileList(p: TcsProject, boardId: string) {
  const board = p.boards.find((b) => b.id === boardId);
  if (!board) return fail(`Unknown board "${boardId}"`);
  const key = board!.activeFileGroupId;
  p.fileGroups[key] = p.fileGroups[key] ?? [];
  return p.fileGroups[key];
}

/** Board ids look like "<kind>-<n>"; a path starting with such an id that is not a real board is a typo, not a folder. */
const BOARD_ID_LIKE = /^[a-z0-9]+(?:-[a-z0-9]+)*-\d+$/i;

function locateFile(p: TcsProject, path: string | undefined, ctx?: OpCtx) {
  if (!path) return fail('"path" is required');
  if (path.length > 240 || /[\\\0]/.test(path) || path.split('/').some((seg, i, a) => seg === '..' || (seg === '' && i > 0 && i < a.length - 1)))
    return fail(`"${path.slice(0, 60)}" is not a valid file path`);
  const loc = splitPath(p, path!);
  if (!loc) return fail(`"${path}" must look like "<boardId>/<file name>" with an existing board`);
  const clean = path.trim().replace(/^\.?\/+/, '');
  const slash = clean.indexOf('/');
  const prefix = slash > 0 ? clean.slice(0, slash) : '';
  const hasBoardPrefix = prefix !== '' && p.boards.some((b) => b.id === prefix);
  const ids = p.boards.map((b) => b.id).join(', ');
  if (!hasBoardPrefix && p.boards.length > 1) return fail(`"${path}" must start with a board id (${ids}) because this project has several boards`);
  if (!hasBoardPrefix && prefix && BOARD_ID_LIKE.test(prefix)) return fail(`"${path}" starts with "${prefix}", which is not a board in this project (boards: ${ids})`);
  const files = fileList(p, loc!.board.id);
  const index = files.findIndex((f) => f.name === loc!.name);
  // The file changed after the assistant read it (the user kept typing): refuse instead of editing the wrong lines.
  const base = ctx?.baseHashes?.[filePath(loc!.board.id, loc!.name)];
  if (ctx?.guardStale && base !== undefined && index >= 0 && contentHash(files[index].content) !== base)
    return fail(`"${path}" changed since the assistant read it — ask again so it reads the current text`);
  return { board: loc!.board, name: loc!.name, files, index };
}

function parseJsonObject(text: string | undefined, label: string): Record<string, unknown> {
  if (!text) return {};
  try {
    const v = JSON.parse(text);
    if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    /* fall through */
  }
  return fail(`${label} must be a JSON object`);
}

/** Typed entries → plain object. */
export function entriesToObject(entries: PropEntry[] | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const e of entries ?? []) {
    if (!e || typeof e.key !== 'string' || e.key === '') continue;
    const v = e.number ?? e.string ?? e.boolean;
    if (v !== undefined) out[e.key] = v;
  }
  return out;
}

/** Structured entries win over the legacy JSON-text form when both are present. */
function readObject(entries: PropEntry[] | undefined, legacyJson: string | undefined, label: string): Record<string, unknown> {
  return { ...parseJsonObject(legacyJson, `${label}Json`), ...entriesToObject(entries) };
}

function pinsOf(p: TcsProject, nodeId: string): string[] {
  const comp = p.components.find((c) => c.id === nodeId);
  if (comp) {
    const def = (p.customComponents ?? []).find((c) => c.kind === comp.kind) ?? COMPONENT_CATALOG.find((c) => c.kind === comp.kind);
    return def ? def.pins.map((x) => x.id) : [];
  }
  const board = p.boards.find((b) => b.id === nodeId);
  if (board) {
    const def = (p.customBoards ?? []).find((b) => b.kind === board.boardKind) ?? (MCU_CATALOG.some((b) => b.kind === board.boardKind) ? getBoardDefinition(board.boardKind, [], board.revision) : undefined); // the revision decides the header pins
    return def ? def.pins.map((x) => x.id) : [];
  }
  return fail(`Unknown component or board "${nodeId}"`) as never;
}

function checkEndpoint(p: TcsProject, node?: string, pin?: string) {
  if (!node || !pin) return fail('Wire endpoints need node and pin ids');
  const pins = pinsOf(p, node!);
  if (!pins.includes(pin!)) return fail(`"${node}" has no pin "${pin}" (pins: ${pins.slice(0, 40).join(', ')})`);
}

function uniqueId(p: TcsProject, base: string): string {
  const used = new Set([...p.components.map((c) => c.id), ...p.boards.map((b) => b.id)]);
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

// ───────────────────────────── custom component definitions ─────────────────────────────

export const BEHAVIORS: readonly BehaviorModelType[] = [
  'none', 'resistor', 'capacitor', 'inductor', 'potentiometer', 'led', 'rgb-led', 'diode', 'bridge-rectifier', 'zener', 'buzzer', 'dc-motor',
  'vibration-motor', 'servo', 'stepper', 'relay', 'pushbutton', 'toggle-switch', 'dip-switch', 'keypad', 'encoder',
  'joystick', 'power-vcc', 'power-gnd', 'regulator', 'ne555', 'level-shifter', 'h-bridge', 'opamp', 'transistor-npn', 'transistor-pnp', 'optocoupler', 'mosfet-n', 'mosfet-p',
  'logic-gate', 'shift-register', 'analog-sensor', 'dht', 'ultrasonic', 'i2c-device', 'spi-device', 'uart-device',
  'lcd1602', 'oled-ssd1306', 'tft-ili9341', 'seven-segment', 'led-matrix', 'neopixel', 'i2s-mic', 'i2s-amp',
  'nfc-tag', 'breadboard', 'perfboard', 'custom-logic',
];
export const PACKAGE_STYLES: readonly PackageStyle[] = [
  'dip-ic', 'qfp-ic', 'pcb-module', 'axial-passive', 'three-pin', 'led', 'display', 'sensor-module', 'breadboard',
  'mcu-board', 'power-source', 'switch', 'motor', 'instrument', 'perfboard', 'nfc-card', 'coin-motor',
];
export const PIN_TYPES: readonly PinType[] = [
  'vcc', 'gnd', 'gpio', 'adc', 'pwm', 'i2c_sda', 'i2c_scl', 'spi_mosi', 'spi_miso', 'spi_sck', 'spi_cs', 'uart_tx', 'uart_rx', 'onewire', 'passive',
];
/** Behaviors whose electrical model looks pins up BY ID — a custom part must provide them or it silently won't simulate. */
const STRICT_BEHAVIORS: readonly BehaviorModelType[] = [
  'resistor', 'capacitor', 'inductor', 'potentiometer', 'led', 'rgb-led', 'diode', 'bridge-rectifier', 'zener', 'buzzer', 'dc-motor', 'vibration-motor',
  'pushbutton', 'toggle-switch', 'power-vcc', 'power-gnd', 'regulator', 'ne555', 'opamp', 'transistor-npn', 'transistor-pnp', 'optocoupler', 'mosfet-n', 'level-shifter',
];

/** behavior → pin ids that at least half of the built-in parts with that behavior have (data-driven, so it tracks the catalog). */
export function requiredPinsByBehavior(behaviors: readonly string[] = STRICT_BEHAVIORS): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const b of behaviors) {
    const parts = COMPONENT_CATALOG.filter((c) => c.behavior === b);
    if (!parts.length) continue;
    const tally = new Map<string, number>();
    for (const c of parts) for (const pin of new Set(c.pins.map((x) => x.id))) tally.set(pin, (tally.get(pin) ?? 0) + 1);
    out[b] = [...tally].filter(([, n]) => n / parts.length >= 0.5).map(([id]) => id);
  }
  return out;
}

/** Behaviours whose pin ids vary by design (generic buses, boards, user logic): never checked or warned about. */
const GENERIC_BEHAVIORS = new Set(['none', 'i2c-device', 'spi-device', 'uart-device', 'analog-sensor', 'custom-logic', 'breadboard', 'perfboard', 'i2s-mic', 'i2s-amp', 'nfc-tag', 'logic-gate', 'shift-register', 'dip-switch', 'seven-segment', 'led-matrix']);
const WARN_BEHAVIORS = [...new Set(COMPONENT_CATALOG.map((c) => c.behavior as string))].filter((b) => !GENERIC_BEHAVIORS.has(b) && !(STRICT_BEHAVIORS as readonly string[]).includes(b));

const KIND_RE = /^[a-z0-9][a-z0-9-]{1,47}$/;

function findDefinition(p: TcsProject, kind: string | undefined): ComponentDefinition | undefined {
  return (p.customComponents ?? []).find((c) => c.kind === kind) ?? COMPONENT_CATALOG.find((c) => c.kind === kind);
}

function layoutPins(raw: NonNullable<AiOperation['pins']>, width?: number, height?: number): { pins: PinDef[]; width: number; height: number } {
  if (!raw.length) return fail('A component needs at least one pin');
  const ids = new Set<string>();
  const pitch = 18;
  const bySide: Record<string, number> = { left: 0, right: 0, top: 0, bottom: 0 };
  const defaultSide = (i: number) => (raw.length <= 2 ? (i === 0 ? 'left' : 'right') : i < Math.ceil(raw.length / 2) ? 'left' : 'right');
  const placed = raw.map((r, i) => {
    if (!r.id || typeof r.id !== 'string') return fail(`pin #${i + 1} has no id`) as never;
    if (ids.has(r.id)) return fail(`duplicate pin id "${r.id}"`) as never;
    ids.add(r.id);
    const side = (r.side ?? defaultSide(i)) as PinDef['side'];
    if (!['left', 'right', 'top', 'bottom'].includes(side)) return fail(`pin "${r.id}": side must be left, right, top or bottom`) as never;
    const type = (r.type ?? 'passive') as PinType;
    if (!PIN_TYPES.includes(type)) return fail(`pin "${r.id}": unknown type "${r.type}" (use ${PIN_TYPES.join(', ')})`) as never;
    const slot = bySide[side]++;
    return { id: r.id, label: r.label ?? r.id, side, type, offset: r.offset ?? 22 + slot * pitch } as PinDef;
  });
  const perSide = (s: string) => placed.filter((x) => x.side === s);
  const w = width ?? Math.max(120, 40 + Math.max(perSide('top').length, perSide('bottom').length) * pitch);
  const h = height ?? Math.max(64, 28 + Math.max(perSide('left').length, perSide('right').length) * pitch);
  for (const pin of placed) {
    const limit = pin.side === 'left' || pin.side === 'right' ? h : w;
    if (!(pin.offset >= 0 && pin.offset <= limit)) return fail(`pin "${pin.id}": offset ${pin.offset} is outside the ${pin.side} edge (0–${limit})`);
  }
  return { pins: placed, width: w, height: h };
}

function buildDefinition(p: TcsProject, op: AiOperation, base?: ComponentDefinition, warn?: (m: string) => void): ComponentDefinition {
  const behavior = (op.behavior ?? base?.behavior ?? 'none') as BehaviorModelType;
  if (!BEHAVIORS.includes(behavior)) return fail(`unknown behavior "${op.behavior}" (use one of: ${BEHAVIORS.join(', ')})`);
  const packageStyle = (op.packageStyle ?? base?.packageStyle ?? 'pcb-module') as PackageStyle;
  if (!PACKAGE_STYLES.includes(packageStyle)) return fail(`unknown packageStyle "${op.packageStyle}"`);
  const category = (op.category ?? base?.category ?? 'Custom') as ComponentCategory;
  if (!COMPONENT_CATEGORIES.includes(category)) return fail(`unknown category "${op.category}" (use ${COMPONENT_CATEGORIES.join(', ')})`);

  const layout = op.pins ? layoutPins(op.pins, op.width ?? base?.width, op.height ?? base?.height) : { pins: base!.pins, width: op.width ?? base!.width, height: op.height ?? base!.height };
  const need = requiredPinsByBehavior()[behavior];
  if (need?.length) {
    const have = new Set(layout.pins.map((x) => x.id));
    const missing = need.filter((id) => !have.has(id));
    if (missing.length) return fail(`behavior "${behavior}" is simulated by pin id — add pin(s): ${missing.join(', ')} (needs ${need.join(', ')})`);
  }
  const soft = WARN_BEHAVIORS.includes(behavior) ? requiredPinsByBehavior(WARN_BEHAVIORS)[behavior] : undefined;
  if (soft?.length && warn) {
    const have = new Set(layout.pins.map((x) => x.id));
    const missing = soft.filter((id) => !have.has(id));
    if (missing.length) warn(`"${behavior}" parts in the catalog use these pin ids (usual pin ids: ${soft.join(', ')}). Missing here: ${missing.join(', ')}. The part may not simulate correctly. Check the pin ids.`);
  }
  const specs = op.specs !== undefined || op.specsJson !== undefined
    ? { ...parseJsonObject(op.specsJson, 'specsJson'), ...Object.fromEntries((op.specs ?? []).map((e) => [e.key, e.value])) }
    : base?.specs ?? {};
  const defaultProps = op.defaultProps !== undefined || op.defaultPropsJson !== undefined
    ? readObject(op.defaultProps, op.defaultPropsJson, 'defaultProps')
    : base?.defaultProps ?? {};
  const kind = base?.kind ?? op.kind!;
  const name = (op.name ?? base?.name ?? kind).trim();
  return {
    kind,
    name,
    partNumber: (op.partNumber ?? base?.partNumber ?? name).trim().toUpperCase(),
    category,
    description: op.description ?? base?.description ?? '',
    packageStyle,
    width: layout.width,
    height: layout.height,
    bodyColor: op.bodyColor ?? base?.bodyColor ?? '#1e293b',
    pins: layout.pins,
    datasheetUrl: op.datasheetUrl ?? base?.datasheetUrl ?? '',
    specs: Object.fromEntries(Object.entries(specs).map(([k, v]) => [k, String(v)])),
    behavior,
    defaultProps,
    interactiveControls: base?.interactiveControls,
    logicExpression: op.logicExpression ?? base?.logicExpression,
    i2cAddress: op.i2cAddress ?? base?.i2cAddress ?? (behavior === 'i2c-device' ? (defaultProps.i2cAddress as number | undefined) : undefined),
    typicalCurrentMa: op.typicalCurrentMa ?? base?.typicalCurrentMa,
    isCustom: true,
  };
}

function customOnly(p: TcsProject, kind: string | undefined): ComponentDefinition {
  const d = (p.customComponents ?? []).find((c) => c.kind === kind);
  if (d) return d;
  return fail(COMPONENT_CATALOG.some((c) => c.kind === kind) ? `"${kind}" is a built-in part — create a new custom variant instead` : `Unknown custom component "${kind}"`);
}

interface OpCtx {
  edits: EditDetail[];
  warnings: string[];
  /** content hash of each file the assistant was shown (path -> hash) */
  baseHashes?: Record<string, string>;
  /** set for operations that change or remove an existing file */
  guardStale?: boolean;
}

const lineCount = (t: string) => (t === '' ? 0 : t.split('\n').length - (t.endsWith('\n') ? 1 : 0));

/** Models sometimes copy the "  12| " gutter they were shown into file text; remove it when (nearly) every line has it. */
export function stripGutter(text: string): string {
  const lines = text.split('\n');
  const nonEmpty = lines.filter((l) => l.trim() !== '');
  if (nonEmpty.length < 2) return text;
  const numbered = nonEmpty.filter((l) => /^\s*\d+\| ?/.test(l)).length;
  return numbered >= nonEmpty.length * 0.8 ? lines.map((l) => l.replace(/^\s*\d+\| ?/, '')).join('\n') : text;
}

const PLACEHOLDER = /(\/\/|#|\/\*)\s*\.{3}.*|(rest of|remaining|existing|previous|other)\b.{0,25}\b(code|file|content|lines)\b.{0,25}\b(unchanged|here|omitted|same)|\.\.\.\s*\(?(omitted|truncated|unchanged)/i;

function applyOne(p: TcsProject, op: AiOperation, ctx: OpCtx): string {
  switch (op.type) {
    case 'create_file': {
      const f = locateFile(p, op.path);
      if (f.index >= 0) return fail(`"${op.path}" already exists — use write_file or edit_file`);
      if (typeof op.content !== 'string') return fail('create_file needs the file text in "content" — none was received');
      f.files.push({ name: f.name, content: stripGutter(op.content) });
      return `Create ${op.path}`;
    }
    case 'write_file': {
      ctx.guardStale = true;
      const f = locateFile(p, op.path, ctx);
      // A missing "content" must never turn into an empty file.
      if (typeof op.content !== 'string') return fail(`write_file needs the COMPLETE new file in "content" — none was received, so ${op.path} was left untouched`);
      const content = stripGutter(op.content);
      if (f.index >= 0) {
        const old = f.files[f.index].content;
        if (content.trim() === '' && old.trim() !== '')
          return fail(`write_file got empty content and would erase ${lineCount(old)} lines of ${op.path} — refused (use edit_file for partial changes, delete_file to remove it)`);
        if (old.length > 200 && content.length < old.length * 0.3)
          ctx.warnings.push(`Replaces ${lineCount(old)} lines with only ${lineCount(content)} — check nothing was left out`);
        if (PLACEHOLDER.test(content) && !PLACEHOLDER.test(old))
          ctx.warnings.push('The new text contains an abbreviation comment like "… rest unchanged": that text would replace your real code');
        f.files[f.index] = { ...f.files[f.index], content };
      } else {
        f.files.push({ name: f.name, content });
      }
      return `${f.index >= 0 ? 'Rewrite' : 'Create'} ${op.path}`;
    }
    case 'edit_file': {
      ctx.guardStale = true;
      const f = locateFile(p, op.path, ctx);
      if (f.index < 0) return fail(`"${op.path}" does not exist`);
      if (!op.edits?.length) return fail('edit_file needs at least one edit');
      let content = f.files[f.index].content;
      op.edits!.forEach((e, i) => {
        const r = applyFileEdit(content, e, i);
        content = r.content;
        ctx.edits.push(...r.details);
      });
      const before = f.files[f.index].content;
      if (before.length > 200 && content.length < before.length * 0.3) ctx.warnings.push(`These edits remove most of the file (${lineCount(before)} → ${lineCount(content)} lines)`);
      f.files[f.index] = { ...f.files[f.index], content };
      return `Edit ${op.path} (${op.edits!.length} change${op.edits!.length > 1 ? 's' : ''})`;
    }
    case 'delete_file': {
      ctx.guardStale = true;
      const f = locateFile(p, op.path, ctx);
      if (f.index < 0) return fail(`"${op.path}" does not exist`);
      f.files.splice(f.index, 1);
      return `Delete ${op.path}`;
    }
    case 'move_file':
    case 'copy_file': {
      ctx.guardStale = true;
      const src = locateFile(p, op.from, ctx);
      ctx.guardStale = false;
      if (src.index < 0) return fail(`"${op.from}" does not exist`);
      const dst = locateFile(p, op.to);
      if (dst.index >= 0) return fail(`"${op.to}" already exists`);
      const content = src.files[src.index].content;
      if (op.type === 'move_file') src.files.splice(src.index, 1);
      dst.files.push({ name: dst.name, content });
      return `${op.type === 'move_file' ? 'Move' : 'Copy'} ${op.from} → ${op.to}`;
    }

    case 'add_component': {
      const def = (p.customComponents ?? []).find((c) => c.kind === op.kind) ?? COMPONENT_CATALOG.find((c) => c.kind === op.kind);
      if (!def) return fail(`Unknown component kind "${op.kind}"`);
      const id = op.id && !p.components.some((c) => c.id === op.id) && !p.boards.some((b) => b.id === op.id) ? op.id : uniqueId(p, op.id || def!.kind);
      const n = p.components.length;
      const comp: TcsComponent = {
        id,
        kind: def!.kind,
        x: op.x ?? 380 + ((n * 34) % 280),
        y: op.y ?? 90 + ((n * 46) % 260),
      };
      if (op.rotation) comp.rotation = op.rotation;
      if (op.label) comp.label = op.label;
      const props = readObject(op.props, op.propsJson, 'props');
      const check = validateProps(def!, props);
      if (check.errors.length) return fail(`${def!.name}: ${check.errors.join('; ')}`);
      ctx.warnings.push(...check.warnings);
      if (Object.keys(props).length) comp.props = props;
      p.components.push(comp);
      return `Add ${def!.name} "${id}"`;
    }
    case 'update_component': {
      const comp = p.components.find((c) => c.id === op.id);
      if (!comp) return fail(`Unknown component "${op.id}"`);
      const props = readObject(op.props, op.propsJson, 'props');
      const cdef = findDefinition(p, comp!.kind);
      if (cdef) {
        const check = validateProps(cdef, props);
        if (check.errors.length) return fail(`"${op.id}": ${check.errors.join('; ')}`);
        ctx.warnings.push(...check.warnings);
      }
      if (Object.keys(props).length) comp!.props = { ...(comp!.props ?? {}), ...props };
      if (op.label !== undefined) comp!.label = op.label;
      if (op.x !== undefined) comp!.x = op.x;
      if (op.y !== undefined) comp!.y = op.y;
      if (op.rotation !== undefined) comp!.rotation = op.rotation;
      return `Update "${op.id}"${Object.keys(props).length ? ` (${Object.keys(props).join(', ')})` : ''}`;
    }
    case 'remove_component': {
      if (!p.components.some((c) => c.id === op.id)) return fail(`Unknown component "${op.id}"`);
      p.components = p.components.filter((c) => c.id !== op.id);
      p.wires = p.wires.filter((w) => w.from.nodeId !== op.id && w.to.nodeId !== op.id);
      return `Remove "${op.id}" and its wires`;
    }

    case 'add_wire': {
      checkEndpoint(p, op.fromNode, op.fromPin);
      checkEndpoint(p, op.toNode, op.toPin);
      const same = (w: TcsWire) =>
        (w.from.nodeId === op.fromNode && w.from.pinId === op.fromPin && w.to.nodeId === op.toNode && w.to.pinId === op.toPin) ||
        (w.to.nodeId === op.fromNode && w.to.pinId === op.fromPin && w.from.nodeId === op.toNode && w.from.pinId === op.toPin);
      if (p.wires.some(same)) return fail('That wire already exists');
      p.wires.push({
        id: `wire-${Date.now().toString(36)}-${p.wires.length}`,
        from: { nodeId: op.fromNode!, pinId: op.fromPin! },
        to: { nodeId: op.toNode!, pinId: op.toPin! },
      });
      return `Wire ${op.fromNode}.${op.fromPin} → ${op.toNode}.${op.toPin}`;
    }
    case 'remove_wire': {
      const before = p.wires.length;
      p.wires = p.wires.filter((w) => {
        if (op.id) return w.id !== op.id;
        return !(
          (w.from.nodeId === op.fromNode && w.from.pinId === op.fromPin && w.to.nodeId === op.toNode && w.to.pinId === op.toPin) ||
          (w.to.nodeId === op.fromNode && w.to.pinId === op.fromPin && w.from.nodeId === op.toNode && w.from.pinId === op.toPin)
        );
      });
      if (p.wires.length === before) return fail('No matching wire');
      return op.id ? `Remove wire ${op.id}` : `Remove wire ${op.fromNode}.${op.fromPin} → ${op.toNode}.${op.toPin}`;
    }

    case 'add_board': {
      const def = MCU_CATALOG.find((b) => b.kind === op.boardKind);
      if (!def) return fail(`Unknown board kind "${op.boardKind}"`);
      const id = uniqueId(p, op.id || `${def!.kind}-${p.boards.length + 1}`);
      const groupId = `group-${id}`;
      const starter = getStarterTemplatesForBoard(def!)[0];
      const board: TcsBoard = {
        id,
        boardKind: def!.kind,
        x: op.x ?? 80 + p.boards.length * 260,
        y: op.y ?? 80,
        activeFileGroupId: groupId,
        languageMode: (op.languageMode as TcsBoard['languageMode']) ?? def!.defaultLanguage,
        serialBaudRate: op.serialBaudRate ?? 115200,
        libraries: [],
        sdkConfig: isEspBoard(def!) ? getDefaultSdkConfig(def!) : undefined,
      };
      if (op.label) board.label = op.label;
      p.boards.push(board);
      p.fileGroups[groupId] = [{ name: starter?.fileName ?? 'main.c', content: starter?.code ?? '// Ready\n' }];
      if (!p.activeBoardId) p.activeBoardId = id;
      return `Add board ${def!.name} "${id}"`;
    }
    case 'update_board': {
      const b = p.boards.find((x) => x.id === op.id);
      if (!b) return fail(`Unknown board "${op.id}"`);
      if (op.languageMode) b!.languageMode = op.languageMode as TcsBoard['languageMode'];
      if (op.serialBaudRate) b!.serialBaudRate = op.serialBaudRate;
      if (op.label !== undefined) b!.label = op.label;
      if (op.x !== undefined) b!.x = op.x;
      if (op.y !== undefined) b!.y = op.y;
      return `Update board "${op.id}"`;
    }
    case 'remove_board': {
      const b = p.boards.find((x) => x.id === op.id);
      if (!b) return fail(`Unknown board "${op.id}"`);
      p.boards = p.boards.filter((x) => x.id !== op.id);
      if (!p.boards.some((x) => x.activeFileGroupId === b!.activeFileGroupId)) delete p.fileGroups[b!.activeFileGroupId];
      p.wires = p.wires.filter((w) => w.from.nodeId !== op.id && w.to.nodeId !== op.id);
      if (p.activeBoardId === op.id) p.activeBoardId = p.boards[0]?.id ?? '';
      return `Remove board "${op.id}"`;
    }
    case 'create_component_definition': {
      if (!op.kind || !KIND_RE.test(op.kind)) return fail('"kind" must be a lowercase slug like "max31855-thermocouple" (letters, digits, dashes)');
      if (findDefinition(p, op.kind)) return fail(`kind "${op.kind}" already exists — pick another, or use update_component_definition for custom parts`);
      const def = buildDefinition(p, op, undefined, (m) => ctx.warnings.push(m));
      p.customComponents = [def, ...(p.customComponents ?? [])];
      return `Create part "${def.name}" (${def.kind}, ${def.pins.length} pins, ${def.behavior})`;
    }
    case 'update_component_definition': {
      const base = customOnly(p, op.kind);
      const def = buildDefinition(p, op, base, (m) => ctx.warnings.push(m));
      if (op.pins) {
        // Pins that a placed part still has wires on must survive, or those wires would dangle.
        const placed = new Set(p.components.filter((c) => c.kind === base.kind).map((c) => c.id));
        const keep = new Set(def.pins.map((x) => x.id));
        const lost = new Map<string, string[]>();
        for (const w of p.wires) for (const end of [w.from, w.to]) if (placed.has(end.nodeId) && !keep.has(end.pinId)) lost.set(end.pinId, [...(lost.get(end.pinId) ?? []), w.id]);
        if (lost.size) return fail(`pin(s) ${[...lost.keys()].join(', ')} are still wired (wire ${[...new Set([...lost.values()].flat())].join(', ')}) — keep them, or remove those wires first`);
      }
      p.customComponents = (p.customComponents ?? []).map((c) => (c.kind === base.kind ? def : c));
      return `Update part "${def.name}" (${def.kind})`;
    }
    case 'delete_component_definition': {
      const base = customOnly(p, op.kind);
      const users = p.components.filter((c) => c.kind === base.kind).map((c) => c.id);
      if (users.length) return fail(`"${base.kind}" is used by ${users.join(', ')} — remove those first`);
      p.customComponents = (p.customComponents ?? []).filter((c) => c.kind !== base.kind);
      return `Delete part "${base.name}"`;
    }
    default:
      return fail(`Unsupported operation "${String((op as AiOperation).type)}"`);
  }
}

/**
 * Applies operations in order to a COPY of the project. A failing operation is reported and skipped;
 * later operations still run. The input project is never mutated.
 */
export interface ApplyOptions {
  /** Hash of each file as the assistant read it. Edits to a file whose hash no longer matches are refused. */
  baseHashes?: Record<string, string>;
  /** All or nothing: if any operation fails, return the project unchanged (results still say what failed). */
  atomic?: boolean;
}

export function applyOperations(project: TcsProject, ops: AiOperation[], opts: ApplyOptions = {}): ApplyResult {
  const work = clone(project);
  const results: OpResult[] = [];
  for (const op of ops) {
    const backup = clone(work);
    try {
      const ctx: OpCtx = { edits: [], warnings: [], baseHashes: opts.baseHashes };
      const summary = applyOne(work, op, ctx);
      results.push({ op, ok: true, summary, ...(ctx.edits.length ? { edits: ctx.edits } : {}), ...(ctx.warnings.length ? { warnings: ctx.warnings } : {}) });
    } catch (e) {
      // roll back partial effects of this op
      Object.assign(work, backup);
      results.push({ op, ok: false, summary: e instanceof Error ? e.message : String(e) });
    }
  }
  const applied = results.every((r) => r.ok);
  return { project: opts.atomic && !applied ? clone(project) : work, results, applied };
}

// ───────────────────────────── diffs ─────────────────────────────

export interface FileChange {
  path: string;
  kind: 'created' | 'deleted' | 'modified';
  before: string | null;
  after: string | null;
}

export function diffFiles(before: TcsProject, after: TcsProject): FileChange[] {
  const a = snapshotFiles(before);
  const b = snapshotFiles(after);
  const out: FileChange[] = [];
  for (const [path, content] of b) {
    if (!a.has(path)) out.push({ path, kind: 'created', before: null, after: content });
    else if (a.get(path) !== content) out.push({ path, kind: 'modified', before: a.get(path)!, after: content });
  }
  for (const [path, content] of a) if (!b.has(path)) out.push({ path, kind: 'deleted', before: content, after: null });
  return out.sort((x, y) => x.path.localeCompare(y.path));
}

export interface DiffLine {
  t: 'ctx' | 'add' | 'del';
  text: string;
}

function diffFull(a: string[], b: string[]): DiffLine[] {
  const dp: number[][] = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const full: DiffLine[] = [];
  let i = 0, j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { full.push({ t: 'ctx', text: a[i] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) full.push({ t: 'del', text: a[i++] });
    else full.push({ t: 'add', text: b[j++] });
  }
  while (i < a.length) full.push({ t: 'del', text: a[i++] });
  while (j < b.length) full.push({ t: 'add', text: b[j++] });
  return full;
}

const splitLines = (t: string | null) => (t === null || t === '' ? [] : t.split('\n'));
const TOO_BIG = (a: string[], b: string[]) => a.length * b.length > 4_000_000;

/** Line diff (LCS). Falls back to whole-file replace for very large inputs. Context is trimmed to `ctx` lines. */
export function lineDiff(before: string | null, after: string | null, ctx = 3): DiffLine[] {
  const a = splitLines(before), b = splitLines(after);
  const full = TOO_BIG(a, b)
    ? [...a.map((text) => ({ t: 'del' as const, text })), ...b.map((text) => ({ t: 'add' as const, text }))]
    : diffFull(a, b);
  const keep = new Array(full.length).fill(false);
  full.forEach((l, k) => {
    if (l.t !== 'ctx') for (let d = -ctx; d <= ctx; d++) if (full[k + d]) keep[k + d] = true;
  });
  const out: DiffLine[] = [];
  let skipped = false;
  full.forEach((l, k) => {
    if (keep[k]) { out.push(l); skipped = false; }
    else if (!skipped) { out.push({ t: 'ctx', text: '…' }); skipped = true; }
  });
  return out;
}

/** Complete diff with every context line (what the editor shows inline). */
export function fullDiff(before: string | null, after: string | null): DiffLine[] {
  const a = splitLines(before), b = splitLines(after);
  return TOO_BIG(a, b) ? [...a.map((text) => ({ t: 'del' as const, text })), ...b.map((text) => ({ t: 'add' as const, text }))] : diffFull(a, b);
}

/** 1-based line numbers of `after` that are new or changed relative to `before`. */
export function changedLineNumbers(before: string | null, after: string | null): number[] {
  const out: number[] = [];
  let n = 0;
  for (const l of fullDiff(before, after)) {
    if (l.t === 'del') continue;
    n++;
    if (l.t === 'add') out.push(n);
  }
  return out;
}

export { filePath, boardFiles };
