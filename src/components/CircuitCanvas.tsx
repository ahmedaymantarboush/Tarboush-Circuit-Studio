import { DARK_INK, DARK_INK_MUTED, isLightBody } from '../canvas/boardInk';
import { legacyPinLocal, localToWorld } from '../parts/partSchema';
import { getRealisticArt, type SymbolStyle } from './PartArt';
import { BrandLogo } from './BrandLogo';
import { CameraPreview } from './CameraPreview';
import { OledScreen } from './OledScreen';
import { SchematicSymbol } from './SchematicSymbol';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BookOpen,
  Copy,
  Edit3,
  Eye,
  FileCode2,
  Grid,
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
  onSelectWire: (id: string | null) => void;
  onMoveBoard: (boardId: string, x: number, y: number) => void;
  onMoveComponent: (compId: string, x: number, y: number) => void;
  onRotateComponent: (compId: string) => void;
  onDeleteNode: (id: string) => void;
  onDeleteWire: (id: string) => void;
  onAddWire: (wire: TcsWire) => void;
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
  onSelectWire,
  onMoveBoard,
  onMoveComponent,
  onRotateComponent,
  onDeleteNode,
  onDeleteWire,
  onAddWire,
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
  const containerRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 24, y: 20 });
  const [wiringFrom, setWiringFrom] = useState<{ nodeId: string; pinId: string; x: number; y: number; color: string; signalType: TcsWire['signalType'] } | null>(null);
  const [cursorWorld, setCursorWorld] = useState({ x: 0, y: 0 });
  const [hoverPin, setHoverPin] = useState<{ label: string; voltage: number; x: number; y: number } | null>(null);
  const [dragState, setDragState] = useState<
    | { kind: 'pan'; startX: number; startY: number; origPanX: number; origPanY: number }
    | { kind: 'board' | 'comp'; id: string; startX: number; startY: number; origX: number; origY: number }
    | null
  >(null);
  const pinchRef = useRef<{ dist: number; startZoom: number; midX: number; midY: number; origPanX: number; origPanY: number } | null>(null);

  const fitToView = useCallback(() => {
    const rect = containerRef.current?.getBoundingClientRect();
    const cw = rect?.width && rect.width > 0 ? rect.width : isMobile ? 375 : 800;
    const ch = rect?.height && rect.height > 0 ? rect.height : 460;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const b of project.boards) {
      const def = getBoardDefinition(b.boardKind, customBoards);
      minX = Math.min(minX, b.x);
      minY = Math.min(minY, b.y);
      maxX = Math.max(maxX, b.x + def.width);
      maxY = Math.max(maxY, b.y + def.height);
    }
    for (const c of project.components) {
      const def = getComponentDefinition(c.kind, customComponents);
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

  // Build quick lookup of all pin world coordinates
  const pinCoords = useMemo(() => {
    const map = new Map<string, { x: number; y: number; pin: PinDef }>();
    for (const b of project.boards) {
      const def = getBoardDefinition(b.boardKind, customBoards);
      for (const p of def.pins) {
        const pt = getPinWorldXY(b.x, b.y, def.width, def.height, p, 0);
        map.set(`${b.id}:${p.id}`, { ...pt, pin: p });
      }
    }
    for (const c of project.components) {
      const def = getComponentDefinition(c.kind, customComponents);
      for (const p of def.pins) {
        const pt = getPinWorldXY(c.x, c.y, def.width, def.height, p, c.rotation ?? 0);
        map.set(`${c.id}:${p.id}`, { ...pt, pin: p });
      }
    }
    return map;
  }, [project.boards, project.components, customBoards, customComponents]);

  const handlePinClick = (e: React.MouseEvent, nodeId: string, pin: PinDef, wx: number, wy: number) => {
    e.stopPropagation();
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

  const selectedComp = project.components.find((c) => c.id === selectedNodeId);
  const selectedBoard = project.boards.find((b) => b.id === selectedNodeId);

  return (
    <div
      ref={containerRef}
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
      onTouchStart={(e) => {
        if (e.touches.length === 2) {
          const [t1, t2] = [e.touches[0], e.touches[1]];
          const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
          pinchRef.current = {
            dist: Math.max(10, dist),
            startZoom: zoom,
            midX: (t1.clientX + t2.clientX) / 2,
            midY: (t1.clientY + t2.clientY) / 2,
            origPanX: pan.x,
            origPanY: pan.y,
          };
          setDragState(null);
          return;
        }
        if (e.touches.length === 1 && e.target === e.currentTarget) {
          const t = e.touches[0];
          if (wiringFrom) {
            setWiringFrom(null);
            return;
          }
          onSelectNode(null);
          onSelectWire(null);
          setDragState({
            kind: 'pan',
            startX: t.clientX,
            startY: t.clientY,
            origPanX: pan.x,
            origPanY: pan.y,
          });
        }
      }}
      onTouchMove={(e) => {
        if (e.touches.length === 2 && pinchRef.current) {
          const [t1, t2] = [e.touches[0], e.touches[1]];
          const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
          const midX = (t1.clientX + t2.clientX) / 2;
          const midY = (t1.clientY + t2.clientY) / 2;
          const nextZoom = Number(
            Math.max(0.35, Math.min(2.4, pinchRef.current.startZoom * (dist / pinchRef.current.dist))).toFixed(2)
          );
          setZoom(nextZoom);
          setPan({
            x: pinchRef.current.origPanX + (midX - pinchRef.current.midX),
            y: pinchRef.current.origPanY + (midY - pinchRef.current.midY),
          });
          return;
        }
        if (e.touches.length === 1 && dragState) {
          const t = e.touches[0];
          if (dragState.kind === 'pan') {
            setPan({
              x: dragState.origPanX + (t.clientX - dragState.startX),
              y: dragState.origPanY + (t.clientY - dragState.startY),
            });
          } else if (dragState.kind === 'board') {
            const dx = (t.clientX - dragState.startX) / zoom;
            const dy = (t.clientY - dragState.startY) / zoom;
            const rawX = dragState.origX + dx;
            const rawY = dragState.origY + dy;
            onMoveBoard(dragState.id, snapToGrid ? Math.round(rawX / 10) * 10 : Math.round(rawX), snapToGrid ? Math.round(rawY / 10) * 10 : Math.round(rawY));
          } else if (dragState.kind === 'comp') {
            const dx = (t.clientX - dragState.startX) / zoom;
            const dy = (t.clientY - dragState.startY) / zoom;
            const rawX = dragState.origX + dx;
            const rawY = dragState.origY + dy;
            onMoveComponent(dragState.id, snapToGrid ? Math.round(rawX / 10) * 10 : Math.round(rawX), snapToGrid ? Math.round(rawY / 10) * 10 : Math.round(rawY));
          }
        }
      }}
      onTouchEnd={() => {
        pinchRef.current = null;
        setDragState(null);
      }}
      onMouseDown={(e) => {
        if (e.button === 0 && e.target === e.currentTarget) {
          if (wiringFrom) {
            setWiringFrom(null);
            return;
          }
          onSelectNode(null);
          onSelectWire(null);
          setDragState({
            kind: 'pan',
            startX: e.clientX,
            startY: e.clientY,
            origPanX: pan.x,
            origPanY: pan.y,
          });
        }
      }}
      onMouseMove={(e) => {
        const w = toWorld(e.clientX, e.clientY);
        if (wiringFrom) setCursorWorld(w);
        if (!dragState) return;
        if (dragState.kind === 'pan') {
          setPan({
            x: dragState.origPanX + (e.clientX - dragState.startX),
            y: dragState.origPanY + (e.clientY - dragState.startY),
          });
        } else if (dragState.kind === 'board') {
          const dx = (e.clientX - dragState.startX) / zoom;
          const dy = (e.clientY - dragState.startY) / zoom;
          const rawX = dragState.origX + dx;
          const rawY = dragState.origY + dy;
          onMoveBoard(
            dragState.id,
            snapToGrid ? Math.round(rawX / 10) * 10 : Math.round(rawX),
            snapToGrid ? Math.round(rawY / 10) * 10 : Math.round(rawY)
          );
        } else if (dragState.kind === 'comp') {
          const dx = (e.clientX - dragState.startX) / zoom;
          const dy = (e.clientY - dragState.startY) / zoom;
          const rawX = dragState.origX + dx;
          const rawY = dragState.origY + dy;
          onMoveComponent(
            dragState.id,
            snapToGrid ? Math.round(rawX / 10) * 10 : Math.round(rawX),
            snapToGrid ? Math.round(rawY / 10) * 10 : Math.round(rawY)
          );
        }
      }}
      onMouseUp={() => setDragState(null)}
      onWheel={(e) => {
        if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) > 0) {
          const factor = e.deltaY < 0 ? 1.07 : 0.93;
          setZoom((z) => Math.max(0.4, Math.min(2.2, Number((z * factor).toFixed(2)))));
        }
      }}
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
            <button className="btn btn-sm" onClick={() => setZoom((z) => Math.min(2.4, +(z + 0.15).toFixed(2)))} title="Zoom In">
              <ZoomIn size={13} />
            </button>
            <span style={{ fontSize: 11, padding: '2px 5px', color: 'var(--text-muted)' }}>{Math.round(zoom * 100)}%</span>
            <button className="btn btn-sm" onClick={() => setZoom((z) => Math.max(0.35, +(z - 0.15).toFixed(2)))} title="Zoom Out">
              <ZoomOut size={13} />
            </button>
            {onChangeSymbolStyle && (
              <button
                className="btn btn-sm"
                onClick={() => onChangeSymbolStyle(symbolStyle === 'realistic' ? 'schematic' : 'realistic')}
                title="Switch between realistic part images and schematic symbols"
              >
                {symbolStyle === 'realistic' ? 'Real' : 'Schematic'}
              </button>
            )}
            <button className="btn btn-sm" onClick={fitToView} title="Fit Circuit to Screen">
              <Maximize2 size={13} /> Fit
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
                    <BookOpen size={12} /> Datasheet
                  </button>
                )}
                <button className="btn btn-sm" onClick={() => onRotateComponent(selectedComp.id)} title="Rotate 90°">
                  <RotateCw size={12} />
                </button>
                {!isMobile && (
                  <button className="btn btn-sm" onClick={() => onDuplicateComp(selectedComp.id)} title="Duplicate">
                    <Copy size={12} />
                  </button>
                )}
                <button className="btn btn-sm btn-danger" onClick={() => onDeleteNode(selectedComp.id)} title="Delete">
                  <Trash2 size={12} />
                </button>
              </>
            )}
            {selectedBoard && (
              <>
                <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--warning-fg)', alignSelf: 'center', marginRight: 2 }}>
                  {selectedBoard.id}
                </span>
                <button className="btn btn-sm btn-primary" onClick={() => onOpenHexUpload(selectedBoard.id)}>
                  <Upload size={12} /> .HEX
                </button>
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    const def = getBoardDefinition(selectedBoard.boardKind, customBoards);
                    onOpenDatasheet(def.name, def.datasheetUrl);
                  }}
                >
                  <BookOpen size={12} /> Datasheet
                </button>
                <button className="btn btn-sm btn-danger" onClick={() => onDeleteNode(selectedBoard.id)} title="Remove Board">
                  <Trash2 size={12} />
                </button>
              </>
            )}
            {selectedWireId && !selectedComp && !selectedBoard && (
              <>
                <span style={{ fontSize: 11.5, color: 'var(--text-muted)', alignSelf: 'center' }}>Wire Selected</span>
                <button className="btn btn-sm btn-danger" onClick={() => onDeleteWire(selectedWireId)}>
                  <Trash2 size={12} /> Delete
                </button>
              </>
            )}
          </div>
        )}
      </div>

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
        {/* SVG Wire Layer */}
        <svg
          width={3200}
          height={2400}
          style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' }}
        >
          {project.wires.map((w) => {
            const p1 = pinCoords.get(`${w.from.nodeId}:${w.from.pinId}`);
            const p2 = pinCoords.get(`${w.to.nodeId}:${w.to.pinId}`);
            if (!p1 || !p2) return null;
            const mx = (p1.x + p2.x) / 2;
            const d = `M ${p1.x} ${p1.y} C ${mx} ${p1.y}, ${mx} ${p2.y}, ${p2.x} ${p2.y}`;
            const isSel = w.id === selectedWireId;
            const v1 = telemetry.nodeVoltages[`${w.from.nodeId}:${w.from.pinId}`] ?? 0;
            const liveHigh = v1 >= 1.65;

            return (
              <g key={w.id} style={{ pointerEvents: 'auto', cursor: 'pointer' }} onClick={(e) => { e.stopPropagation(); onSelectWire(w.id); onSelectNode(null); }}>
                <path d={d} stroke="transparent" strokeWidth={12} fill="none" />
                <path
                  d={d}
                  stroke={isSel ? '#FF9852' : w.color || '#22c55e'}
                  strokeWidth={isSel ? 4 : liveHigh ? 3 : 2.3}
                  strokeLinecap="round"
                  fill="none"
                  opacity={isSel ? 1 : liveHigh ? 0.96 : 0.78}
                />
                {liveHigh && w.signalType !== 'ground' && (
                  <path
                    d={d}
                    stroke="#ffffff"
                    strokeWidth={1.2}
                    strokeDasharray="4 10"
                    fill="none"
                    opacity={0.55}
                  />
                )}
                {showElectricalOverlay && (
                  <g transform={`translate(${mx}, ${(p1.y + p2.y) / 2})`}>
                    <rect x={-18} y={-8} width={36} height={14} rx={4} fill="var(--bg-elevated)" stroke={liveHigh ? 'var(--syn-ok)' : 'var(--border-bright)'} strokeWidth={0.8} opacity={0.92} />
                    <text x={0} y={2} textAnchor="middle" fill={liveHigh ? 'var(--syn-ok)' : 'var(--text-muted)'} fontSize="8.5" fontFamily="monospace">
                      {v1.toFixed(1)}V
                    </text>
                  </g>
                )}
              </g>
            );
          })}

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
          const def = getBoardDefinition(board.boardKind, customBoards);
          const isSel = selectedNodeId === board.id;
          const ledGpio = def.builtInLedGpio;
          const builtInPin = ledGpio !== undefined ? def.pins.find((p) => p.gpioNumber === ledGpio) : undefined;
          const builtInV = builtInPin ? telemetry.nodeVoltages[`${board.id}:${builtInPin.id}`] ?? 0 : 0;
          const builtInOn = builtInV >= 1.65;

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
                width: def.width,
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
              onMouseDown={(e) => {
                e.stopPropagation();
                onSelectNode(board.id);
                onSelectWire(null);
                setDragState({
                  kind: 'board',
                  id: board.id,
                  startX: e.clientX,
                  startY: e.clientY,
                  origX: board.x,
                  origY: board.y,
                });
              }}
              onTouchStart={(e) => {
                if (e.touches.length !== 1) return;
                e.stopPropagation();
                onSelectNode(board.id);
                onSelectWire(null);
                const t = e.touches[0];
                setDragState({
                  kind: 'board',
                  id: board.id,
                  startX: t.clientX,
                  startY: t.clientY,
                  origX: board.x,
                  origY: board.y,
                });
              }}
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
              {/* PCB USB / Antenna / Silicon Details */}
              {def.hasUsb && (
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
              {def.hasWifi && (
                <div
                  style={{
                    position: 'absolute',
                    top: 6,
                    right: 12,
                    fontSize: 9,
                    padding: '1px 5px',
                    borderRadius: 4,
                    background: 'var(--board-chip-bg)',
                    color: 'var(--board-ink)',
                  }}
                >
                  Wi-Fi
                </div>
              )}

              {/* Board Title & Mode Chip */}
              <div style={{ padding: '14px 18px 4px', textAlign: 'center', pointerEvents: 'none' }}>
                <div style={{ fontWeight: 700, fontSize: 12, color: 'var(--board-ink)', lineHeight: 1.2 }}>
                  {def.shortName}
                </div>
                <div style={{ fontSize: 9.5, color: 'var(--board-ink-muted)', marginTop: 2 }}>
                  {def.familyLabel}
                </div>
                <div style={{ marginTop: 5, display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                  <span className="chip" style={{ color: 'var(--chip-orange-fg)', fontSize: 9, padding: '1px 5px' }}>
                    {board.languageMode.toUpperCase()}
                  </span>
                  {board.firmwareBinary && (
                    <span className="chip chip-purple" style={{ color: 'var(--chip-purple-fg)', fontSize: 9, padding: '1px 5px' }}>
                      <FileCode2 size={9} /> HEX
                    </span>
                  )}
                </div>
              </div>

              {/* Central Silicon IC & Built-in LED */}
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
                <div style={{ fontSize: 8.5, color: 'var(--board-ink-muted)', fontWeight: 600 }}>MCU</div>
                <div style={{ fontSize: 8, color: 'var(--board-ink)' }}>{def.clockMhz}MHz</div>
                {ledGpio !== undefined && (
                  <div
                    style={{
                      marginTop: 4,
                      width: 8,
                      height: 8,
                      borderRadius: '50%',
                      background: builtInOn ? '#22c55e' : '#334155',
                      boxShadow: builtInOn ? '0 0 10px 3px #22c55e' : 'none',
                    }}
                    title={`Built-in LED (GPIO ${ledGpio})`}
                  />
                )}
              </div>

              {def.camera && (
                <CameraPreview spec={def.camera} state={peripheralState.cameras?.[board.id]} config={board.camera} />
              )}

              {/* Board Pins */}
              {def.pins.map((pin) => {
                const pos = getPinLocalXY(def.width, def.height, pin);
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
                    onMouseDown={(e) => e.stopPropagation()}
                    onTouchStart={(e) => e.stopPropagation()}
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
                      style={{
                        position: 'absolute',
                        top: -2,
                        [pin.side === 'left' ? 'left' : 'right']: 12,
                        fontSize: 8.8,
                        color: 'var(--board-ink)',
                        whiteSpace: 'nowrap',
                        pointerEvents: 'none',
                        fontFamily: 'monospace',
                      }}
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
          const def = getComponentDefinition(comp.kind, customComponents);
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
                pointerEvents: 'auto',
                cursor: 'grab',
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onOpenComponentProps?.(comp.id);
              }}
              onMouseDown={(e) => {
                e.stopPropagation();
                onSelectNode(comp.id);
                onSelectWire(null);
                setDragState({
                  kind: 'comp',
                  id: comp.id,
                  startX: e.clientX,
                  startY: e.clientY,
                  origX: comp.x,
                  origY: comp.y,
                });
              }}
              onTouchStart={(e) => {
                if (e.touches.length !== 1) return;
                e.stopPropagation();
                onSelectNode(comp.id);
                onSelectWire(null);
                const t = e.touches[0];
                setDragState({
                  kind: 'comp',
                  id: comp.id,
                  startX: t.clientX,
                  startY: t.clientY,
                  origX: comp.x,
                  origY: comp.y,
                });
              }}
            >
              {/* Component Body */}
              {renderComponentVisual(comp, def, props, state, isSel, peripheralState, telemetry.nodeVoltages, onUpdateCompProp, symbolStyle)}

              {/* Component Pins */}
              {def.pins.map((pin) => {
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
                      left: pos.x - 9,
                      top: pos.y - 9,
                      width: 18,
                      height: 18,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'crosshair',
                    }}
                    onMouseDown={(e) => e.stopPropagation()}
                    onTouchStart={(e) => e.stopPropagation()}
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

              {/* Label badge below component */}
              <div
                style={{
                  position: 'absolute',
                  top: def.height + 3,
                  left: 0,
                  right: 0,
                  textAlign: 'center',
                  fontSize: 10,
                  color: 'var(--text-main)',
                  pointerEvents: 'none',
                  whiteSpace: 'nowrap',
                }}
              >
                {comp.label || def.partNumber || def.name}
                {def.behavior === 'resistor' && comp.kind === 'resistor' && ` (${props.resistance ?? 220}Ω)`}
              </div>
            </div>
          );
        })}
      </div>

      {/* Brand watermark (decorative) */}
      <div aria-hidden style={{ position: 'absolute', right: 18, bottom: 18, opacity: 0.07, pointerEvents: 'none' }}>
        <BrandLogo variant="mono" size={72} title="" />
      </div>

      {/* Bottom-Center Floating Canvas Toolbar (compact on phones, full on tablet/desktop) */}
      <div className="canvas-floating-bar">
        {onOpenPicker && (
          <button className="btn btn-sm btn-primary" onClick={onOpenPicker} title="Add Hardware Part">
            <Plus size={12} /> {!isMobile && 'Part'}
          </button>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0 2px' }} title="Wire Color (click wire or start wiring)">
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
                }}
                title={`Wire Color ${col}`}
              />
            );
          })}
        </div>

        <button
          className={`btn btn-sm ${showElectricalOverlay ? 'btn-primary' : ''}`}
          onClick={() => onToggleElectricalOverlay?.()}
          title="Toggle Live Wire Voltage Overlay"
        >
          <Eye size={12} /> {!isMobile && 'V-Overlay'}
        </button>

        <button
          className={`btn btn-sm ${snapToGrid ? 'btn-primary' : ''}`}
          onClick={() => onToggleSnapToGrid?.()}
          title="Toggle 10px Grid Snap"
        >
          <Grid size={12} /> {!isMobile && 'Snap'}
        </button>

        {!isMobile && onOpenScope && (
          <button className="btn btn-sm" onClick={onOpenScope} title="Open 4-Ch Oscilloscope">
            <Activity size={12} /> Scope
          </button>
        )}

        {!isMobile && onOpenVerify && (
          <button className="btn btn-sm" onClick={onOpenVerify} title="Verify Circuit & Pre-Flight">
            <ShieldCheck size={12} color="#4ade80" />
          </button>
        )}

        <button className="btn btn-sm" disabled={!canUndo} onClick={() => onUndo?.()} title="Undo (Ctrl+Z)" aria-label="Undo">
          <Undo2 size={12} />
        </button>
        <button className="btn btn-sm" disabled={!canRedo} onClick={() => onRedo?.()} title="Redo (Ctrl+Y)" aria-label="Redo">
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
          onMouseDown={(e) => {
            e.stopPropagation();
            onUpdateProp(comp.id, 'pressed', true);
          }}
          onMouseUp={(e) => {
            e.stopPropagation();
            onUpdateProp(comp.id, 'pressed', false);
          }}
          onMouseLeave={() => {
            if (props.pressed) onUpdateProp(comp.id, 'pressed', false);
          }}
          onTouchStart={(e) => {
            // Finger on the button: press it, and keep the part from being dragged or the canvas from panning.
            e.stopPropagation();
            onUpdateProp(comp.id, 'pressed', true);
          }}
          onTouchEnd={(e) => {
            e.stopPropagation();
            e.preventDefault(); // no synthesized mouse events after the lift
            onUpdateProp(comp.id, 'pressed', false);
          }}
          onTouchCancel={(e) => {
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
        <span style={{ fontSize: 9, color: '#cbd5e1', marginTop: 4 }}>{closed ? 'CLOSED' : 'OPEN'}</span>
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
            fontSize: 10,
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
        <div style={{ fontSize: 10, color: '#fff', fontWeight: 700 }}>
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
    const v =
      comp.kind === 'multimeter-node'
        ? (nodeVoltages[`${comp.id}:VPLUS`] ?? 0) - (nodeVoltages[`${comp.id}:COM`] ?? 0)
        : nodeVoltages[`${comp.id}:IN`] ?? 0;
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
        <div style={{ fontSize: 9, color: '#94a3b8' }}>
          {comp.kind === 'multimeter-node' ? 'DMM DC' : 'PROBE'}
        </div>
        <div>{v.toFixed(2)} V</div>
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
            style={{ position: 'absolute', right: 8, bottom: 6, fontSize: 9.5, padding: '2px 6px', background: props.cardPresent ? '#16a34a' : '#1e293b' }}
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
        padding: '6px 16px',
        textAlign: 'center',
        boxShadow: '0 6px 16px rgba(0,0,0,0.4)',
      }}
    >
      <div style={{ fontSize: 10.5, fontWeight: 700, color: '#fff', lineHeight: 1.2 }}>
        {def.partNumber}
      </div>
      <div style={{ fontSize: 9, color: 'rgba(255,255,255,0.72)', marginTop: 2 }}>
        {def.category === 'Custom' ? 'Custom IC' : def.name.slice(0, 22)}
      </div>

      {/* Quick inline NFC card tap badge for PN532 / MFRC522 */}
      {(comp.kind === 'pn532-nfc' || comp.kind === 'mfrc522-rfid') && (
        <button
          type="button"
          className="btn btn-sm"
          style={{ marginTop: 6, fontSize: 9.5, padding: '2px 6px', background: props.cardPresent ? '#16a34a' : '#1e293b' }}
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
