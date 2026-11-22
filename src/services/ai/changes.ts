import type { TcsBoard, TcsComponent, TcsProject, TcsWire } from '../../types/circuit';
import { COMPONENT_CATALOG } from '../../catalog/componentCatalog';
import { MCU_CATALOG, getStarterTemplatesForBoard, isEspBoard, getDefaultSdkConfig } from '../../catalog/mcuCatalog';
import type { AiOperation, FileEdit } from './types';
import { boardFiles, filePath, splitPath, snapshotFiles } from './workspace';

export interface OpResult {
  op: AiOperation;
  ok: boolean;
  /** One-line human description of what the operation does (or why it failed). */
  summary: string;
}

export interface ApplyResult {
  project: TcsProject;
  results: OpResult[];
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

class OpError extends Error {}
const fail = (msg: string): never => {
  throw new OpError(msg);
};

// ───────────────────────────── text edits ─────────────────────────────

function count(haystack: string, needle: string): number {
  let n = 0;
  for (let i = haystack.indexOf(needle); i !== -1; i = haystack.indexOf(needle, i + needle.length)) n++;
  return n;
}

/** Match `find` exactly; tolerate a CRLF file when the model wrote LF (and vice versa). */
function locate(content: string, find: string): string {
  if (count(content, find) > 0) return find;
  const crlf = find.replace(/\r?\n/g, '\r\n');
  if (crlf !== find && count(content, crlf) > 0) return crlf;
  const lf = find.replace(/\r\n/g, '\n');
  if (lf !== find && count(content, lf) > 0) return lf;
  return find;
}

export function applyFileEdit(content: string, e: FileEdit, index: number): string {
  const where = `edit #${index + 1}`;
  const eol = content.includes('\r\n') ? '\r\n' : '\n';
  const text = (e.text ?? '').replace(/\r?\n/g, eol);

  switch (e.kind) {
    case 'append':
      return content + text;
    case 'prepend':
      return text + content;
    case 'replace_lines': {
      const lines = content.split(eol);
      const s = Math.trunc(e.startLine ?? NaN);
      const t = Math.trunc(e.endLine ?? e.startLine ?? NaN);
      if (!Number.isFinite(s) || !Number.isFinite(t) || s < 1 || t < s || s > lines.length + 1)
        return fail(`${where}: invalid line range ${e.startLine}-${e.endLine} (file has ${lines.length} lines)`);
      const replacement = text === '' ? [] : text.replace(new RegExp(`${eol}$`), '').split(eol);
      lines.splice(s - 1, Math.min(t, lines.length) - s + 1, ...replacement);
      return lines.join(eol);
    }
    case 'replace':
    case 'delete':
    case 'insert_after':
    case 'insert_before': {
      if (!e.find) return fail(`${where}: "find" is required for ${e.kind}`);
      const needle = locate(content, e.find);
      const n = count(content, needle);
      if (n === 0) return fail(`${where}: text to find was not found`);
      if (n > 1 && !e.replaceAll) return fail(`${where}: text to find matches ${n} places — add more context or set replaceAll`);
      const out = (replacement: string) => {
        if (e.replaceAll) return content.split(needle).join(replacement);
        const i = content.indexOf(needle);
        return content.slice(0, i) + replacement + content.slice(i + needle.length);
      };
      if (e.kind === 'replace') return out(text);
      if (e.kind === 'delete') return out('');
      if (e.kind === 'insert_after') return out(needle + text);
      return out(text + needle);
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

function locateFile(p: TcsProject, path: string | undefined) {
  if (!path) return fail('"path" is required');
  const loc = splitPath(p, path!);
  if (!loc) return fail(`"${path}" must look like "<boardId>/<file name>" with an existing board`);
  const files = fileList(p, loc!.board.id);
  return { board: loc!.board, name: loc!.name, files, index: files.findIndex((f) => f.name === loc!.name) };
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

function pinsOf(p: TcsProject, nodeId: string): string[] {
  const comp = p.components.find((c) => c.id === nodeId);
  if (comp) {
    const def = (p.customComponents ?? []).find((c) => c.kind === comp.kind) ?? COMPONENT_CATALOG.find((c) => c.kind === comp.kind);
    return def ? def.pins.map((x) => x.id) : [];
  }
  const board = p.boards.find((b) => b.id === nodeId);
  if (board) {
    const def = (p.customBoards ?? []).find((b) => b.kind === board.boardKind) ?? MCU_CATALOG.find((b) => b.kind === board.boardKind);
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

function applyOne(p: TcsProject, op: AiOperation): string {
  switch (op.type) {
    case 'create_file': {
      const f = locateFile(p, op.path);
      if (f.index >= 0) return fail(`"${op.path}" already exists — use write_file or edit_file`);
      f.files.push({ name: f.name, content: op.content ?? '' });
      return `Create ${op.path}`;
    }
    case 'write_file': {
      const f = locateFile(p, op.path);
      if (f.index >= 0) f.files[f.index] = { ...f.files[f.index], content: op.content ?? '' };
      else f.files.push({ name: f.name, content: op.content ?? '' });
      return `${f.index >= 0 ? 'Rewrite' : 'Create'} ${op.path}`;
    }
    case 'edit_file': {
      const f = locateFile(p, op.path);
      if (f.index < 0) return fail(`"${op.path}" does not exist`);
      if (!op.edits?.length) return fail('edit_file needs at least one edit');
      let content = f.files[f.index].content;
      op.edits!.forEach((e, i) => {
        content = applyFileEdit(content, e, i);
      });
      f.files[f.index] = { ...f.files[f.index], content };
      return `Edit ${op.path} (${op.edits!.length} change${op.edits!.length > 1 ? 's' : ''})`;
    }
    case 'delete_file': {
      const f = locateFile(p, op.path);
      if (f.index < 0) return fail(`"${op.path}" does not exist`);
      f.files.splice(f.index, 1);
      return `Delete ${op.path}`;
    }
    case 'move_file':
    case 'copy_file': {
      const src = locateFile(p, op.from);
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
      const props = parseJsonObject(op.propsJson, 'propsJson');
      if (Object.keys(props).length) comp.props = props;
      p.components.push(comp);
      return `Add ${def!.name} "${id}"`;
    }
    case 'update_component': {
      const comp = p.components.find((c) => c.id === op.id);
      if (!comp) return fail(`Unknown component "${op.id}"`);
      const props = parseJsonObject(op.propsJson, 'propsJson');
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
    default:
      return fail(`Unsupported operation "${String((op as AiOperation).type)}"`);
  }
}

/**
 * Applies operations in order to a COPY of the project. A failing operation is reported and skipped;
 * later operations still run. The input project is never mutated.
 */
export function applyOperations(project: TcsProject, ops: AiOperation[]): ApplyResult {
  const work = clone(project);
  const results: OpResult[] = [];
  for (const op of ops) {
    const backup = clone(work);
    try {
      results.push({ op, ok: true, summary: applyOne(work, op) });
    } catch (e) {
      // roll back partial effects of this op
      Object.assign(work, backup);
      results.push({ op, ok: false, summary: e instanceof Error ? e.message : String(e) });
    }
  }
  return { project: work, results };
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

/** Line diff (LCS). Falls back to whole-file replace for very large inputs. Context is trimmed to `ctx` lines. */
export function lineDiff(before: string | null, after: string | null, ctx = 3): DiffLine[] {
  const a = before === null || before === '' ? [] : before.split('\n');
  const b = after === null || after === '' ? [] : after.split('\n');
  if (a.length * b.length > 4_000_000) {
    return [...a.map((text) => ({ t: 'del' as const, text })), ...b.map((text) => ({ t: 'add' as const, text }))];
  }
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

export { filePath, boardFiles };
