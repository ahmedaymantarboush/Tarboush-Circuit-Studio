import { DARK_INK, DARK_INK_MUTED, isLightBody, partCardInk } from '../canvas/boardInk';
import { probeReading } from '../simulation/probeReading';
import { BB_PITCH, canonicalBreadboardWires, isBreadboardKind } from '../parts/breadboardStrips';
import { BreadboardArt } from './BreadboardArt';
import { BoardOverlapNotice } from './BoardOverlapNotice';
import { boardWidthOverlaps } from './boardOverlap';
import { pinLabelStyle } from '../canvas/pinLabel';
import { CANVAS_BAR_Z } from '../canvas/overlayZ';
import { boardCardWidth } from '../canvas/boardWidth';
import { insertWaypoint, removeWaypoint, snapPoint, wireHandles, wirePathD, type Pt } from '../canvas/wireRoute';
import { legacyPinLocal, localToWorld } from '../parts/partSchema';
import { renderSdkArt, resolveCompDef } from '../parts/sdkRender';
import { pinchView, zoomAt, type PinchStart, type View } from '../canvas/viewTransform';
import { getRealisticArt, type SymbolStyle } from './PartArt';
import { BrandLogo } from './BrandLogo';
import { PinPickerPanel, pinPanelBox, pinPickerHint, pinPickerLabel } from './PinPickerPanel';
import { CameraPreview } from './CameraPreview';
import { HostMicPanel } from './HostMicPanel';
import { HostSpeakerPanel } from './HostSpeakerPanel';
import { OledScreen } from './OledScreen';
import { WireValueChips, wireChipsFor } from './WireValueChips';
import { SchematicSymbol, symbolDrawsOwnLabel } from './SchematicSymbol';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BookOpen,
  Copy,
  Edit3,
  Eye,
  FileCode2,
  Grid,
  List,
  Maximize2,
  Plus,
  Redo2,
  RotateCw,
  ShieldCheck,
  Sliders,
  Trash2,
  Undo2,
  Upload,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  BoardDefinition,
  CircuitTelemetry,
  ComponentDefinition,
  PinDef,
  TcsBoard,
  TcsComponent,
  TcsProject,
  TcsWire,
} from '../types/circuit';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import { getComponentDefinition } from '../catalog/componentCatalog';
import type { PeripheralVisualState } from '../simulation/simulationEngine';
import { boardCpuLabelMhz } from '../simulation/guestClock';
import { makeEB } from '../services/editorBarStrings';

interface Props {
  project: TcsProject;
  telemetry: CircuitTelemetry;
  peripheralState: PeripheralVisualState;
  customBoards: BoardDefinition[];
  customComponents: ComponentDefinition[];
  selectedNodeId: string | null;
  selectedWireId: string | null;
  isRunning: boolean;
  isMobile?: boolean;
  lang?: string;
  activeWireColor?: string;
  showElectricalOverlay?: boolean;
  snapToGrid?: boolean;
  symbolStyle?: SymbolStyle;
  onChangeSymbolStyle?: (s: SymbolStyle) => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onChangeWireColor?: (color: string) => void;
  onRecolorSelectedWire?: (wireId: string, color: string) => void;
  onToggleElectricalOverlay?: () => void;
  onToggleSnapToGrid?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  onOpenPicker?: () => void;
  onOpenVerify?: () => void;
  onOpenScope?: () => void;
  onOpenInspector?: () => void;
  onSelectNode: (id: string | null) => void;
  /** Called once when a part/board drag really starts (after the first move), so undo can treat the drag as one step. */
  onBeginGesture?: () => void;
  onSelectWire: (id: string | null) => void;
  onMoveBoard: (boardId: string, x: number, y: number) => void;
  onMoveComponent: (compId: string, x: number, y: number) => void;
  onRotateComponent: (compId: string) => void;
  onDeleteNode: (id: string) => void;
  onDeleteWire: (id: string) => void;
  onAddWire: (wire: TcsWire) => void;
  /** Set the bend points of a wire (undefined or empty = straight S curve). */
  onUpdateWire?: (id: string, waypoints: Pt[] | undefined) => void;
  onUpdateCompProp: (compId: string, key: string, value: any) => void;
  onOpenComponentProps?: (compId: string) => void;
  onOpenBoardOptions?: (boardId: string) => void;
  onDuplicateComp: (compId: string) => void;
  onEditComponent: (kind: string) => void;
  onOpenDatasheet: (query: string, url?: string) => void;
  onOpenHexUpload: (boardId: string) => void;
  onDropFirmwareFile: (boardId: string, file: File) => void;
  onSmartAutoWire: (compId: string) => void;
}

const RESISTOR_COLORS = [
  '#0f172a', // 0 black
  '#78350f', // 1 brown
  '#dc2626', // 2 red
  '#f97316', // 3 orange
  '#eab308', // 4 yellow
  '#22c55e', // 5 green
  '#2563eb', // 6 blue
  '#9333ea', // 7 violet
  '#64748b', // 8 grey
  '#f8fafc', // 9 white
];

function getResistorBands(ohms: number): [string, string, string, string] {
  const val = Math.max(1, Math.round(ohms));
  const str = String(val);
  const d1 = parseInt(str[0] ?? '1', 10);
  const d2 = parseInt(str[1] ?? '0', 10);
  const mult = Math.max(0, Math.min(7, str.length - 2));
  return [
    RESISTOR_COLORS[d1] ?? '#78350f',
    RESISTOR_COLORS[d2] ?? '#0f172a',
    RESISTOR_COLORS[mult] ?? '#78350f',
    '#ca8a04', // gold 5%
  ];
}

export function getPinLocalXY(width: number, height: number, pin: PinDef): { x: number; y: number } {
  return legacyPinLocal(width, height, pin);
}

export function getPinWorldXY(
  nodeX: number,
  nodeY: number,
  width: number,
  height: number,
  pin: PinDef,
  rotationDeg = 0
): { x: number; y: number } {
  return localToWorld(nodeX, nodeY, width, height, legacyPinLocal(width, height, pin), rotationDeg);
}

function pinColor(type: PinDef['type']): string {
  switch (type) {
    case 'vcc':
      return '#ef4444';
    case 'gnd':
      return '#64748b';
    case 'i2c_sda':
    case 'i2c_scl':
      return '#eab308';
    case 'spi_mosi':
    case 'spi_miso':
    case 'spi_sck':
    case 'spi_cs':
      return '#a855f7';
    case 'uart_tx':
    case 'uart_rx':
      return '#06b6d4';
    case 'adc':
      return '#3b82f6';
    case 'pwm':
      return '#ec4899';
    default:
      return '#22c55e';
  }
}

const WIRE_PALETTE = ['#22c55e', '#ef4444', '#64748b', '#3b82f6', '#eab308', '#f97316', '#a855f7', '#06b6d4', '#f8fafc'];

export const CircuitCanvas: React.FC<Props> = ({
  lang,
  project,
  telemetry,
  peripheralState,
  customBoards,
  customComponents,
  selectedNodeId,
  selectedWireId,
  isMobile = false,
  activeWireColor,
  showElectricalOverlay = true,
  snapToGrid = true,
  canUndo = false,
  canRedo = false,
  onChangeWireColor,
  onRecolorSelectedWire,
  onToggleElectricalOverlay,
  onToggleSnapToGrid,
  onUndo,
  onRedo,
  onOpenPicker,
  onOpenVerify,
  onOpenScope,
  onOpenInspector,
  onSelectNode,
  onBeginGesture,
  onSelectWire,
  onMoveBoard,
  onMoveComponent,
  onRotateComponent,
  onDeleteNode,
  onDeleteWire,
  onAddWire,
  onUpdateWire,
  onUpdateCompProp,
  onOpenComponentProps,
  onOpenBoardOptions,
  symbolStyle = 'realistic',
  onChangeSymbolStyle,
  onDuplicateComp,
  onEditComponent,
  onOpenDatasheet,
  onOpenHexUpload,
  onDropFirmwareFile,
  onSmartAutoWire,
}) => {
  const t = makeEB(lang);
  const containerRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 24, y: 20 });
  const [wiringFrom, setWiringFrom] = useState<{ nodeId: string; pinId: string; x: number; y: number; color: string; signalType: TcsWire['signalType'] } | null>(null);
  const [cursorWorld, setCursorWorld] = useState({ x: 0, y: 0 });
  const [hoverPin, setHoverPin] = useState<{ label: string; voltage: number; x: number; y: number } | null>(null);
  const [pinPickerOpen, setPinPickerOpen] = useState(false);
  // The pin panel is as tall as the space above the floating bar, taken from the bar's own rect. A reserve written as a constant is
  // wrong as soon as the bar changes height (touch targets, a second row, a wrapped palette) or the viewport flips: measuring it means
  // there is no breakpoint where the two disagree.
  const barRef = useRef<HTMLDivElement | null>(null);
  const [pinPanel, setPinPanel] = useState<{ top: number; maxHeight: number } | null>(null);
  const measurePinPanel = useCallback(() => {
    const root = containerRef.current;
    const bar = barRef.current;
    if (!root || !bar) return;
    const rootRect = root.getBoundingClientRect();
    const barRect = bar.getBoundingClientRect();
    // No layout at all (before mount, or a test without one): leave the panel unconstrained rather than inventing a box.
    if (!rootRect.height && !rootRect.width) {
      setPinPanel(null);
      return;
    }
    // Every other case gets an answer from pinPanelBox, including a bar whose top is above the canvas top: it returns the whole canvas.
    setPinPanel(pinPanelBox(rootRect.top, rootRect.bottom, barRect.top));
  }, []);
  useLayoutEffect(() => {
    if (!pinPickerOpen) {
      setPinPanel(null);
      return;
    }
    measurePinPanel();
    window.addEventListener('resize', measurePinPanel);
    window.addEventListener('orientationchange', measurePinPanel);
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => measurePinPanel());
    if (ro) {
      if (barRef.current) ro.observe(barRef.current);
      if (containerRef.current) ro.observe(containerRef.current);
    }
    return () => {
      window.removeEventListener('resize', measurePinPanel);
      window.removeEventListener('orientationchange', measurePinPanel);
      ro?.disconnect();
    };
  }, [pinPickerOpen, measurePinPanel, isMobile]);
  type DragInfo =
    | { kind: 'pan'; pointerId: number; startX: number; startY: number; origPanX: number; origPanY: number; moved: boolean }
    | { kind: 'wirebend'; wireId: string; index: number | null; p1: Pt; p2: Pt; pointerId: number; startX: number; startY: number; moved: boolean }
    | { kind: 'board' | 'comp'; id: string; pointerId: number; startX: number; startY: number; origX: number; origY: number; moved: boolean };
  const dragRef = useRef<DragInfo | null>(null);
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<PinchStart | null>(null);
  const viewRef = useRef<View>({ zoom: 1, panX: 24, panY: 20 });
  viewRef.current = { zoom, panX: pan.x, panY: pan.y };
  const applyView = (v: View) => {
    setZoom(v.zoom);
    setPan({ x: v.panX, y: v.panY });
  };
  const DRAG_THRESHOLD_PX = 3;

  const fitToView = useCallback(() => {
    const rect = containerRef.current?.getBoundingClientRect();
    const cw = rect?.width && rect.width > 0 ? rect.width : isMobile ? 375 : 800;
    const ch = rect?.height && rect.height > 0 ? rect.height : 460;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const b of project.boards) {
      const def = getBoardDefinition(b.boardKind, customBoards, b.revision);
      minX = Math.min(minX, b.x);
      minY = Math.min(minY, b.y);
      maxX = Math.max(maxX, b.x + boardCardWidth(def));
      maxY = Math.max(maxY, b.y + def.height);
    }
    for (const c of project.components) {
      const def = resolveCompDef(c, getComponentDefinition(c.kind, customComponents));
      minX = Math.min(minX, c.x);
      minY = Math.min(minY, c.y);
      maxX = Math.max(maxX, c.x + def.width);
      maxY = Math.max(maxY, c.y + def.height);
    }
    if (!Number.isFinite(minX)) {
      setZoom(1);
      setPan({ x: 24, y: 20 });
      return;
    }
    const bw = Math.max(120, maxX - minX + 60);
    const bh = Math.max(120, maxY - minY + 90);
    const nextZoom = Number(Math.max(0.35, Math.min(1.25, Math.min(cw / bw, ch / bh))).toFixed(2));
    setZoom(nextZoom);
    setPan({
      x: Math.round((cw - (maxX - minX) * nextZoom) / 2 - minX * nextZoom),
      y: Math.round(Math.max(24, (ch - (maxY - minY) * nextZoom) / 2 - minY * nextZoom)),
    });
  }, [project.boards, project.components, customBoards, customComponents, isMobile]);

  useEffect(() => {
    fitToView();
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let lastW = 0;
    let lastH = 0;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (!r || r.width <= 0 || r.height <= 0) return;
      if (Math.abs(r.width - lastW) > 40 || Math.abs(r.height - lastH) > 40) {
        lastW = r.width;
        lastH = r.height;
        fitToView();
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMobile]);

  const toWorld = (clientX: number, clientY: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left - pan.x) / zoom,
      y: (clientY - rect.top - pan.y) / zoom,
    };
  };

  // Wires drawn: an old breadboard pin id is drawn on the strip it meant (same wire ids, so selection and edits are unchanged)
  const drawWires = useMemo(() => canonicalBreadboardWires(project), [project.wires, project.components]);

  // A saved project can have a part or another board under a card that got wider (see boardOverlap.ts). The notice offers the
  // nudge and never moves anything by itself.
  const widthOverlaps = useMemo(() => boardWidthOverlaps(project), [project]);
  const nudgeWidthOverlaps = useCallback(() => {
    if (!widthOverlaps.length) return;
    onBeginGesture?.();
    for (const o of widthOverlaps) {
      if (o.itemKind === 'part') {
        const c = project.components.find((x) => x.id === o.itemId);
        if (c) onMoveComponent(c.id, Math.round(c.x + o.dx), c.y);
      } else {
        const b = project.boards.find((x) => x.id === o.itemId);
        if (b) onMoveBoard(b.id, Math.round(b.x + o.dx), b.y);
      }
    }
  }, [widthOverlaps, project, onBeginGesture, onMoveComponent, onMoveBoard]);

  // Build quick lookup of all pin world coordinates
  const pinCoords = useMemo(() => {
    const map = new Map<string, { x: number; y: number; pin: PinDef }>();
    for (const b of project.boards) {
      const def = getBoardDefinition(b.boardKind, customBoards, b.revision);
      for (const p of def.pins) {
        const pt = getPinWorldXY(b.x, b.y, boardCardWidth(def), def.height, p, 0);
        map.set(`${b.id}:${p.id}`, { ...pt, pin: p });
      }
    }
    for (const c of project.components) {
      const def = resolveCompDef(c, getComponentDefinition(c.kind, customComponents));
      for (const p of def.pins) {
        const pt = getPinWorldXY(c.x, c.y, def.width, def.height, p, c.rotation ?? 0);
        map.set(`${c.id}:${p.id}`, { ...pt, pin: p });
      }
    }
    return map;
  }, [project.boards, project.components, customBoards, customComponents]);

  // Card rectangles of boards nothing defines: a wire that ends on one is drawn to the card's edge, since the board has no pins to end on.
  const unresolvedBoardRects = useMemo(() => {
    const map = new Map<string, { x: number; y: number; w: number; h: number }>();
    for (const b of project.boards) {
      const def = getBoardDefinition(b.boardKind, customBoards, b.revision);
      if (def.unresolved) map.set(b.id, { x: b.x, y: b.y, w: boardCardWidth(def), h: def.height });
    }
    return map;
  }, [project.boards, customBoards]);

  /** Where the straight line from a card's centre to `toward` leaves the card. Undefined when the node is not an unresolved board. */
  const cardEdgeToward = (nodeId: string, toward: { x: number; y: number }) => {
    const r = unresolvedBoardRects.get(nodeId);
    if (!r) return undefined;
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    const dx = toward.x - cx;
    const dy = toward.y - cy;
    if (dx === 0 && dy === 0) return { x: cx, y: cy };
    const sx = dx === 0 ? Infinity : (r.w / 2) / Math.abs(dx);
    const sy = dy === 0 ? Infinity : (r.h / 2) / Math.abs(dy);
    const k = Math.min(sx, sy);
    return { x: cx + dx * k, y: cy + dy * k };
  };

  // Every pin on the canvas as a list: the equivalent control for the small pin dots (see PinPickerPanel.tsx).
  const pinNodes = useMemo(
    () => [
      ...project.boards.map((b) => {
        const def = getBoardDefinition(b.boardKind, customBoards, b.revision);
        return { id: b.id, label: b.label || def.shortName || def.name, pins: def.pins };
      }),
      ...project.components.map((c) => {
        const def = resolveCompDef(c, getComponentDefinition(c.kind, customComponents));
        return { id: c.id, label: c.label || def.partNumber || def.name, pins: def.pins };
      }),
    ],
    [project.boards, project.components, customBoards, customComponents]
  );
  const pickPinFromList = (nodeId: string, pin: PinDef) => {
    const pt = pinCoords.get(`${nodeId}:${pin.id}`);
    if (pt) connectPin(nodeId, pin, pt.x, pt.y);
  };

  /** Start a wire on a pin, or finish the one in progress. The pin dots and the pin picker list both come through here. */
  const connectPin = (nodeId: string, pin: PinDef, wx: number, wy: number) => {
    if (!wiringFrom) {
      let sig: TcsWire['signalType'] = 'digital';
      if (pin.type === 'vcc') sig = 'power';
      else if (pin.type === 'gnd') sig = 'ground';
      else if (pin.type.startsWith('i2c')) sig = 'i2c';
      else if (pin.type.startsWith('spi')) sig = 'spi';
      else if (pin.type.startsWith('uart')) sig = 'uart';
      else if (pin.type === 'adc') sig = 'analog';
      setWiringFrom({
        nodeId,
        pinId: pin.id,
        x: wx,
        y: wy,
        color: activeWireColor || pinColor(pin.type),
        signalType: sig,
      });
      setCursorWorld({ x: wx, y: wy });
    } else {
      if (wiringFrom.nodeId === nodeId && wiringFrom.pinId === pin.id) {
        setWiringFrom(null);
        return;
      }
      onAddWire({
        id: `wire-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        from: { nodeId: wiringFrom.nodeId, pinId: wiringFrom.pinId },
        to: { nodeId, pinId: pin.id },
        color: wiringFrom.color,
        signalType: wiringFrom.signalType,
      });
      setWiringFrom(null);
    }
  };

  const handlePinClick = (e: React.MouseEvent, nodeId: string, pin: PinDef, wx: number, wy: number) => {
    e.stopPropagation();
    connectPin(nodeId, pin, wx, wy);
  };

  // ---- pointer gestures (mouse, touch and pen share one path) ----
  const containerPoint = (clientX: number, clientY: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    return { x: clientX - (rect?.left ?? 0), y: clientY - (rect?.top ?? 0) };
  };
  const trackPointer = (e: React.PointerEvent) => {
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const twoFingers = () => {
    const [a, b] = [...pointersRef.current.values()];
    const pa = containerPoint(a.x, a.y);
    const pb = containerPoint(b.x, b.y);
    return { dist: Math.hypot(pb.x - pa.x, pb.y - pa.y), midX: (pa.x + pb.x) / 2, midY: (pa.y + pb.y) / 2 };
  };
  const startPinch = () => {
    dragRef.current = null; // a second finger always means "zoom", never "drag the part"
    const t = twoFingers();
    pinchRef.current = { view: viewRef.current, dist: Math.max(10, t.dist), midX: t.midX, midY: t.midY };
  };
  // A finger on a pin is not a drag, but it still counts for pinch-zoom.
  const pinPointerDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    trackPointer(e);
    if (pointersRef.current.size >= 2) startPinch();
  };
  const beginPartDrag = (e: React.PointerEvent, kind: 'board' | 'comp', id: string, origX: number, origY: number) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.stopPropagation();
    trackPointer(e);
    if (pointersRef.current.size >= 2) {
      startPinch();
      return;
    }
    if ((e.nativeEvent as unknown as { __noDrag?: boolean }).__noDrag) return;
    onSelectNode(id);
    onSelectWire(null);
    dragRef.current = { kind, id, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, origX, origY, moved: false };
  };
  // Grab a wire (anywhere on it) or one of its bend handles. Moving it past the threshold adds a bend there, or moves the grabbed bend.
  const beginWireDrag = (e: React.PointerEvent, wireId: string, p1: Pt, p2: Pt, index: number | null) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.stopPropagation();
    trackPointer(e);
    if (pointersRef.current.size >= 2) {
      startPinch();
      return;
    }
    onSelectWire(wireId);
    onSelectNode(null);
    dragRef.current = { kind: 'wirebend', wireId, index, p1, p2, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, moved: false };
  };
  const handlePointerMove = (e: React.PointerEvent) => {
    if (pointersRef.current.has(e.pointerId)) pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinchRef.current && pointersRef.current.size >= 2) {
      const t = twoFingers();
      applyView(pinchView(pinchRef.current, t.dist, t.midX, t.midY));
      return;
    }
    if (wiringFrom) setCursorWorld(toWorld(e.clientX, e.clientY));
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dxPx = e.clientX - d.startX;
    const dyPx = e.clientY - d.startY;
    if (!d.moved) {
      if (Math.hypot(dxPx, dyPx) < DRAG_THRESHOLD_PX) return;
      d.moved = true;
      // keep receiving moves even if the finger/cursor leaves the canvas
      try { containerRef.current?.setPointerCapture?.(e.pointerId); } catch { /* not capturable */ }
      if (d.kind !== 'pan') onBeginGesture?.();
    }
    if (d.kind === 'wirebend') {
      const wire = project.wires.find((w) => w.id === d.wireId);
      if (!wire || !onUpdateWire) return;
      const at = snapPoint(toWorld(e.clientX, e.clientY), snapToGrid);
      const current = wire.waypoints ?? [];
      if (d.index === null) {
        const ins = insertWaypoint(d.p1, d.p2, current, at);
        d.index = ins.index;
        onUpdateWire(d.wireId, ins.waypoints);
        return;
      }
      const next = current.slice();
      next[d.index] = at;
      onUpdateWire(d.wireId, next);
      return;
    }
    if (d.kind === 'pan') {
      setPan({ x: d.origPanX + dxPx, y: d.origPanY + dyPx });
      return;
    }
    const rawX = d.origX + dxPx / zoom;
    const rawY = d.origY + dyPx / zoom;
    const x = snapToGrid ? Math.round(rawX / 10) * 10 : Math.round(rawX);
    const y = snapToGrid ? Math.round(rawY / 10) * 10 : Math.round(rawY);
    if (d.kind === 'board') onMoveBoard(d.id, x, y);
    else onMoveComponent(d.id, x, y);
  };
  const endPointer = (e: React.PointerEvent) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current = null;
    if (dragRef.current?.pointerId === e.pointerId) dragRef.current = null;
    try { containerRef.current?.releasePointerCapture?.(e.pointerId); } catch { /* not captured */ }
  };

  // Wheel needs a non-passive native listener, otherwise the page scrolls while zooming.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const p = containerPoint(e.clientX, e.clientY);
      applyView(zoomAt(viewRef.current, Math.pow(1.0015, -e.deltaY), p.x, p.y));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const zoomByButton = (factor: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    applyView(zoomAt(viewRef.current, factor, (rect?.width ?? 0) / 2, (rect?.height ?? 0) / 2));
  };

  // If the cursor ends up outside the canvas mid-drag (for example the inspector panel opens under it),
  // the canvas stops getting events. Listen on the window for those, and ignore events the canvas already saw.
  const latestHandlers = useRef({ move: handlePointerMove, end: endPointer });
  latestHandlers.current = { move: handlePointerMove, end: endPointer };
  useEffect(() => {
    const outside = (e: PointerEvent) => !containerRef.current?.contains(e.target as Node);
    const onMove = (e: PointerEvent) => { if (outside(e)) latestHandlers.current.move(e as unknown as React.PointerEvent); };
    const onEnd = (e: PointerEvent) => { if (outside(e)) latestHandlers.current.end(e as unknown as React.PointerEvent); };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
    };
  }, []);

  const selectedComp = project.components.find((c) => c.id === selectedNodeId);
  const selectedBoard = project.boards.find((b) => b.id === selectedNodeId);

  return (
    <div
      ref={containerRef}
      // Wiring coordinates are physical: the document is RTL in Arabic, the canvas is not. Without this the floating bar,
      // the rulers and any scroll origin follow the document and the schematic sits on the wrong side of the pane.
      dir="ltr"
      style={{
        flex: 1,
        position: 'relative',
        overflow: 'hidden',
        background:
          'radial-gradient(circle at 1px 1px, var(--canvas-dot) 1px, transparent 0)',
        backgroundSize: `${22 * zoom}px ${22 * zoom}px`,
        backgroundPosition: `${pan.x}px ${pan.y}px`,
        backgroundColor: 'var(--canvas-bg)',
        userSelect: 'none',
        touchAction: 'none',
      }}
      onPointerDown={(e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        trackPointer(e);
        if (pointersRef.current.size >= 2) {
          startPinch();
          return;
        }
        if (e.target !== e.currentTarget) return;
        if (wiringFrom) {
          setWiringFrom(null);
          return;
        }
        onSelectNode(null);
        onSelectWire(null);
        dragRef.current = {
          kind: 'pan',
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          origPanX: pan.x,
          origPanY: pan.y,
          moved: false,
        };
      }}
      onPointerMove={(e) => handlePointerMove(e)}
      onPointerUp={(e) => endPointer(e)}
      onPointerCancel={(e) => endPointer(e)}
    >
      {/* Unified Non-Overlapping Top HUD (Zoom + Selected Action Bar wrap cleanly on narrow canvases) */}
      <div
        style={{
          position: 'absolute',
          top: 8,
          left: 8,
          right: 8,
          zIndex: 20,
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: 6,
          pointerEvents: 'none',
        }}
      >
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', pointerEvents: 'auto' }}>
          <div className="btn-group" style={{ display: 'flex', gap: 3, background: 'color-mix(in srgb, var(--bg-panel) 92%, transparent)', padding: 4, borderRadius: 8, border: '1px solid var(--border)' }}>
            <button className="btn btn-sm" onClick={() => zoomByButton(1.2)} title={t('cvZoomIn')}>
              <ZoomIn size={13} />
            </button>
            <span style={{ fontSize: 11, padding: '2px 5px', color: 'var(--text-muted)' }}>{Math.round(zoom * 100)}%</span>
            <button className="btn btn-sm" onClick={() => zoomByButton(1 / 1.2)} title={t('cvZoomOut')}>
              <ZoomOut size={13} />
            </button>
            {onChangeSymbolStyle && (
              <button
                className="btn btn-sm"
                onClick={() => onChangeSymbolStyle(symbolStyle === 'realistic' ? 'schematic' : 'realistic')}
                title={t('cvSymTip')}
              >
                {symbolStyle === 'realistic' ? t('cvReal') : t('cvSchematic')}
              </button>
            )}
            <button className="btn btn-sm" onClick={fitToView} title={t('cvFitTip')}>
              <Maximize2 size={13} /> {t('cvFit')}
            </button>
            <button
              className="btn btn-sm"
              data-testid="pin-picker-open"
              aria-expanded={pinPickerOpen}
              onClick={() => setPinPickerOpen((v) => !v)}
              title={pinPickerHint(lang)}
            >
              <List size={13} /> {!isMobile && pinPickerLabel(lang)}
            </button>
          </div>

          {wiringFrom && (
            <div className="chip chip-amber" style={{ padding: '4px 9px', fontSize: 11 }}>
              Wiring <b>{wiringFrom.nodeId}:{wiringFrom.pinId}</b> — tap target pin
            </div>
          )}
        </div>

        {(selectedComp || selectedBoard || selectedWireId) && (
          <div
            style={{
              pointerEvents: 'auto',
              display: 'flex',
              gap: 5,
              flexWrap: 'wrap',
              maxWidth: '100%',
              background: 'color-mix(in srgb, var(--bg-panel) 95%, transparent)',
              padding: '5px 7px',
              borderRadius: 9,
              border: '1px solid var(--border-bright)',
              boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
            }}
          >
            {selectedComp && (
              <>
                <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--accent-text)', alignSelf: 'center', marginRight: 2 }}>
                  {selectedComp.label || selectedComp.kind}
                </span>
                <button className="btn btn-sm btn-primary" onClick={() => onSmartAutoWire(selectedComp.id)} title="Auto-wire to Active MCU">
                  <Zap size={12} /> Auto-Wire
                </button>
                {onOpenInspector && (
                  <button className="btn btn-sm" onClick={onOpenInspector} title="Open Part Inspector">
                    <Sliders size={12} /> Tune
                  </button>
                )}
                {!isMobile && (
                  <button className="btn btn-sm" onClick={() => onEditComponent(selectedComp.kind)} title="Edit Component Definition">
                    <Edit3 size={12} /> Edit Part
                  </button>
                )}
                {!isMobile && (
                  <button
                    className="btn btn-sm"
                    onClick={() => {
                      const def = getComponentDefinition(selectedComp.kind, customComponents);
                      onOpenDatasheet(def.partNumber || def.name, def.datasheetUrl);
                    }}
                  >
                    <BookOpen size={12} /> {t('barDatasheet')}
                  </button>
                )}
                <button className="btn btn-sm" onClick={() => onRotateComponent(selectedComp.id)} title="Rotate 90°">
                  <RotateCw size={12} />
                </button>
                {!isMobile && (
                  <button className="btn btn-sm" onClick={() => onDuplicateComp(selectedComp.id)} title={t('tipDuplicate')}>
                    <Copy size={12} />
                  </button>
                )}
                <button className="btn btn-sm btn-danger" onClick={() => onDeleteNode(selectedComp.id)} title={t('tipDelete')}>
                  <Trash2 size={12} />
                </button>
              </>
            )}
            {selectedBoard && (
              <>
                <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--warning-fg)', alignSelf: 'center', marginRight: 2 }}>
                  {selectedBoard.id}
                </span>
                {/* Selected-board bar: no uploader and no datasheet for a board nothing defines. Remove stays - it is the
                    recovery. */}
                {!getBoardDefinition(selectedBoard.boardKind, customBoards, selectedBoard.revision).unresolved && (
                <>
                <button className="btn btn-sm btn-primary" onClick={() => onOpenHexUpload(selectedBoard.id)}>
                  <Upload size={12} /> .HEX
                </button>
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    const def = getBoardDefinition(selectedBoard.boardKind, customBoards, selectedBoard.revision);
                    onOpenDatasheet(def.name, def.datasheetUrl);
                  }}
                >
                  <BookOpen size={12} /> {t('barDatasheet')}
                </button>
                </>
                )}
                <button className="btn btn-sm btn-danger" onClick={() => onDeleteNode(selectedBoard.id)} title={t('tipRemoveBoard')}>
                  <Trash2 size={12} />
                </button>
              </>
            )}
            {selectedWireId && !selectedComp && !selectedBoard && (
              <>
                <span style={{ fontSize: 11.5, color: 'var(--text-muted)', alignSelf: 'center' }}>{t('barWireSelected')}</span>
                {onUpdateWire && (project.wires.find((w) => w.id === selectedWireId)?.waypoints?.length ?? 0) > 0 && (
                  <button className="btn btn-sm" title="Remove all bends from this wire" onClick={() => { onBeginGesture?.(); onUpdateWire(selectedWireId, undefined); }}>
                    Remove bends
                  </button>
                )}
                <button className="btn btn-sm btn-danger" onClick={() => onDeleteWire(selectedWireId)}>
                  <Trash2 size={12} /> Delete
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* A card that got wider can now cover a part or board a saved project placed beside it; the notice offers the nudge */}
      <BoardOverlapNotice overlaps={widthOverlaps} lang={lang} onNudge={nudgeWidthOverlaps} />

      {/* Hover Pin Voltage Tooltip */}
      {hoverPin && (
        <div
          style={{
            position: 'absolute',
            left: hoverPin.x * zoom + pan.x + 12,
            top: hoverPin.y * zoom + pan.y - 24,
            pointerEvents: 'none',
            zIndex: 30,
            background: '#0f172a',
            color: '#e2e8f0',
            border: '1px solid #FF9852',
            borderRadius: 6,
            padding: '2px 7px',
            fontSize: 11,
            whiteSpace: 'nowrap',
          }}
        >
          <b>{hoverPin.label}</b> · <span style={{ color: '#FF9852' }}>{hoverPin.voltage.toFixed(2)}V</span>
        </div>
      )}

      {/* Transformed World Layer */}
      <div
        style={{
          position: 'absolute',
          left: pan.x,
          top: pan.y,
          transform: `scale(${zoom})`,
          transformOrigin: '0 0',
          pointerEvents: 'none',
        }}
      >
        {/* Breadboard bodies: under the wires, so a wire on the board is drawn on it and can be selected; the pins are on the parts layer above the wires */}
        {project.components.filter((c) => isBreadboardKind(c.kind)).map((comp) => {
          const def = resolveCompDef(comp, getComponentDefinition(comp.kind, customComponents));
          return (
            <div
              key={`bbbody-${comp.id}`}
              style={{ position: 'absolute', left: comp.x, top: comp.y, width: def.width, height: def.height, transform: comp.rotation ? `rotate(${comp.rotation}deg)` : undefined, pointerEvents: 'auto', cursor: 'grab' }}
              onDoubleClick={(e) => { e.stopPropagation(); onOpenComponentProps?.(comp.id); }}
              onPointerDown={(e) => beginPartDrag(e, 'comp', comp.id, comp.x, comp.y)}
            >
              <BreadboardArt kind={comp.kind} width={def.width} height={def.height} selected={selectedNodeId === comp.id} />
            </div>
          );
        })}

        {/* SVG Wire Layer */}
        <svg
          width={3200}
          height={2400}
          style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' }}
        >
          {drawWires.map((w) => {
            const fromPin = pinCoords.get(`${w.from.nodeId}:${w.from.pinId}`);
            const toPin = pinCoords.get(`${w.to.nodeId}:${w.to.pinId}`);
            // A board end with no pin (an unresolved board) is drawn to the card's edge, so the wire is kept on screen instead of dropped.
            const p1 = fromPin ?? (toPin ? cardEdgeToward(w.from.nodeId, toPin) : undefined);
            const p2 = toPin ?? (fromPin ? cardEdgeToward(w.to.nodeId, fromPin) : undefined);
            if (!p1 || !p2) return null;
            const wps = w.waypoints ?? [];
            const d = wirePathD(p1, p2, wps);
            const isSel = w.id === selectedWireId;
            const v1 = telemetry.nodeVoltages[`${w.from.nodeId}:${w.from.pinId}`] ?? 0;
            const liveHigh = v1 >= 1.65;
            const handles = isSel ? wireHandles(p1, p2, wps) : null;

            return (
              <g key={w.id} data-wire-id={w.id} style={{ pointerEvents: 'auto', cursor: 'grab' }} onClick={(e) => { e.stopPropagation(); onSelectWire(w.id); onSelectNode(null); }}>
                <path
                  d={d}
                  stroke="transparent"
                  strokeWidth={20}
                  fill="none"
                  style={{ touchAction: 'none' }}
                  onPointerDown={(e) => beginWireDrag(e, w.id, p1, p2, null)}
                />
                {/* clean edge where wires cross: a thin canvas-coloured casing under the wire */}
                <path d={d} stroke="var(--canvas-bg, #0D1017)" strokeWidth={isSel ? 7.5 : 5.5} strokeLinecap="round" strokeLinejoin="round" fill="none" opacity={0.9} style={{ pointerEvents: 'none' }} />
                <path
                  d={d}
                  stroke={isSel ? 'var(--accent)' : w.color || '#22c55e'}
                  strokeWidth={isSel ? 4 : liveHigh ? 3 : 2.6}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                  opacity={isSel ? 1 : liveHigh ? 0.96 : 0.85}
                  style={{ pointerEvents: 'none' }}
                />
                {liveHigh && w.signalType !== 'ground' && (
                  <path
                    d={d}
                    stroke="#ffffff"
                    strokeWidth={1.2}
                    strokeDasharray="4 10"
                    fill="none"
                    opacity={0.55}
                    style={{ pointerEvents: 'none' }}
                  />
                )}
                {handles && onUpdateWire && (
                  <g>
                    {handles.mids.map((m, i) => (
                      <g key={`m${i}`} style={{ cursor: 'copy' }} onPointerDown={(e) => beginWireDrag(e, w.id, p1, p2, null)}>
                        <circle cx={m.x} cy={m.y} r={22} fill="transparent" style={{ touchAction: 'none' }} />
                        <circle cx={m.x} cy={m.y} r={4.5} fill="var(--bg-panel)" stroke="var(--accent)" strokeWidth={1.5} style={{ pointerEvents: 'none' }} />
                      </g>
                    ))}
                    {handles.bends.map((b, i) => (
                      <g
                        key={`b${i}`}
                        style={{ cursor: 'move' }}
                        onPointerDown={(e) => beginWireDrag(e, w.id, p1, p2, i)}
                        onDoubleClick={(e) => { e.stopPropagation(); onBeginGesture?.(); const rest = removeWaypoint(wps, i); onUpdateWire(w.id, rest.length ? rest : undefined); }}
                      >
                        <circle cx={b.x} cy={b.y} r={22} fill="transparent" style={{ touchAction: 'none' }} />
                        <circle cx={b.x} cy={b.y} r={6.5} fill="var(--accent)" stroke="var(--bg-panel)" strokeWidth={2} style={{ pointerEvents: 'none' }} />
                      </g>
                    ))}
                  </g>
                )}
              </g>
            );
          })}

          {showElectricalOverlay && (
            <WireValueChips chips={wireChipsFor(drawWires, pinCoords, telemetry.nodeVoltages)} />
          )}

          {wiringFrom && (
            <path
              d={`M ${wiringFrom.x} ${wiringFrom.y} C ${(wiringFrom.x + cursorWorld.x) / 2} ${wiringFrom.y}, ${(wiringFrom.x + cursorWorld.x) / 2} ${cursorWorld.y}, ${cursorWorld.x} ${cursorWorld.y}`}
              stroke={wiringFrom.color}
              strokeWidth={2.5}
              strokeDasharray="6 4"
              fill="none"
            />
          )}
        </svg>

        {/* MCU Boards Layer */}
        {project.boards.map((board) => {
          const def = getBoardDefinition(board.boardKind, customBoards, board.revision);
          const isSel = selectedNodeId === board.id;
          const ledGpio = def.builtInLedGpio;
          const builtInPin = ledGpio !== undefined ? def.pins.find((p) => p.gpioNumber === ledGpio) : undefined;
          const builtInV = builtInPin ? telemetry.nodeVoltages[`${board.id}:${builtInPin.id}`] ?? 0 : 0;
          const internalLed = def.internalLed; // an LED with no header pin (Pico, Pico W): the engine reports its state
          const builtInOn = internalLed || def.builtInLedActiveLow ? telemetry.boardLeds?.[board.id] === true : builtInV >= 1.65;

          return (
            <div
              key={board.id}
              className="board-card"
              style={{
                ['--board-body' as string]: def.bodyColor,
                ...(isLightBody(def.bodyColor) ? { ['--board-ink' as string]: DARK_INK, ['--board-ink-muted' as string]: DARK_INK_MUTED } : {}),
                position: 'absolute',
                left: board.x,
                top: board.y,
                width: boardCardWidth(def),
                height: def.height,
                pointerEvents: 'auto',
                borderRadius: def.isBareMcu ? 6 : 10,
                border: `2px solid ${isSel ? '#FF9852' : def.accentColor}`,
                boxShadow: isSel
                  ? '0 0 0 3px rgba(232,119,46,0.28), 0 12px 28px rgba(0,0,0,0.55)'
                  : '0 10px 24px rgba(0,0,0,0.45)',
                cursor: 'grab',
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onOpenBoardOptions?.(board.id);
              }}
              onPointerDown={(e) => beginPartDrag(e, 'board', board.id, board.x, board.y)}
              onDragOver={(e) => {
                e.preventDefault();
              }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                const file = e.dataTransfer.files?.[0];
                if (file) onDropFirmwareFile(board.id, file);
              }}
            >
              {/* A board whose kind nothing defines is drawn as itself: a neutral card carrying the kind, with no pin
                  geometry and no other board's shape underneath. The run refuses it too, with the same words. */}
              {def.unresolved && (
                <div
                  style={{
                    position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center',
                    gap: 4, padding: 8, textAlign: 'center', color: '#e6e8eb', fontSize: 11, lineHeight: 1.35, pointerEvents: 'none',
                    background: 'var(--board-body)', zIndex: 3, borderRadius: 8,
                  }}
                >
                  <strong style={{ fontSize: 12 }}>Board not found</strong>
                  <span>{board.boardKind} is not a catalog kind, so this board is not drawn as another one.</span>
                </div>
              )}
              {/* PCB USB / Antenna / Silicon Details: none of this is drawn for a board nothing defines */}
              {!def.unresolved && def.hasUsb && (
                <div
                  style={{
                    position: 'absolute',
                    top: -6,
                    left: '50%',
                    transform: 'translateX(-50%)',
                    width: 34,
                    height: 12,
                    background: '#94a3b8',
                    borderRadius: 3,
                    border: '1px solid #475569',
                  }}
                />
              )}
              {!def.unresolved && def.hasWifi && (
                <div
                  style={{
                    position: 'absolute',
                    top: 6,
                    right: 12,
                    fontSize: 11,
                    padding: '1px 5px',
                    borderRadius: 4,
                    background: 'var(--board-chip-bg)',
                    color: 'var(--board-ink)',
                  }}
                >
                  Wi-Fi
                </div>
              )}

              {/* Board Title & Mode Chip: not drawn for an unresolved board, whose card carries only the note */}
              {!def.unresolved && (
              <div style={{ padding: '14px 18px 4px', textAlign: 'center', pointerEvents: 'none' }}>
                <div style={{ fontWeight: 700, fontSize: 12, color: 'var(--board-ink)', lineHeight: 1.2 }}>
                  {def.shortName}
                </div>
                <div style={{ fontSize: 11, color: 'var(--board-ink-muted)', marginTop: 2 }}>
                  {def.familyLabel}
                </div>
                <div style={{ marginTop: 5, display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                  <span className="chip" style={{ color: 'var(--chip-orange-fg)', fontSize: 11, padding: '1px 5px' }}>
                    {board.languageMode.toUpperCase()}
                  </span>
                  {board.firmwareBinary && (
                    <span className="chip chip-purple" style={{ color: 'var(--chip-purple-fg)', fontSize: 11, padding: '1px 5px' }}>
                      <FileCode2 size={9} /> HEX
                    </span>
                  )}
                </div>
              </div>
              )}

              {/* Central Silicon IC & Built-in LED: the die is not drawn for an unresolved board */}
              {!def.unresolved && (
              <div
                style={{
                  position: 'absolute',
                  left: '50%',
                  top: '54%',
                  transform: 'translate(-50%, -50%)',
                  width: 58,
                  height: 58,
                  background: 'var(--board-die-bg)',
            color: 'var(--board-ink)',
                  border: '1px solid #475569',
                  borderRadius: 6,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  pointerEvents: 'none',
                }}
              >
                <div style={{ fontSize: 11, color: 'var(--board-ink-muted)', fontWeight: 600 }}>MCU</div>
                <div style={{ fontSize: 11, color: 'var(--board-ink)' }}>{boardCpuLabelMhz(def.kind, def.clockMhz, board.sdkConfig?.cpuFreqMhz)}MHz</div>
                {(ledGpio !== undefined || internalLed) && (
                  <div
                    style={{
                      marginTop: 4,
                      width: 8,
                      height: 8,
                      borderRadius: '50%',
                      background: builtInOn ? '#22c55e' : '#334155',
                      boxShadow: builtInOn ? '0 0 10px 3px #22c55e' : 'none',
                    }}
                    title={internalLed ? `${internalLed.label} / ${internalLed.labelAr}` : `Built-in LED (GPIO ${ledGpio})`}
                  />
                )}
              </div>
              )}

              {!def.unresolved && def.camera && (
                <CameraPreview spec={def.camera} state={peripheralState.cameras?.[board.id]} config={board.camera} boardId={board.id} boardName={def.name} />
              )}

              {/* Board Pins */}
              {def.pins.map((pin) => {
                const pos = getPinLocalXY(boardCardWidth(def), def.height, pin);
                const v = telemetry.nodeVoltages[`${board.id}:${pin.id}`] ?? 0;
                const high = v >= 1.65;
                const isSrc = wiringFrom?.nodeId === board.id && wiringFrom?.pinId === pin.id;
                return (
                  <div
                    key={pin.id}
                    className="pin-hit"
                    style={{
                      position: 'absolute',
                      left: pos.x - 9,
                      top: pos.y - 9,
                      width: 18,
                      height: 18,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'crosshair',
                    }}
                    onPointerDown={pinPointerDown}
                    onMouseEnter={() => setHoverPin({ label: `${board.id}:${pin.label}`, voltage: v, x: board.x + pos.x, y: board.y + pos.y })}
                    onMouseLeave={() => setHoverPin(null)}
                    onClick={(e) => handlePinClick(e, board.id, pin, board.x + pos.x, board.y + pos.y)}
                  >
                    <div
                      style={{
                        width: 10,
                        height: 10,
                        borderRadius: '50%',
                        background: isSrc ? '#ffffff' : high ? '#4ade80' : pinColor(pin.type),
                        border: `1.5px solid ${isSrc ? '#FF9852' : '#0f172a'}`,
                        boxShadow: high && pin.type !== 'gnd' ? '0 0 6px #22c55e' : 'none',
                      }}
                    />
                    <span
                      style={pinLabelStyle(pin.side)}
                    >
                      {pin.label}
                    </span>
                  </div>
                );
              })}
            </div>
          );
        })}

        {/* Electronic Components Layer */}
        {project.components.map((comp) => {
          const def = resolveCompDef(comp, getComponentDefinition(comp.kind, customComponents));
          const props = { ...def.defaultProps, ...(comp.props ?? {}) };
          const state = telemetry.componentStates[comp.id] ?? {};
          const isSel = selectedNodeId === comp.id;

          return (
            <div
              key={comp.id}
              style={{
                position: 'absolute',
                left: comp.x,
                top: comp.y,
                width: def.width,
                height: def.height,
                transform: comp.rotation ? `rotate(${comp.rotation}deg)` : undefined,
                pointerEvents: isBreadboardKind(comp.kind) ? 'none' : 'auto', // a breadboard's body is on the layer under the wires; only its pins take clicks here
                cursor: 'grab',
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onOpenComponentProps?.(comp.id);
              }}
              onPointerDown={(e) => beginPartDrag(e, 'comp', comp.id, comp.x, comp.y)}
            >
              {/* Component Body */}
              {renderComponentVisual(comp, def, props, state, isSel, peripheralState, telemetry.nodeVoltages, onUpdateCompProp, symbolStyle)}

              {/* Component Pins. A breadboard's strips are 12 px apart, so its hit boxes are 12 px, not 18: boxes of 18 would overlap and a click next to a strip would pick its neighbour. */}
              {def.pins.map((pin) => {
                const pinHit = isBreadboardKind(comp.kind) ? BB_PITCH : 18;
                const pos = getPinLocalXY(def.width, def.height, pin);
                const v = telemetry.nodeVoltages[`${comp.id}:${pin.id}`] ?? 0;
                const worldPt = getPinWorldXY(comp.x, comp.y, def.width, def.height, pin, comp.rotation ?? 0);
                const isSrc = wiringFrom?.nodeId === comp.id && wiringFrom?.pinId === pin.id;
                return (
                  <div
                    key={pin.id}
                    className="pin-hit"
                    style={{
                      position: 'absolute',
                      left: pos.x - pinHit / 2,
                      top: pos.y - pinHit / 2,
                      width: pinHit,
                      height: pinHit,
                      pointerEvents: 'auto',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'crosshair',
                    }}
                    onPointerDown={pinPointerDown}
                    onMouseEnter={() => setHoverPin({ label: `${comp.label || comp.id}:${pin.label}`, voltage: v, x: worldPt.x, y: worldPt.y })}
                    onMouseLeave={() => setHoverPin(null)}
                    onClick={(e) => handlePinClick(e, comp.id, pin, worldPt.x, worldPt.y)}
                  >
                    <div
                      style={{
                        width: 10,
                        height: 10,
                        borderRadius: '50%',
                        background: isSrc ? '#ffffff' : pinColor(pin.type),
                        border: `1.5px solid ${isSrc ? '#FF9852' : '#020617'}`,
                      }}
                    />
                  </div>
                );
              })}

              {comp.kind === 'inmp441' && <HostMicPanel partId={comp.id} partName={comp.label || def.partNumber || def.name} state={state as Record<string, number | boolean> | undefined} />}

              {comp.kind === 'max98357a' && <HostSpeakerPanel partId={comp.id} partName={comp.label || def.partNumber || def.name} state={state as Record<string, number | boolean> | undefined} />}

              {/* Label badge below component */}
              <div
                style={{
                  position: 'absolute',
                  top: def.height + 3,
                  left: 0,
                  right: 0,
                  textAlign: 'center',
                  fontSize: 11,
                  color: 'var(--text-main)',
                  pointerEvents: 'none',
                  whiteSpace: 'nowrap',
                }}
              >
                {!(symbolStyle === 'schematic' && symbolDrawsOwnLabel(comp, def)) && (<>
                  {comp.label || def.partNumber || def.name}
                  {def.behavior === 'resistor' && comp.kind === 'resistor' && ` (${props.resistance ?? 220}Ω)`}
                </>)}
              </div>
            </div>
          );
        })}
      </div>

      {/* Pin picker: the equivalent control for the small pin dots (WCAG 2.2 SC 2.5.8) */}
      {pinPickerOpen && (!pinPanel || pinPanel.maxHeight > 0) && (
        <PinPickerPanel
          nodes={pinNodes}
          lang={lang}
          wiringFrom={wiringFrom}
          voltages={telemetry.nodeVoltages}
          onPick={pickPinFromList}
          onClose={() => setPinPickerOpen(false)}
          box={pinPanel}
        />
      )}

      {/* Brand watermark (decorative) */}
      <div aria-hidden style={{ position: 'absolute', right: 18, bottom: 18, opacity: 0.07, pointerEvents: 'none' }}>
        <BrandLogo variant="mono" size={72} title="" />
      </div>

      {/* Bottom-Center Floating Canvas Toolbar (compact on phones, full on tablet/desktop) */}
      <div className="canvas-floating-bar" ref={barRef} style={{ zIndex: CANVAS_BAR_Z }}>
        {onOpenPicker && (
          <button className="btn btn-sm btn-primary" onClick={onOpenPicker} title={t('cvPartTip')}>
            <Plus size={12} /> {!isMobile && t('cvPart')}
          </button>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0 2px' }} title={t('cvWireColor')}>
          {(isMobile ? WIRE_PALETTE.slice(0, 5) : WIRE_PALETTE).map((col) => {
            const active = activeWireColor === col;
            return (
              <button
                key={col}
                type="button"
                onClick={() => {
                  onChangeWireColor?.(col);
                  if (selectedWireId) onRecolorSelectedWire?.(selectedWireId, col);
                }}
                style={{
                  width: 13,
                  height: 13,
                  borderRadius: '50%',
                  background: col,
                  border: active ? '2px solid #ffffff' : '1px solid rgba(255,255,255,0.28)',
                  padding: 0,
                  ['--dot' as string]: col,
                }}
                data-active={active ? 'true' : undefined}
                title={t('cvWireColorN', col)}
              />
            );
          })}
        </div>

        <button
          className={`btn btn-sm ${showElectricalOverlay ? 'btn-primary' : ''}`}
          onClick={() => onToggleElectricalOverlay?.()}
          title={t('cvVTip')}
        >
          <Eye size={12} /> {!isMobile && t('cvVOverlay')}
        </button>

        <button
          className={`btn btn-sm ${snapToGrid ? 'btn-primary' : ''}`}
          onClick={() => onToggleSnapToGrid?.()}
          title={t('cvSnapTip')}
        >
          <Grid size={12} /> {!isMobile && t('cvSnap')}
        </button>

        {!isMobile && onOpenScope && (
          <button className="btn btn-sm" onClick={onOpenScope} title={t('cvScopeTip')}>
            <Activity size={12} /> {t('cvScope')}
          </button>
        )}

        {!isMobile && onOpenVerify && (
          <button className="btn btn-sm" onClick={onOpenVerify} title={t('cvVerifyTip')}>
            <ShieldCheck size={12} color="#4ade80" />
          </button>
        )}

        <button className="btn btn-sm" disabled={!canUndo} onClick={() => onUndo?.()} title={t('cvUndoTip')} aria-label={t('cvUndo')}>
          <Undo2 size={12} />
        </button>
        <button className="btn btn-sm" disabled={!canRedo} onClick={() => onRedo?.()} title={t('cvRedoTip')} aria-label={t('cvRedo')}>
          <Redo2 size={12} />
        </button>
      </div>
    </div>
  );
};

function renderComponentVisual(
  comp: TcsComponent,
  def: ComponentDefinition,
  props: Record<string, any>,
  state: Record<string, any>,
  isSel: boolean,
  peripheralState: PeripheralVisualState,
  nodeVoltages: Record<string, number>,
  onUpdateProp: (compId: string, key: string, value: any) => void,
  symbolStyle: SymbolStyle = 'realistic'
) {
  if (isBreadboardKind(comp.kind)) return null; // drawn on its own layer under the wires (see 'Breadboard bodies')
  const sdkArt = renderSdkArt({ style: symbolStyle, comp, def, props, state, selected: isSel });
  if (sdkArt) return sdkArt;
  if (symbolStyle === 'schematic') {
    return <SchematicSymbol comp={comp} def={def} props={props} state={state} selected={isSel} onUpdateProp={onUpdateProp} />;
  }
  const borderCol = isSel ? '#FF9852' : 'rgba(148,163,184,0.35)';

  // Dynamic Resistor with 4 color bands
  if (comp.kind === 'resistor') {
    const [b1, b2, b3, b4] = getResistorBands(Number(props.resistance ?? 220));
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <svg width={def.width} height={def.height}>
          <line x1={0} y1={22} x2={def.width} y2={22} stroke="#94a3b8" strokeWidth={2.5} />
          <rect x={18} y={10} width={def.width - 36} height={24} rx={7} fill="#d6b37c" stroke={isSel ? '#FF9852' : '#78350f'} strokeWidth={1.6} />
          <rect x={28} y={10} width={5} height={24} fill={b1} />
          <rect x={38} y={10} width={5} height={24} fill={b2} />
          <rect x={48} y={10} width={5} height={24} fill={b3} />
          <rect x={62} y={10} width={4} height={24} fill={b4} />
        </svg>
      </div>
    );
  }

  // Glowing LED
  if (def.behavior === 'led' && comp.kind !== 'traffic-light' && comp.kind !== 'led-bar-graph') {
    const color = String(props.color ?? def.bodyColor);
    const brightness = Number(state.brightness ?? 0);
    const lit = brightness > 0.05;
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <svg width={def.width} height={def.height} style={{ overflow: 'visible' }}>
          <line x1={0} y1={22} x2={def.width} y2={22} stroke="#94a3b8" strokeWidth={2} />
          {lit && (
            <circle
              cx={def.width / 2}
              cy={22}
              r={16 + brightness * 10}
              fill={color}
              opacity={0.25 + brightness * 0.4}
            />
          )}
          <circle
            cx={def.width / 2}
            cy={22}
            r={12}
            fill={lit ? color : '#1e293b'}
            stroke={isSel ? '#FF9852' : color}
            strokeWidth={2}
          />
          <circle cx={def.width / 2 - 4} cy={18} r={3} fill="#ffffff" opacity={lit ? 0.7 : 0.2} />
        </svg>
      </div>
    );
  }

  // Pushbutton interactive click
  if (def.behavior === 'pushbutton') {
    const pressed = Boolean(props.pressed || props.latched);
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          background: '#1e293b',
            color: '#e2e8f0',
          border: `1.5px solid ${borderCol}`,
          borderRadius: 8,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <button
          type="button"
          onPointerDown={(e) => {
            // Finger or mouse on the button: press it, and keep the part from being dragged.
            // Let the event reach the part box so the finger is tracked (pinch), but never start a drag.
            (e.nativeEvent as unknown as { __noDrag?: boolean }).__noDrag = true;
            try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* not capturable */ }
            onUpdateProp(comp.id, 'pressed', true);
          }}
          onPointerUp={(e) => {
            e.stopPropagation();
            onUpdateProp(comp.id, 'pressed', false);
          }}
          onPointerCancel={(e) => {
            e.stopPropagation();
            onUpdateProp(comp.id, 'pressed', false);
          }}
          style={{
            width: 28,
            height: 28,
            borderRadius: '50%',
            border: '2px solid #0f172a',
            background: pressed ? '#22c55e' : '#ef4444',
            transform: pressed ? 'scale(0.9)' : 'scale(1)',
            boxShadow: pressed ? '0 0 8px #22c55e' : 'none',
          }}
          title="Hold to press button"
        />
      </div>
    );
  }

  // Toggle Switch interactive flip
  if (def.behavior === 'toggle-switch') {
    const closed = Boolean(props.closed);
    return (
      <div
        onClick={(e) => {
          e.stopPropagation();
          onUpdateProp(comp.id, 'closed', !closed);
        }}
        style={{
          width: '100%',
          height: '100%',
          background: '#1e293b',
            color: '#e2e8f0',
          border: `1.5px solid ${borderCol}`,
          borderRadius: 8,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
        }}
        title="Click to toggle switch"
      >
        <div style={{ width: 32, height: 14, borderRadius: 99, background: closed ? '#22c55e' : '#475569', padding: 2, display: 'flex', justifyContent: closed ? 'flex-end' : 'flex-start' }}>
          <div style={{ width: 10, height: 10, borderRadius: '50%', background: '#fff' }} />
        </div>
        <span style={{ fontSize: 11, color: '#cbd5e1', marginTop: 4 }}>{closed ? 'CLOSED' : 'OPEN'}</span>
      </div>
    );
  }

  // LCD 16x2 / 20x4 Live Display
  if (def.behavior === 'lcd1602') {
    const lines = peripheralState.lcdLines[comp.id] ?? ['Tarboush Studio', 'LCD Ready...'];
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          background: def.bodyColor,
          border: `2px solid ${borderCol}`,
          borderRadius: 8,
          padding: '8px 12px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
        }}
      >
        <div
          style={{
            background: '#4d7c0f',
            border: '2px solid #1a2e05',
            borderRadius: 4,
            padding: '6px 8px',
            fontFamily: 'monospace',
            fontSize: 11,
            lineHeight: 1.35,
            color: '#ecfccb',
            whiteSpace: 'pre',
            overflow: 'hidden',
          }}
        >
          {lines.slice(0, 4).join('\n')}
        </div>
      </div>
    );
  }

  // OLED SSD1306 Live Display
  if (def.behavior === 'oled-ssd1306') {
    const lines = peripheralState.oledText[comp.id] ?? ['SSD1306 128x64', 'I2C 0x3C Ready'];
    const frame = peripheralState.oledFrames?.[comp.id]; // pixels the display controller actually received over I2C
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          background: '#1e3a8a',
          border: `2px solid ${borderCol}`,
          borderRadius: 8,
          padding: 10,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
        }}
      >
        <div
          style={{
            background: '#020617',
            border: '1px solid #334155',
            borderRadius: 4,
            height: '100%',
            padding: 6,
            fontFamily: 'monospace',
            fontSize: 11,
            color: '#FF9852',
            whiteSpace: 'pre-wrap',
            overflow: 'hidden',
          }}
        >
          {frame ? <OledScreen pixels={frame.pixels} version={frame.version} /> : lines.join('\n')}
        </div>
      </div>
    );
  }

  // Servo SG90 / MG996R with animated horn
  if (def.behavior === 'servo') {
    const angle = peripheralState.servoAngles[comp.id] ?? Number(props.angle ?? 90);
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          background: def.bodyColor,
          border: `2px solid ${borderCol}`,
          borderRadius: 8,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '6px 12px 6px 24px',
        }}
      >
        <div style={{ fontSize: 11, color: '#fff', fontWeight: 700 }}>
          {def.partNumber}
          <div style={{ fontSize: 11, color: '#bae6fd' }}>{Math.round(angle)}°</div>
        </div>
        <svg width={44} height={44}>
          <circle cx={22} cy={22} r={16} fill="#0f172a" stroke="#94a3b8" strokeWidth={1.5} />
          <g transform={`translate(22,22) rotate(${angle - 90})`}>
            <rect x={-3} y={-19} width={6} height={22} rx={3} fill="#f8fafc" />
            <circle cx={0} cy={0} r={4} fill="#FF9852" />
          </g>
        </svg>
      </div>
    );
  }

  // NeoPixel Strip / Ring
  if (def.behavior === 'neopixel') {
    const count = Math.min(8, Number(props.count ?? 1));
    const pixels = peripheralState.neopixels[comp.id] ?? [];
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          background: '#0f172a',
            color: '#e2e8f0',
          border: `2px solid ${borderCol}`,
          borderRadius: 8,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 6,
          padding: '0 14px',
        }}
      >
        {Array.from({ length: count }).map((_, idx) => {
          const [r, g, b] = pixels[idx] ?? [20, 30, 48];
          return (
            <div
              key={idx}
              style={{
                width: 12,
                height: 12,
                borderRadius: 3,
                background: `rgb(${r},${g},${b})`,
                border: '1px solid #475569',
                boxShadow: r + g + b > 40 ? `0 0 8px rgb(${r},${g},${b})` : 'none',
              }}
            />
          );
        })}
      </div>
    );
  }

  // Voltage Probe & Multimeter live readout
  if (comp.kind === 'voltage-probe' || comp.kind === 'multimeter-node') {
    const v = probeReading(comp.kind, comp.id, nodeVoltages);
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          background: '#0f172a',
          border: `2px solid ${isSel ? '#FF9852' : '#eab308'}`,
          borderRadius: 8,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '4px 10px',
          fontFamily: 'monospace',
          fontSize: 12,
          fontWeight: 700,
          color: '#facc15',
        }}
      >
        <div style={{ fontSize: 11, color: '#94a3b8' }}>
          {comp.kind === 'multimeter-node' ? 'DMM DC' : 'PROBE'}
        </div>
        <div>{v === null ? 'open' : `${v.toFixed(2)} V`}</div>
      </div>
    );
  }

  // Photo-style artwork (dedicated parts, PCB modules, DIP ICs)
  const art = getRealisticArt({ comp, def, props, state, selected: isSel, onUpdateProp });
  if (art) {
    const isReader = comp.kind === 'pn532-nfc' || comp.kind === 'mfrc522-rfid';
    return (
      <div style={{ position: 'relative', width: '100%', height: '100%' }}>
        {art}
        {isReader && (
          <button
            type="button"
            className="btn btn-sm"
            style={{ position: 'absolute', right: 8, bottom: 6, fontSize: 11, padding: '2px 6px', background: props.cardPresent ? '#16a34a' : '#1e293b' }}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onUpdateProp(comp.id, 'cardPresent', !props.cardPresent);
            }}
          >
            {props.cardPresent ? 'NFC Tag ON' : 'Tap NFC Tag'}
          </button>
        )}
      </div>
    );
  }

  // Generic crisp module / DIP IC / Breadboard / Sensor card
  const cardInk = partCardInk(def.bodyColor);
  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        background: def.bodyColor,
        border: `2px solid ${borderCol}`,
        borderRadius: def.packageStyle === 'dip-ic' ? 5 : 8,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '4px 6px',
        overflow: 'hidden',
        textAlign: 'center',
        boxShadow: '0 6px 16px rgba(0,0,0,0.4)',
      }}
      title={def.name}
    >
      <div style={{ fontSize: 11, fontWeight: 700, color: cardInk.ink, lineHeight: 1.2, maxWidth: '100%', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
        {def.partNumber}
      </div>
      <div style={{ fontSize: 11, lineHeight: 1.2, color: cardInk.muted, marginTop: 2, maxWidth: '100%', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', overflowWrap: 'anywhere' }}>
        {def.category === 'Custom' ? 'Custom IC' : def.name.slice(0, 22)}
      </div>

      {/* Quick inline NFC card tap badge for PN532 / MFRC522 */}
      {(comp.kind === 'pn532-nfc' || comp.kind === 'mfrc522-rfid') && (
        <button
          type="button"
          className="btn btn-sm"
          style={{ marginTop: 6, fontSize: 11, padding: '2px 6px', background: props.cardPresent ? '#16a34a' : '#1e293b' }}
          onClick={(e) => {
            e.stopPropagation();
            onUpdateProp(comp.id, 'cardPresent', !props.cardPresent);
          }}
        >
          {props.cardPresent ? 'NFC Tag ON' : 'Tap NFC Tag'}
        </button>
      )}
    </div>
  );
}
