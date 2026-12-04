// App-side UART routing on the esp32sim worker path: the console TX pad edges the worker synthesizes (uartPad.ts) are
// decoded back to bytes and delivered to the uart-device parts wired to that pad.
//
// Why: the engine models no UART peripheral. The console byte stream reaches the serial monitor and nothing else, so a
// UART part wired to the TX pad received nothing at all (known gap mcu-uart-no-pad-edges). This module closes the
// app-side half of that gap: which pad the console is framed onto (the chip's U0TXD pad by default), which part pins
// sit on that pad's net, and the bytes that reach them.
//
// Direction: MCU TX pad -> part RX only. A part's own answer (its TX pin back to the MCU's RX) needs part models that
// do not exist yet (known gap xtensa-bus-parts-no-answer).
//
// Accuracy label: generic-model. The edges are synthesized from console text at a caller-supplied baud, not captured
// from silicon; the console ABI carries text, so bytes above 0x7f are UTF-8 re-encodings (uartPad.ts); and the baud the
// firmware configured is not readable from the engine, so pad timing is only right when it matches the baud used here.
import type { BoardDefinition, ComponentDefinition, TcsProject } from '../../types/circuit';
import { getBoardDefinition } from '../../catalog/mcuCatalog';
import { getComponentDefinition } from '../../catalog/componentCatalog';
import { buildNets } from '../devices/factory';
import { decodeUartEdges, type UartPadEdge } from './uartPad';
import { tupleFor } from './engineKinds';
import { uartPartFactory, type UartPartContext, type UartPartModel } from './uartPartRegistry';
import { recordTxGpios, UART_RX_PUSH_MAX_BYTES, type UartTxRecord } from './uartRecords';

/** The ESP-IDF console default. The engine models no UART, so the baud the firmware configured cannot be read back:
    this is what the worker frames console text at when the caller gives no other, and what the router decodes at. */
export const DEFAULT_CONSOLE_BAUD = 115200;

/** U0TXD pad of each chip esp32sim runs. Read from the board pin tables, which each cite their vendor sheet: ESP32
    datasheet Table 2-1 (U0TXD GPIO1), Seeed XIAO ESP32-S3 pinout (D6 UART0_TX GPIO43), Seeed XIAO ESP32-C3 pinout
    (D6 U0TXD GPIO21). The S3 and C3 DevKitC boards in the catalog carry the same pads (TX/G43, TX/G21). */
export const U0TXD_GPIO: Record<string, number> = { esp32c3: 21, esp32: 1, esp32s3: 43 };

/** The board's default console TX pad: its chip's U0TXD GPIO, and only when that pad is on the board's header. A board
    whose header leaves the pad out gets no default rather than a wrong pad, and a kind with no esp32sim row gets none
    (this path never frames a console UART for it). */
export function defaultUartTxGpio(def: BoardDefinition): number | undefined {
  if (!Array.isArray(def?.pins)) return undefined; // a definition without a pin table has no pad to name (never a guess)
  const t = tupleFor(def.kind);
  if (!t) return undefined;
  const gpio = U0TXD_GPIO[t.chip];
  if (gpio === undefined) return undefined;
  return def.pins.some((p) => p.gpioNumber === gpio) ? gpio : undefined;
}

export interface UartLink {
  boardId: string;
  /** The board pin the console TX pad is on (a pin id, e.g. 'TX' or 'GPIO1'), and its GPIO. */
  boardPin: string;
  gpio: number;
  compId: string;
  compKind: string;
  /** The part's receive pin (a pin whose catalog type is uart_rx). */
  rxPin: string;
}

/** The parts whose RX pin is on the same net as the board's TX pad. Wire-only, like the I2C/SPI routing (buildNets). */
export function buildUartLinks(
  project: TcsProject,
  boardId: string,
  gpio: number,
  custom: { boards?: BoardDefinition[]; components?: ComponentDefinition[] } = {}
): UartLink[] {
  const board = project.boards.find((b) => b.id === boardId);
  if (!board) return [];
  const def = getBoardDefinition(board.boardKind, custom.boards ?? [], board.revision);
  const pad = def.pins.find((p) => p.gpioNumber === gpio);
  if (!pad) return [];
  const net = buildNets(project);
  const padNet = net(boardId, pad.id);
  const out: UartLink[] = [];
  for (const comp of project.components) {
    if (comp.id === boardId) continue;
    let rx: { id: string } | undefined;
    try {
      rx = getComponentDefinition(comp.kind, custom.components ?? []).pins.find((p) => p.type === 'uart_rx');
    } catch {
      continue; // an unknown kind is not a UART part; the canvas reports it elsewhere
    }
    if (!rx) continue;
    if (net(comp.id, rx.id) !== padNet) continue;
    out.push({ boardId, boardPin: pad.id, gpio, compId: comp.id, compKind: comp.kind, rxPin: rx.id });
  }
  return out;
}

/** Supply floor at which a UART part is treated as powered: the same 1.7 V floor the I2C layer uses for a module's VDD.
    The per-module minimum (MAX485 wants 4.75 V, the NEO-6M board 2.7 V) is NOT modelled here: UNVERIFIED per module. */
export const UART_PART_MIN_VDD = 1.7;

/** The pin a UART part takes its supply on, when it has one (modules use VCC, VDD or VIN). */
export function uartSupplyPin(def: ComponentDefinition): string | undefined {
  return ['VCC', 'VDD', 'VIN'].find((p) => def.pins.some((x) => x.id === p));
}

/** True when the part's supply pin reads at least UART_PART_MIN_VDD. A part with no supply pin is never gated on it. */
export function uartPartPowered(def: ComponentDefinition, volts: (pinId: string) => number): boolean {
  const pin = uartSupplyPin(def);
  if (!pin) return true;
  return volts(pin) >= UART_PART_MIN_VDD;
}

/** Most bytes one link may deliver in a single drain (one worker frame). The excess drops and is reported. */
export const UART_LINK_MAX_BYTES_PER_DRAIN = 64 * 1024;
/** Most bytes a part's inbox holds. The oldest drop first (a console stream is read forward) and the loss is counted. */
export const UART_PART_INBOX_MAX_BYTES = 64 * 1024;
/** Most pad edges held between drains (edges of a frame that has not finished yet). Over it the pending stream is dropped
    whole and counted: a decode restarted on a misaligned stream would invent bytes, so loss is the honest outcome. */
export const UART_PENDING_EDGES_MAX = 1_000_000;
/** Bits in the frame the worker synthesizes and this decodes: 8N1 (uartPad.ts defaults, and what the worker uses). */
const FRAME_BITS_8N1 = 10;

export interface UartDelivery {
  link: UartLink;
  /** The bytes this drain delivered (already cut to the per-drain bound). */
  bytes: number[];
  /** Bytes the per-drain bound cut, 0 when nothing was lost. */
  dropped: number;
  framingErrors: number;
  parityErrors: number;
}

export interface UartInboxView { compKind: string; bytes: number; overflow: number; text: string }

/**
 * Routes one board's console TX pad edges to the UART parts on that pad. Links are rebuilt only when the project
 * object or the pad changes, so calling sync() every step costs a comparison. Bytes a part receives are kept per
 * component (bounded); a part that is unplugged keeps what it already received and stops growing.
 */
/** What one board's routing needs from its runner (a real BoardRunner, or a fake in a test). */
export interface UartPadSource {
  uartPad?(): { gpio: number; baud: number; hz: number } | null;
  takeUartPadEdges?(): UartPadEdge[];
  getDebugSnapshot?(): { cycles: number };
  /** The engine's rx_push hook: feed bytes to the UART whose rx pad is `gpio`. Returns how many it accepted. ABSENT on an engine build
      without the hook: then parts are receive-only and no reply is claimed (docs/notes/uart-part-interface.md section 2). */
  pushUartRx?(gpio: number, baud: number, bytes: Uint8Array): number;
}

export interface UartReplyReport { compId: string; delivered: number; pending: number }
export interface UartPadDrain { gpio: number; baud: number; deliveries: UartDelivery[]; replyPath: 'hook' | 'receive-only'; replies: UartReplyReport[] }
/** Most reply bytes one part may have waiting for the engine. Past it the part's own take() is not called and its queue is its loss. */
export const UART_PART_OUTBOX_MAX_BYTES = 64 * 1024;

/**
 * One board's turn: sync the links for its pad, take the edges the runner collected, decode and deliver them.
 * Null when the board has no console pad configured (nothing to route). Edges are taken even when no part is wired,
 * so the runner's queue cannot grow behind a pad nobody listens on.
 */
export function drainBoardPad(router: UartPadRouter, project: TcsProject, boardId: string, runner: UartPadSource): UartPadDrain | null {
  const pad = runner.uartPad?.();
  if (!pad) return null;
  router.sync(project, boardId, pad.gpio);
  const edges = runner.takeUartPadEdges?.() ?? [];
  const now = runner.getDebugSnapshot?.()?.cycles;
  const deliveries = edges.length ? router.drain(boardId, edges, pad.hz, pad.baud, now) : [];
  const push = typeof runner.pushUartRx === 'function' ? (g: number, b: number, bytes: Uint8Array) => runner.pushUartRx!(g, b, bytes) : undefined;
  const replies = router.collectReplies(boardId, now ?? 0, pad.hz, pad.baud, pad.gpio, push);
  return { gpio: pad.gpio, baud: pad.baud, deliveries, replyPath: push ? 'hook' : 'receive-only', replies };
}

/** Last edge after which the line is idle high for at least `gap` cycles: the only safe place to cut the stream. */
function lastIdleIndex(edges: UartPadEdge[], gap: number, nowCycle?: number): number {
  for (let k = edges.length - 1; k >= 0; k--) {
    if (edges[k].level !== 1) continue;
    const next = edges[k + 1];
    const after = next ? next.cycle - edges[k].cycle : nowCycle === undefined ? Infinity : nowCycle - edges[k].cycle;
    if (after >= gap) return k;
  }
  return -1;
}

interface ReplyState { mode: 'hook' | 'receive-only'; delivered: number; cut: number; truncated: number; handed: number; refused: number; faulted: number; rxDropped: number; otherBoard: number }
/** A number a part reports (queued, lost): a part that throws or answers nonsense counts as 0, it never takes the engine down. */
const safeCount = (f: () => number | undefined): number => { try { const v = f(); return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0; } catch { return 0; } };
const blankReplyState = (): ReplyState => ({ mode: 'receive-only', delivered: 0, cut: 0, truncated: 0, handed: 0, refused: 0, faulted: 0, rxDropped: 0, otherBoard: 0 });
/** Most bytes one part is handed per step on the record path. The rest is counted as dropped: a flooding firmware cannot stall a step. */
export const UART_PART_RECEIVE_STEP_MAX_BYTES = 16 * 1024;

export class UartPadRouter {
  private links = new Map<string, UartLink[]>(); // keyed `${boardId}:${gpio}`
  private synced = new Map<string, { project: TcsProject; gpio: number }>();
  private lastKey = new Map<string, string>(); // boardId -> the key of its most recent sync
  private boxes = new Map<string, { kind: string; data: number[]; overflow: number }>();
  /** Pad edges of a frame that has not finished yet, per board: a frame can straddle two drains, and decoding half of one
      invents bytes. Only the part of the stream that has reached an idle-high gap is decoded. */
  private streams = new Map<string, { edges: UartPadEdge[]; dropped: number }>();
  private models = new Map<string, UartPartModel>();
  private outbox = new Map<string, { baud: number; bytes: number[] }[]>();
  private carriedLost = new Map<string, number>(); // loss a part reported before a power-off cut deleted its model
  private replyState = new Map<string, ReplyState>();
  private quarantined = new Set<string>(); // parts whose model threw: not driven again until their next power-on
  private recCtx = new Map<string, UartPartContext>(); // the part's context on the record path; baud follows the latest record
  private recProject: TcsProject | null = null;

  constructor(private readonly opts: { powered?: (compId: string) => boolean; pinVolts?: (compId: string, pinId: string) => number | undefined } = {}) {}

  /** Rebuild this board's links for the given pad when the project or the pad changed. Returns the current links. */
  sync(project: TcsProject, boardId: string, gpio: number): UartLink[] { return this.syncGpio(project, boardId, gpio); }

  /** Links of one pad, rebuilt when the project changed; cached per (board, pad) so alternating pads do not thrash. */
  syncGpio(project: TcsProject, boardId: string, gpio: number): UartLink[] {
    const key = `${boardId}:${gpio}`;
    const k = this.synced.get(key);
    if (k && k.project === project) return this.links.get(key) ?? [];
    const links = buildUartLinks(project, boardId, gpio);
    this.synced.set(key, { project, gpio });
    this.links.set(key, links);
    this.lastKey.set(boardId, key);
    return links;
  }

  linksFor(boardId: string): UartLink[] { return this.links.get(this.lastKey.get(boardId) ?? '') ?? []; }

  /** The powered parts on one pad (the record path decides per record what each gets). */
  liveLinks(project: TcsProject, boardId: string, gpio: number): UartLink[] {
    const links = this.syncGpio(project, boardId, gpio);
    return this.opts.powered ? links.filter((l) => this.opts.powered!(l.compId)) : links;
  }

  /** Deliver already-decoded bytes (the record path: the engine decoded them) to the live parts on one pad. */
  deliverBytes(project: TcsProject, boardId: string, gpio: number, bytes: number[]): UartLink[] {
    const links = this.syncGpio(project, boardId, gpio);
    const live = this.opts.powered ? links.filter((l) => this.opts.powered!(l.compId)) : links;
    for (const link of live) this.push(link, bytes);
    return live;
  }

  /**
   * Decode one drain's TX pad edges and deliver the bytes to the parts on that pad. Loss is returned, never hidden.
   * `nowCycle` is the emulator's cycle at this drain: with it, a frame at the end of the buffer is only decoded once the
   * line has idled high for a whole frame (so a frame split across two drains is decoded once, not twice). Without it
   * the buffer end is taken as idle, which is right for a complete batch of edges (tests, a replay).
   */
  drain(boardId: string, edges: UartPadEdge[], hz: number, baud: number, nowCycle?: number): UartDelivery[] {
    const links = this.linksFor(boardId);
    if (!links.length) return [];
    if (!Number.isFinite(hz) || hz <= 0 || !Number.isFinite(baud) || baud <= 0) return [];
    const live = this.opts.powered ? links.filter((l) => this.opts.powered!(l.compId)) : links;
    if (!live.length) return [];
    const stream = this.stream(boardId);
    for (const e of edges) stream.edges.push(e);
    if (stream.edges.length > UART_PENDING_EDGES_MAX) {
      stream.dropped += stream.edges.length; // a restarted decode would invent bytes: drop the pending stream instead
      stream.edges = [];
      return [];
    }
    const bit = Math.round(hz / baud);
    if (!(bit > 0)) return [];
    const cut = lastIdleIndex(stream.edges, bit * FRAME_BITS_8N1, nowCycle);
    if (cut < 0) return [];
    const prefix = stream.edges.slice(0, cut + 1);
    stream.edges = stream.edges.slice(cut + 1);
    const d = decodeUartEdges(prefix, baud, { hz });
    if (!d.bytes.length && !d.framingErrors && !d.parityErrors) return [];
    const bytes = d.bytes.length > UART_LINK_MAX_BYTES_PER_DRAIN ? d.bytes.slice(0, UART_LINK_MAX_BYTES_PER_DRAIN) : d.bytes;
    const dropped = d.bytes.length - bytes.length;
    const out: UartDelivery[] = [];
    const lastByteCycle = prefix[prefix.length - 1]?.cycle ?? nowCycle ?? 0;
    for (const link of live) {
      this.push(link, bytes);
      this.model(link, hz, baud)?.receive(Uint8Array.from(bytes), lastByteCycle, { compId: link.compId, boardId, refHz: hz, baud, gpio: link.gpio });
      out.push({ link, bytes, dropped, framingErrors: d.framingErrors, parityErrors: d.parityErrors });
    }
    return out;
  }

  private propsOf(link: UartLink): Record<string, unknown> {
    const comp = this.synced.get(this.lastKey.get(link.boardId) ?? '')?.project.components.find((c) => c.id === link.compId);
    return (comp?.props ?? {}) as Record<string, unknown>;
  }

  private model(link: UartLink, hz: number, baud: number): UartPartModel | undefined {
    let m = this.models.get(link.compId);
    if (m) return m;
    const make = uartPartFactory(link.compKind);
    if (!make) return undefined;
    m = make({ compId: link.compId, boardId: link.boardId, refHz: hz, baud, gpio: link.gpio, props: () => this.propsOf(link), pinVolts: this.opts.pinVolts ? (pinId) => this.opts.pinVolts!(link.compId, pinId) : undefined });
    this.models.set(link.compId, m);
    return m;
  }

  /**
   * After a drain: ask each powered part with a model what it wants to send, and carry it to the engine. With no hook (`push`
   * undefined) the part is receive-only: take() is NOT called and nothing is claimed delivered. With the hook, only the count the
   * engine accepted is delivered; the rest waits in the part's outbox (bounded) for the next step.
   */
  /** Power lost: what the part still held (its outbox here, its own queue) is cut and counted, its loss is carried over, and the
      model is dropped so a power-on starts it fresh. */
  private cutPart(compId: string): void {
    const box = this.outbox.get(compId);
    const gone = this.models.get(compId);
    const cutBytes = (box ?? []).reduce((n, s) => n + s.bytes.length, 0) + safeCount(() => gone?.queued?.());
    if (cutBytes) { const st = this.replyState.get(compId); if (st) st.cut += cutBytes; }
    if (gone) this.carriedLost.set(compId, (this.carriedLost.get(compId) ?? 0) + safeCount(() => gone.lost()));
    this.outbox.delete(compId); this.models.delete(compId); this.recCtx.delete(compId); this.quarantined.delete(compId);
  }

  collectReplies(boardId: string, nowCycle: number, hz: number, baud: number, gpio: number, push?: (gpio: number, baud: number, bytes: Uint8Array) => number): UartReplyReport[] {
    const links = this.linksFor(boardId);
    const live = this.opts.powered ? links.filter((l) => this.opts.powered!(l.compId)) : links;
    const out: UartReplyReport[] = [];
    // A part that lost power mid-sentence stops where it is: what it had queued is cut (counted), and the model is dropped so a
    // power-on starts it fresh. What the engine already took stays taken: a half sentence on the wire is what a real brown-out does.
    for (const link of links) {
      if (live.includes(link)) continue;
      this.cutPart(link.compId);
    }
    for (const link of live) {
      const st = this.replyState.get(link.compId) ?? blankReplyState();
      this.replyState.set(link.compId, st);
      st.mode = push ? 'hook' : 'receive-only';
      const m = this.model(link, hz, baud);
      if (!m || !push) continue;
      const box = this.outbox.get(link.compId) ?? [];
      this.outbox.set(link.compId, box);
      const queued = () => box.reduce((n, s) => n + s.bytes.length, 0);
      const room = UART_PART_OUTBOX_MAX_BYTES - queued();
      if (room > 0) {
        const t = m.take(nowCycle, room);
        if (t && t.bytes.length) {
          if (t.bytes.length > room) st.truncated += t.bytes.length - room; // a part that returns more than it was allowed: the excess is dropped and counted
          box.push({ baud: t.baud, bytes: Array.from(t.bytes.length > room ? t.bytes.subarray(0, room) : t.bytes) });
        }
      }
      while (box.length) {
        const seg = box[0];
        const n = Math.max(0, Math.min(seg.bytes.length, Math.floor(push(gpio, seg.baud, Uint8Array.from(seg.bytes)))));
        st.delivered += n;
        seg.bytes = seg.bytes.slice(n);
        if (seg.bytes.length) break;
        box.shift();
      }
      out.push({ compId: link.compId, delivered: st.delivered, pending: queued() });
    }
    return out;
  }

  /**
   * The record path's drive of the part models (contract docs/notes/uart-records-to-part-model-contract.md). Per step: receive() once per
   * part that has bytes (record order, record cycle and baud), then take() once for EVERY live part (with or without records: a GPS talks
   * unprompted), and what take returns goes out through `send` (SimulationEngine.partUartTx) at the baud take() returned. `send` returning
   * true means handed to the engine, NOT delivered: delivery is counted only from the engine's own result event, so `delivered` stays 0
   * here. A refused send is counted and not retried. A part that lost power is cut, as on the console-edge path. Times are ref ticks.
   */
  driveRecordParts(
    project: TcsProject, boardId: string, nowCycle: number, hz: number,
    parts: { compId: string; kind: string; gpio: number; baud: number; attached: boolean; targetBoards: string[] }[],
    deliveries: UartRecordDelivery[],
    send: (compId: string, bytes: number[], baud: number) => boolean,
    report: (compId: string, kind: 'fault' | 'rxcap' | 'otherboard', detail: string) => void = () => {},
    boardLive: (boardId: string) => boolean = () => true,
  ): void {
    this.recProject = project;
    // Ownership is re-derived every pass: a part whose owner board is gone, or whose wiring no longer reaches that board (rewired at
    // runtime), is released (held bytes counted as cut, loss carried) so the board that now drives it takes it over with a fresh model.
    for (const part of parts) {
      const owner = this.recCtx.get(part.compId)?.boardId;
      if (owner === undefined) continue;
      if (!boardLive(owner) || !(part.targetBoards.includes(owner) || this.reaches(project, owner, part.compId))) this.cutPart(part.compId);
    }
    const byComp = new Map(deliveries.map((d) => [d.link.compId, d]));
    const stateOf = (id: string) => { let st = this.replyState.get(id); if (!st) { st = blankReplyState(); this.replyState.set(id, st); } return st; };
    // A model that throws is quarantined: its loss is kept, the model is dropped, and it is not driven again until it is powered on
    // after a power-off (cutPart clears the quarantine). It cannot throw out of the engine step, and it cannot throw every step.
    const fault = (compId: string, site: string, err: unknown) => {
      const st = stateOf(compId); st.faulted++;
      const gone = this.models.get(compId);
      if (gone) this.carriedLost.set(compId, (this.carriedLost.get(compId) ?? 0) + safeCount(() => gone.lost())); // a model that cannot report its loss counts 0
      this.models.delete(compId); this.recCtx.delete(compId); this.quarantined.add(compId);
      report(compId, 'fault', `${compId} threw in ${site}: ${String((err as Error)?.message ?? err).slice(0, 160)}. The part is stopped until it is powered on again; the simulation went on.`);
    };
    const live: { compId: string; model: UartPartModel }[] = [];
    for (const part of parts) {
      const d = byComp.get(part.compId);
      const owner = this.recCtx.get(part.compId)?.boardId;
      if (owner !== undefined && owner !== boardId) { // a part is driven by one board only: its clock is that board's
        if (d) { const st = stateOf(part.compId); const first = st.otherBoard === 0; st.otherBoard += d.bytes.length; if (first) report(part.compId, 'otherboard', `${part.compId} is driven by ${owner}; bytes from ${boardId} are not given to it (two engines, two clocks).`); }
        continue;
      }
      if (!d && !part.attached && !this.models.has(part.compId)) continue;
      if (this.opts.powered && !this.opts.powered(part.compId)) { this.cutPart(part.compId); continue; }
      if (this.quarantined.has(part.compId)) continue;
      const make = uartPartFactory(part.kind);
      if (!make) continue;
      let ctx = this.recCtx.get(part.compId);
      if (!ctx) { ctx = { compId: part.compId, boardId, refHz: hz, baud: d?.bauds[d.bauds.length - 1] ?? part.baud, gpio: part.gpio, props: () => this.propsById(part.compId), pinVolts: this.opts.pinVolts ? (pinId) => this.opts.pinVolts!(part.compId, pinId) : undefined }; this.recCtx.set(part.compId, ctx); }
      ctx.refHz = hz; if (part.gpio >= 0) ctx.gpio = part.gpio; // the context is one shared object: refreshed every step
      let model = this.models.get(part.compId);
      if (!model) {
        try { model = make(ctx); } catch (err) { fault(part.compId, 'its factory', err); continue; }
        this.models.set(part.compId, model);
      }
      if (d) {
        ctx.baud = d.bauds[d.bauds.length - 1] ?? ctx.baud;
        let bytes = d.bytes;
        if (bytes.length > UART_PART_RECEIVE_STEP_MAX_BYTES) {
          const st = stateOf(part.compId); st.rxDropped += bytes.length - UART_PART_RECEIVE_STEP_MAX_BYTES;
          report(part.compId, 'rxcap', `${part.compId} was sent ${bytes.length} bytes in one step: the first ${UART_PART_RECEIVE_STEP_MAX_BYTES} reached the part, the rest was dropped (${st.rxDropped} so far).`);
          bytes = bytes.slice(0, UART_PART_RECEIVE_STEP_MAX_BYTES);
        }
        try { model.receive(Uint8Array.from(bytes), d.lastCycle, ctx); } catch (err) { fault(part.compId, 'receive', err); continue; }
      }
      live.push({ compId: part.compId, model });
    }
    for (const { compId, model } of live) { // every receive of the step is done: take never runs inside one
      const st = stateOf(compId);
      let t: ReturnType<UartPartModel['take']>;
      try { t = model.take(nowCycle, UART_RX_PUSH_MAX_BYTES); } catch (err) { fault(compId, 'take', err); continue; }
      if (!t || !t.bytes || !t.bytes.length) continue;
      let bytes = t.bytes;
      if (bytes.length > UART_RX_PUSH_MAX_BYTES) { st.truncated += bytes.length - UART_RX_PUSH_MAX_BYTES; bytes = bytes.subarray(0, UART_RX_PUSH_MAX_BYTES); }
      if (!(t.baud > 0) || !Number.isFinite(t.baud)) { st.refused += bytes.length; continue; } // a part that names no baud has nothing to send at
      if (send(compId, Array.from(bytes), t.baud)) { st.handed += bytes.length; st.mode = 'hook'; } else st.refused += bytes.length;
    }
  }

  private reachCache: { project: TcsProject; wires: unknown; components: unknown; map: Map<string, boolean> } | null = null;
  /** Does the CURRENT project still wire this part's RX to a pad this board's links used? Recomputed from the project (cached per
      project, its wires array and its components array), not read from links built earlier: an idle firmware re-syncs nothing, and an
      unrelated edit must not release a part that is still wired. Only a positive "no wire on any pad this board used" releases it. */
  private reaches(project: TcsProject, boardId: string, compId: string): boolean {
    if (!this.reachCache || this.reachCache.project !== project || this.reachCache.wires !== project.wires || this.reachCache.components !== project.components) this.reachCache = { project, wires: project.wires, components: project.components, map: new Map() };
    const key = `${boardId}:${compId}`; const hit = this.reachCache.map.get(key);
    if (hit !== undefined) return hit;
    let found = false;
    for (const [k, v] of this.synced) if (k.startsWith(`${boardId}:`) && buildUartLinks(project, boardId, v.gpio).some((l) => l.compId === compId)) { found = true; break; }
    this.reachCache.map.set(key, found); return found;
  }

  private propsById(compId: string): Record<string, unknown> {
    const comp = (this.recProject ?? this.synced.values().next().value?.project)?.components.find((c: { id: string }) => c.id === compId);
    return (comp?.props ?? {}) as Record<string, unknown>;
  }

  /** Reply path state for one part: which mode it ran in last, bytes the engine accepted, bytes waiting, loss the part reports. */
  replyStats(compId: string): { mode: 'hook' | 'receive-only'; delivered: number; pending: number; lost: number; cut: number; truncated: number; handed: number; refused: number; faulted: number; rxDropped: number; otherBoard: number } {
    const st = this.replyState.get(compId);
    const pending = (this.outbox.get(compId) ?? []).reduce((n, s) => n + s.bytes.length, 0);
    return { mode: st?.mode ?? 'receive-only', delivered: st?.delivered ?? 0, pending, lost: (this.carriedLost.get(compId) ?? 0) + safeCount(() => this.models.get(compId)?.lost()), cut: st?.cut ?? 0, truncated: st?.truncated ?? 0, handed: st?.handed ?? 0, refused: st?.refused ?? 0, faulted: st?.faulted ?? 0, rxDropped: st?.rxDropped ?? 0, otherBoard: st?.otherBoard ?? 0 };
  }

  private stream(boardId: string): { edges: UartPadEdge[]; dropped: number } {
    let s = this.streams.get(boardId);
    if (!s) { s = { edges: [], dropped: 0 }; this.streams.set(boardId, s); }
    return s;
  }

  /** Pad edges held for a frame that has not finished yet, and how many were dropped for exceeding the bound. */
  pending(boardId: string): { edges: number; dropped: number } {
    const s = this.streams.get(boardId);
    return { edges: s?.edges.length ?? 0, dropped: s?.dropped ?? 0 };
  }

  /** Put bytes into one part's inbox (bounded: the oldest are dropped and counted in overflow). One call per drain. */
  deliverTo(link: UartLink, bytes: number[]): void { this.push(link, bytes); }

  private push(link: UartLink, bytes: number[]): void {
    let box = this.boxes.get(link.compId);
    if (!box) { box = { kind: link.compKind, data: [], overflow: 0 }; this.boxes.set(link.compId, box); }
    box.data = box.data.concat(bytes); // concat, not spread: one drain can carry 64k bytes
    const over = box.data.length - UART_PART_INBOX_MAX_BYTES;
    if (over > 0) { box.data = box.data.slice(over); box.overflow += over; }
  }

  /** What a part has received so far, without draining it. Undefined until the part is first on a pad that sent bytes. */
  inbox(compId: string): UartInboxView | undefined {
    const box = this.boxes.get(compId);
    if (!box) return undefined;
    return { compKind: box.kind, bytes: box.data.length, overflow: box.overflow, text: new TextDecoder().decode(Uint8Array.from(box.data)) };
  }

  /** Take the bytes a part has received, clearing its inbox. */
  take(compId: string): number[] {
    const box = this.boxes.get(compId);
    if (!box) return [];
    const out = box.data;
    box.data = [];
    return out;
  }

  clear(): void { this.reachCache = null; this.models.clear(); this.recCtx.clear(); this.carriedLost.clear(); this.outbox.clear(); this.replyState.clear(); this.links.clear(); this.synced.clear(); this.lastKey.clear(); this.boxes.clear(); this.streams.clear(); }
}

/** The bauds a part is documented to run at: its `baud` prop when it has one, else the numbers in its catalog `Baud`
    spec ("9600 bps", "9600 / 38400"). Null = the catalog states none, so no baud claim is made for that part. */
export function uartPartBauds(project: TcsProject, compId: string, custom: { components?: ComponentDefinition[] } = {}): number[] | null {
  const comp = project.components.find((c) => c.id === compId);
  if (!comp) return null;
  const p = (comp.props as Record<string, unknown> | undefined)?.baud;
  if (typeof p === 'number' && Number.isFinite(p) && p > 0) return [p];
  try {
    const spec = getComponentDefinition(comp.kind, custom.components ?? []).specs?.Baud;
    if (typeof spec !== 'string') return null;
    if (/autobaud/i.test(spec)) return null; // an autobauding part has no exact baud: its range (uartPartBaudRange) governs
    const nums = (spec.match(/\d+/g) ?? []).map(Number).filter((n) => n > 0);
    return nums.length ? nums : null;
  } catch { return null; }
}

/** The autobauding range [low, high] a part's catalog Baud field declares (for example SIM800L: 1200-115200 bps, the
    factory default per SIM800 Hardware Design V1.09 section 2.1), or null when the part has a fixed baud or none. An
    autobauding module locks onto the host's baud, so ANY baud inside the range matches, not only the endpoints. */
export function uartPartBaudRange(project: TcsProject, compId: string, custom: { components?: ComponentDefinition[] } = {}): [number, number] | null {
  const comp = project.components.find((c) => c.id === compId);
  if (!comp) return null;
  try {
    const spec = getComponentDefinition(comp.kind, custom.components ?? []).specs?.Baud;
    if (typeof spec !== 'string' || !/autobaud/i.test(spec)) return null;
    const m = spec.match(/(\d+)\s*-\s*(\d+)/);
    if (!m) return null;
    const lo = Number(m[1]); const hi = Number(m[2]);
    return lo > 0 && hi >= lo ? [lo, hi] : null;
  } catch { return null; }
}

/** The engine's own tolerance for a baud match (UartRoute.matches_baud): 3 percent. */
export const baudMatches = (actual: number, wanted: number): boolean => actual > 0 && Math.abs(actual - wanted) * 100 <= wanted * 3;

/** One part's side of the record path: the bytes it received, the baud(s) they were sent at, the UART port. */
export interface UartRecordDelivery { link: UartLink; bytes: number[]; bauds: number[]; port: number; /** Cycle (ref ticks) of the last record delivered to this part. */ lastCycle: number }
/** Bytes a part did NOT get because the firmware sent at a baud the part does not run at (or none was configured). */
export interface UartRecordRefusal { link: UartLink; count: number; sent: number[]; expected: number[] }
export interface UartRecordRouting {
  records: number;
  /** Records whose TX went to no pad at all (the firmware's UART is routed nowhere). Visible, never silent. */
  noPad: number;
  deliveries: UartRecordDelivery[];
  /** Firmware baud differs from the part's: the bytes are not delivered (a real UART would read garbage or framing errors). */
  mismatches: UartRecordRefusal[];
  /** The UART had no baud configured when it wrote: nothing to compare, nothing delivered. */
  unconfigured: UartRecordRefusal[];
}

/**
 * Route engine UART TX records (patch 0007) to the parts on the recorded pads. This is the record-path counterpart of
 * the edge-decoding drain(): the engine already decoded the byte, the baud and the pads, so no framing happens here.
 * A record transmitting on several pads (GPIO matrix fan-out) reaches the parts on every one of those nets, like a
 * real shared line. A part with a known baud only receives bytes sent within 3 percent of it. Bytes are grouped per
 * part and put into its inbox once, so a 64k drain is linear.
 */
export function routeUartTxRecords(
  router: UartPadRouter,
  project: TcsProject,
  boardId: string,
  records: UartTxRecord[],
  opts: { partBauds?: (compId: string) => number[] | null; partBaudRange?: (compId: string) => [number, number] | null } = {},
): UartRecordRouting {
  let noPad = 0;
  const byComp = new Map<string, UartRecordDelivery>();
  const miss = new Map<string, UartRecordRefusal>();
  const unconf = new Map<string, UartRecordRefusal>();
  const bump = (m: Map<string, UartRecordRefusal>, link: UartLink, sent: number, expected: number[]) => {
    let r = m.get(link.compId);
    if (!r) { r = { link, count: 0, sent: [], expected }; m.set(link.compId, r); }
    r.count++;
    if (!r.sent.includes(sent)) r.sent.push(sent);
  };
  for (const r of records) {
    const gpios = recordTxGpios(r);
    if (!gpios.length) { noPad++; continue; }
    for (const gpio of gpios) {
      for (const link of router.liveLinks(project, boardId, gpio)) {
        if (r.baud === 0) { bump(unconf, link, 0, []); continue; }
        const range = opts.partBaudRange?.(link.compId) ?? null;
        const want = opts.partBauds?.(link.compId) ?? null;
        if (range ? !(r.baud >= range[0] && r.baud <= range[1]) : want && !want.some((w) => baudMatches(r.baud, w))) { bump(miss, link, r.baud, range ?? want ?? []); continue; }
        let d = byComp.get(link.compId);
        if (!d) { d = { link, bytes: [], bauds: [], port: r.port, lastCycle: r.cycle }; byComp.set(link.compId, d); }
        d.bytes.push(r.byte); d.lastCycle = r.cycle;
        if (!d.bauds.includes(r.baud)) d.bauds.push(r.baud);
      }
    }
  }
  for (const d of byComp.values()) router.deliverTo(d.link, d.bytes);
  return { records: records.length, noPad, deliveries: [...byComp.values()], mismatches: [...miss.values()], unconfigured: [...unconf.values()] };
}

/** A board pad a part's TX pin drives: the entry points for the part's own answer back to the firmware (patch 0007). */
export interface UartTxTarget { boardId: string; boardPin: string; gpio: number }

/** Every board pad sharing a net with the part's TX pin (usually one; a shared line can fan out). */
export function partUartTxTargets(
  project: TcsProject,
  compId: string,
  custom: { boards?: BoardDefinition[]; components?: ComponentDefinition[] } = {}
): UartTxTarget[] {
  const comp = project.components.find((c) => c.id === compId);
  if (!comp) return [];
  let def: ComponentDefinition;
  try {
    def = getComponentDefinition(comp.kind, custom.components ?? []);
  } catch {
    return []; // an unknown kind is not a UART part; the canvas reports it elsewhere
  }
  const txPin = def.pins.find((p) => p.type === 'uart_tx');
  if (!txPin) return [];
  const net = buildNets(project);
  const partNet = net(compId, txPin.id);
  const out: UartTxTarget[] = [];
  for (const board of project.boards) {
    const bdef = getBoardDefinition(board.boardKind, custom.boards ?? [], board.revision);
    for (const pin of bdef.pins) {
      if (pin.gpioNumber === undefined) continue;
      if (net(board.id, pin.id) === partNet) out.push({ boardId: board.id, boardPin: pin.id, gpio: pin.gpioNumber });
    }
  }
  return out;
}
