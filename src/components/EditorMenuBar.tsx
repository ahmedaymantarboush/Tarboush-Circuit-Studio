import React, { useEffect, useRef, useState } from 'react';
import {
  Redo2,
  Undo2,
  Activity,
  BookOpen,
  Check,
  Code2,
  Cpu,
  FolderOpen,
  Package,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Save,
  Settings,
  Share2,
  ShieldCheck,
  Sliders,
  Sparkles,
  StepForward,
  Terminal,
  Upload,
  Usb,
  Video,
  Wifi,
  Wrench,
} from 'lucide-react';
import type { BoardDefinition, TcsBoard } from '../types/circuit';
import { getBoardDefinition, isEspBoard } from '../catalog/mcuCatalog';
import type { SiteRoute } from './SiteHeader';
import { PLAIN_LABELS } from '../services/plainLabels';
import { SpeedControl } from './SpeedControl';
import { EmulationBadge, type EmuLevel } from './EmulationBadge';

export type EditorLayoutMode = 'code' | 'both' | 'circuit';

interface Props {
  /** How the active board is simulated (real chip, simplified, limited). Omit to hide the badge. */
  getEmulationLevel?: () => EmuLevel | null | undefined;
  getEngine?: () => { kind: 'esp32sim' | 'interpreter' | 'generic-hex'; name: string } | null | undefined;
  uiLang?: string;
  projectName: string;
  isMobile?: boolean;
  onRenameProject: (nextName: string) => void;
  boards: TcsBoard[];
  activeBoardId: string;
  customBoards: BoardDefinition[];
  isRunning: boolean;
  isRecording: boolean;
  simTimeMs: number;
  simSpeed: number;
  achievedSpeed: number | null;
  viewMode: EditorLayoutMode;
  explorerOpen: boolean;
  bottomDockOpen: boolean;
  showElectricalOverlay: boolean;
  snapToGrid: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onSelectBoard: (boardId: string) => void;
  onOpenBoardOptions: (boardId: string) => void;
  onNavigate: (route: SiteRoute) => void;
  onCompile: () => void;
  onToggleRun: () => void;
  onStep: () => void;
  onReset: () => void;
  onChangeSpeed: (s: number) => void;
  onChangeViewMode: (m: EditorLayoutMode) => void;
  onToggleExplorer: () => void;
  onToggleBottomDock: () => void;
  onToggleElectricalOverlay: () => void;
  onToggleSnapToGrid: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onFormatCode: () => void;
  onNewWorkspace: () => void;
  onNewAnalogWorkspace: () => void;
  onOpenUserProject: () => void;
  onSaveToBrowser: () => void;
  onImportTcs: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onOpenProjectDialog: (tab: 'computer' | 'git' | 'public') => void;
  onOpenToolchain: () => void;
  /** Set when the open project is linked to a folder / repo; enables Save. */
  linkedLabel?: string;
  onSaveLinked: () => void;
  onSaveTcs: () => void;
  onExportBom: () => void;
  onExportSvg: () => void;
  onExportPng: () => void;
  onExportSpice: () => void;
  onExportKicad: () => void;
  onExportReport: () => void;
  onAutoWireSelected: () => void;
  onOpenPicker: () => void;
  onOpenHexUpload: () => void;
  onOpenSdkConfig: () => void;
  onOpenComponentStudio: () => void;
  onOpenCustomChip: () => void;
  onOpenLibraries: () => void;
  onOpenDatasheets: () => void;
  onOpenIotGateway: () => void;
  onOpenAiStudio: () => void;
  onOpenExtras: () => void;
  onOpenVerify: (initialTab?: 'verify' | 'shortcuts') => void;
  onOpenShare: () => void;
  onOpenFlashUsb: () => void;
  onOpenNoise?: () => void;
  onOpenRecord: () => void;
  /** Opens the first-run guided tour. */
  onStartTour?: () => void;
}

export const EditorMenuBar: React.FC<Props> = ({
  projectName,
  isMobile = false,
  getEmulationLevel,
  getEngine,
  uiLang,
  onRenameProject,
  boards,
  activeBoardId,
  customBoards,
  isRunning,
  isRecording,
  simTimeMs,
  simSpeed,
  achievedSpeed,
  viewMode,
  explorerOpen,
  bottomDockOpen,
  showElectricalOverlay,
  snapToGrid,
  canUndo,
  canRedo,
  onSelectBoard,
  onOpenBoardOptions,
  onNavigate,
  onCompile,
  onToggleRun,
  onStep,
  onReset,
  onChangeSpeed,
  onChangeViewMode,
  onToggleExplorer,
  onToggleBottomDock,
  onToggleElectricalOverlay,
  onToggleSnapToGrid,
  onUndo,
  onRedo,
  onFormatCode,
  onNewWorkspace,
  onNewAnalogWorkspace,
  onOpenUserProject,
  onSaveToBrowser,
  onImportTcs,
  onOpenProjectDialog,
  onOpenToolchain,
  linkedLabel,
  onSaveLinked,
  onSaveTcs,
  onExportBom,
  onExportSvg,
  onExportPng,
  onExportSpice,
  onExportKicad,
  onExportReport,
  onAutoWireSelected,
  onOpenPicker,
  onOpenHexUpload,
  onOpenSdkConfig,
  onOpenComponentStudio,
  onOpenCustomChip,
  onOpenLibraries,
  onOpenDatasheets,
  onOpenIotGateway,
  onOpenAiStudio,
  onOpenExtras,
  onOpenVerify,
  onOpenShare,
  onOpenFlashUsb,
  onOpenNoise,
  onOpenRecord,
  onStartTour,
}) => {
  const [openMenu, setOpenMenu] = useState<'file' | 'edit' | 'view' | 'simulate' | 'tools' | 'help' | null>(null);
  const [editingTitle, setEditingTitle] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const activeBoard = boards.find((b) => b.id === activeBoardId) ?? boards[0];
  const activeBoardDef = activeBoard ? getBoardDefinition(activeBoard.boardKind, customBoards, activeBoard.revision) : undefined;

  useEffect(() => {
    if (!openMenu) return;
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setOpenMenu(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [openMenu]);

  const menuBtn = (id: 'file' | 'edit' | 'view' | 'simulate' | 'tools' | 'help', label: string) => (
    <button
      className={`tab-btn ${openMenu === id ? 'active' : ''}`}
      style={{ padding: '4px 9px', fontSize: 11.5 }}
      onClick={() => setOpenMenu(openMenu === id ? null : id)}
      onMouseEnter={() => {
        if (openMenu && openMenu !== id) setOpenMenu(id);
      }}
    >
      {label}
    </button>
  );

  const formattedTime = `${(simTimeMs / 1000).toFixed(2)}s`;

  if (isMobile) {
    return (
      <div className="editor-chrome" ref={menuRef}>
        <div className="editor-toolbar-row" style={{ gap: 5, padding: '4px 6px' }}>
          <button className={`btn btn-sm ${isRunning ? 'btn-danger' : 'btn-success'}`} onClick={onToggleRun}>
            {isRunning ? <Pause size={13} /> : <Play size={13} />}
            {isRunning ? 'Stop' : 'Run'}
          </button>
          <button className="btn btn-sm" onClick={onReset} title="Reset">
            <RotateCcw size={12} />
          </button>
          <SpeedControl speed={simSpeed} onChange={onChangeSpeed} running={isRunning} achieved={achievedSpeed} compact />

          {boards.length > 0 && (
            <select
              className="select"
              style={{ flex: '1 1 150px', minWidth: 150, fontSize: 11, padding: '3px 5px' }}
              value={activeBoardId}
              onChange={(e) => onSelectBoard(e.target.value)}
            >
              {boards.map((b) => {
                const def = getBoardDefinition(b.boardKind, customBoards, b.revision);
                return (
                  <option key={b.id} value={b.id}>
                    {def.shortName} ({b.languageMode.toUpperCase()})
                  </option>
                );
              })}
            </select>
          )}

          {getEmulationLevel && <EmulationBadge getLevel={getEmulationLevel} getEngine={getEngine} lang={uiLang} />}
          <button className="btn btn-sm btn-primary" onClick={onOpenPicker} title="Add Part">
            <Plus size={12} /> {PLAIN_LABELS.addPart}
          </button>
          <button className="btn btn-sm" onClick={onOpenHexUpload} title="Load a firmware file (.hex)">
            {PLAIN_LABELS.loadFirmware}
          </button>
          <button className="btn btn-sm btn-warning" onClick={onOpenAiStudio} title="AI Assistant">
            <Sparkles size={12} /> {PLAIN_LABELS.aiHelp}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="editor-chrome" ref={menuRef}>
      {/* ROW 1: MENU BAR + PROJECT TITLE + WORKSPACE ACTIONS + LAYOUT SWITCHER */}
      <div className="editor-menubar-row">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            <div style={{ position: 'relative' }}>
              {menuBtn('file', 'File')}
              {openMenu === 'file' && (
                <div className="dropdown-menu">
                  <button className="dropdown-item" onClick={() => { onNewWorkspace(); setOpenMenu(null); }}>New Workspace Wizard...</button>
                  <button className="dropdown-item" onClick={() => { onNewAnalogWorkspace(); setOpenMenu(null); }}>New Pure Analog SPICE Circuit</button>
                  <button className="dropdown-item" onClick={() => { onOpenUserProject(); setOpenMenu(null); }}>Open my-test-project (ESP32-S3)</button>
                  <button className="dropdown-item" onClick={() => { onNavigate('projects'); setOpenMenu(null); }}>My Saved Projects & Custom Parts</button>
                  <button className="dropdown-item" onClick={() => { onOpenProjectDialog('computer'); setOpenMenu(null); }}>Open Project from Folder…</button>
                  <button className="dropdown-item" onClick={() => { onOpenProjectDialog('git'); setOpenMenu(null); }}>Open from GitHub / Git (clone, commit, push)…</button>
                  <button className="dropdown-item" onClick={() => { onOpenProjectDialog('public'); setOpenMenu(null); }}>Open Public GitHub Repo (read-only)…</button>
                  <button className="dropdown-item" disabled={!linkedLabel} onClick={() => { onSaveLinked(); setOpenMenu(null); }}>{linkedLabel ? `Save to ${linkedLabel}` : 'Save to linked folder / repo'}</button>
                  <div className="dropdown-sep" />
                  <label className="dropdown-item" style={{ cursor: 'pointer' }}>
                    <FolderOpen size={13} /> Import .TCS / .JSON Project...
                    <input type="file" accept=".tcs,.vlx,.json" hidden onChange={(e) => { onImportTcs(e); setOpenMenu(null); }} />
                  </label>
                  <button className="dropdown-item" onClick={() => { onSaveToBrowser(); setOpenMenu(null); }}>Save Project to Browser (Ctrl+S)</button>
                  <button className="dropdown-item" onClick={() => { onSaveTcs(); setOpenMenu(null); }}>Download Project (.TCS)</button>
                  <div className="dropdown-sep" />
                  <button className="dropdown-item" onClick={() => { onExportBom(); setOpenMenu(null); }}>Export BOM (.CSV → Mouser/DigiKey)</button>
                  <button className="dropdown-item" onClick={() => { onExportPng(); setOpenMenu(null); }}>Export Schematic Image (.PNG)</button>
                  <button className="dropdown-item" onClick={() => { onExportSvg(); setOpenMenu(null); }}>Export Schematic Vector (.SVG)</button>
                  <button className="dropdown-item" onClick={() => { onExportSpice(); setOpenMenu(null); }}>Export SPICE Netlist (.CIR)</button>
                  <button className="dropdown-item" onClick={() => { onExportKicad(); setOpenMenu(null); }}>Export KiCad Netlist (.NET)</button>
                  <button className="dropdown-item" onClick={() => { onExportReport(); setOpenMenu(null); }}>Export Engineering Report (.MD)</button>
                </div>
              )}
            </div>

            <div style={{ position: 'relative' }}>
              {menuBtn('edit', 'Edit')}
              {openMenu === 'edit' && (
                <div className="dropdown-menu">
                  <button className="dropdown-item" disabled={!canUndo} onClick={() => { onUndo(); setOpenMenu(null); }}>Undo Circuit Change (Ctrl+Z)</button>
                  <button className="dropdown-item" disabled={!canRedo} onClick={() => { onRedo(); setOpenMenu(null); }}>Redo Circuit Change (Ctrl+Y)</button>
                  <div className="dropdown-sep" />
                  <button className="dropdown-item" onClick={() => { onFormatCode(); setOpenMenu(null); }}>Format Active Source Code</button>
                  <button className="dropdown-item" onClick={() => { onAutoWireSelected(); setOpenMenu(null); }}>Smart Auto-Wire Selected Part (W)</button>
                </div>
              )}
            </div>

            <div style={{ position: 'relative' }}>
              {menuBtn('view', 'View')}
              {openMenu === 'view' && (
                <div className="dropdown-menu">
                  <button className="dropdown-item" onClick={() => { onChangeViewMode('code'); setOpenMenu(null); }}>
                    {viewMode === 'code' ? '✓ ' : '  '}Layout: Code IDE Only
                  </button>
                  <button className="dropdown-item" onClick={() => { onChangeViewMode('both'); setOpenMenu(null); }}>
                    {viewMode === 'both' ? '✓ ' : '  '}Layout: Split (Code + Circuit)
                  </button>
                  <button className="dropdown-item" onClick={() => { onChangeViewMode('circuit'); setOpenMenu(null); }}>
                    {viewMode === 'circuit' ? '✓ ' : '  '}Layout: Full Canvas Circuit
                  </button>
                  <div className="dropdown-sep" />
                  <button className="dropdown-item" onClick={() => { onToggleExplorer(); setOpenMenu(null); }}>
                    {explorerOpen ? '✓ ' : '  '}File Explorer Sidebar
                  </button>
                  <button className="dropdown-item" onClick={() => { onToggleBottomDock(); setOpenMenu(null); }}>
                    {bottomDockOpen ? '✓ ' : '  '}Compiler & Instruments Dock
                  </button>
                  <button className="dropdown-item" onClick={() => { onToggleElectricalOverlay(); setOpenMenu(null); }}>
                    {showElectricalOverlay ? '✓ ' : '  '}Live Voltage Badges on Wires
                  </button>
                  <button className="dropdown-item" onClick={() => { onToggleSnapToGrid(); setOpenMenu(null); }}>
                    {snapToGrid ? '✓ ' : '  '}Snap Components to Grid
                  </button>
                </div>
              )}
            </div>

            <div style={{ position: 'relative' }}>
              {menuBtn('simulate', 'Simulate')}
              {openMenu === 'simulate' && (
                <div className="dropdown-menu">
                  <button className="dropdown-item" onClick={() => { onCompile(); setOpenMenu(null); }}>Compile & Check Syntax</button>
                  <button className="dropdown-item" onClick={() => { onToggleRun(); setOpenMenu(null); }}>{isRunning ? 'Stop Simulation' : 'Run Simulation (Space)'}</button>
                  <button className="dropdown-item" onClick={() => { onStep(); setOpenMenu(null); }}>Step +50 ms</button>
                  <button className="dropdown-item" onClick={() => { onReset(); setOpenMenu(null); }}>Reset All MCUs & SPICE</button>
                  <div className="dropdown-sep" />
                  {onOpenNoise && <button className="dropdown-item" onClick={() => { onOpenNoise(); setOpenMenu(null); }}>Realistic noise…</button>}
                  <button className="dropdown-item" onClick={() => { onOpenVerify('verify'); setOpenMenu(null); }}>Pre-Flight Circuit Verification</button>
                  <button className="dropdown-item" onClick={() => { onOpenFlashUsb(); setOpenMenu(null); }}>Flash Real Board via WebSerial USB</button>
                </div>
              )}
            </div>

            <div style={{ position: 'relative' }}>
              {menuBtn('tools', 'Tools')}
              {openMenu === 'tools' && (
                <div className="dropdown-menu">
                  <button className="dropdown-item" onClick={() => { onOpenPicker(); setOpenMenu(null); }}>Add Hardware Part or Board...</button>
                  <button className="dropdown-item" onClick={() => { onOpenHexUpload(); setOpenMenu(null); }}>Upload .HEX / .UF2 / .BIN / .ELF...</button>
                  <button className="dropdown-item" onClick={() => { onOpenSdkConfig(); setOpenMenu(null); }}>ESP-IDF sdkconfig Editor...</button>
                  <button className="dropdown-item" onClick={() => { onOpenComponentStudio(); setOpenMenu(null); }}>Visual Component Studio (Add / Edit)</button>
                  <button className="dropdown-item" onClick={() => { onOpenCustomChip(); setOpenMenu(null); }}>Custom Chip Builder (.chip.json + C)</button>
                  <button className="dropdown-item" onClick={() => { onOpenToolchain(); setOpenMenu(null); }}>Toolchain &amp; Third-Party Paths…</button>
                  <button className="dropdown-item" onClick={() => { onOpenLibraries(); setOpenMenu(null); }}>Library Manager + .ZIP / .H Upload</button>
                  <button className="dropdown-item" onClick={() => { onOpenDatasheets(); setOpenMenu(null); }}>Live Internet Datasheet Browser</button>
                  <button className="dropdown-item" onClick={() => { onOpenIotGateway(); setOpenMenu(null); }}>Wi-Fi & MQTT IoT Gateway</button>
                  <button className="dropdown-item" onClick={() => { onOpenAiStudio(); setOpenMenu(null); }}>AI Circuit Agent & Tutor</button>
                  <button className="dropdown-item" onClick={() => { onNavigate('image-to-code'); setOpenMenu(null); }}>OLED Image-to-Code Converter</button>
                </div>
              )}
            </div>

            <div style={{ position: 'relative' }}>
              {menuBtn('help', 'Help')}
              {openMenu === 'help' && (
                <div className="dropdown-menu">
                  <button className="dropdown-item" onClick={() => { onStartTour?.(); setOpenMenu(null); }}>Take the tour</button>
                  <button className="dropdown-item" onClick={() => { onOpenVerify('shortcuts'); setOpenMenu(null); }}>Keyboard Shortcuts</button>
                  <button className="dropdown-item" onClick={() => { onNavigate('docs'); setOpenMenu(null); }}>Documentation & SDK Guides</button>
                  <button className="dropdown-item" onClick={() => { onNavigate('examples'); setOpenMenu(null); }}>16+ Circuit Examples</button>
                  <button className="dropdown-item" onClick={() => { onOpenExtras(); setOpenMenu(null); }}>Pro Studio Feature Matrix</button>
                </div>
              )}
            </div>
          </div>

          <span style={{ color: 'var(--text-faint)' }}>|</span>

          {editingTitle ? (
            <input
              className="input"
              style={{ width: 190, padding: '3px 7px', fontSize: 12 }}
              value={projectName}
              autoFocus
              onChange={(e) => onRenameProject(e.target.value)}
              onBlur={() => setEditingTitle(false)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') setEditingTitle(false);
              }}
            />
          ) : (
            <button
              className="btn btn-sm"
              style={{ border: 'none', background: 'transparent', fontWeight: 700, padding: '2px 6px' }}
              onClick={() => setEditingTitle(true)}
              title="Click to rename project"
            >
              {projectName}
            </button>
          )}
        </div>

        {/* Row 1 Right: Save, Share, Record, Split Layout */}
        <div className="toolbar-group">
          <button className="btn btn-sm" onClick={onSaveToBrowser} title="Save to Browser & Local Workspace (Ctrl+S)">
            <Save size={12} /> Save
          </button>
          <button className="btn btn-sm" onClick={onOpenShare} title="Share URL & Embed Iframe">
            <Share2 size={12} /> Share
          </button>
          <button className={`btn btn-sm ${isRecording ? 'btn-danger' : ''}`} onClick={onOpenRecord} title="Record Simulation Telemetry & Snapshot">
            <Video size={12} /> {isRecording ? 'Recording...' : 'Record'}
          </button>

          <div style={{ display: 'flex', background: 'var(--bg-deep)', borderRadius: 7, padding: 2, border: '1px solid var(--border)' }}>
            <button
              className={`btn btn-sm ${viewMode === 'code' ? 'btn-primary' : ''}`}
              style={{ border: 'none', padding: '2px 8px' }}
              onClick={() => onChangeViewMode('code')}
            >
              <Code2 size={11} /> Code
            </button>
            <button
              className={`btn btn-sm ${viewMode === 'both' ? 'btn-primary' : ''}`}
              style={{ border: 'none', padding: '2px 8px' }}
              onClick={() => onChangeViewMode('both')}
            >
              Split
            </button>
            <button
              className={`btn btn-sm ${viewMode === 'circuit' ? 'btn-primary' : ''}`}
              style={{ border: 'none', padding: '2px 8px' }}
              onClick={() => onChangeViewMode('circuit')}
            >
              <Activity size={11} /> Circuit
            </button>
          </div>
        </div>
      </div>

      {/* ROW 2: DEDICATED EDITOR TOOLBAR + MULTI-BOARD DOCK PILLS + PRO ACTIONS */}
      <div className="editor-toolbar-row">
        {/* Left: Compile, Run, Timer, Step, Reset, Verify */}
        <div className="toolbar-group">
          <button className="btn btn-sm" onClick={onCompile} title="Compile Firmware & Validate Netlist">
            <Check size={13} color="#4ade80" /> {PLAIN_LABELS.check}
          </button>
          <button className={`btn btn-sm ${isRunning ? 'btn-danger' : 'btn-success'}`} onClick={onToggleRun}>
            {isRunning ? <Pause size={13} /> : <Play size={13} />}
            {isRunning ? 'Stop' : 'Compile & Run'}
          </button>
          <span className="chip mono" title="Simulated MCU Clock">
            {formattedTime}
          </span>
          <button className="btn btn-sm" onClick={onStep} title="Step +50ms">
            <StepForward size={12} />
          </button>
          <button className="btn btn-sm" onClick={onReset} title="Reset Simulation">
            <RotateCcw size={12} />
          </button>
          <button className="btn btn-sm" disabled={!canUndo} onClick={onUndo} title="Undo (Ctrl+Z)" aria-label={PLAIN_LABELS.undo}>
            <Undo2 size={12} /> {PLAIN_LABELS.undo}
          </button>
          <button className="btn btn-sm" disabled={!canRedo} onClick={onRedo} title="Redo (Ctrl+Y)" aria-label={PLAIN_LABELS.redo}>
            <Redo2 size={12} /> {PLAIN_LABELS.redo}
          </button>
          <SpeedControl speed={simSpeed} onChange={onChangeSpeed} running={isRunning} achieved={achievedSpeed} />
          <button className="btn btn-sm" onClick={() => onOpenVerify('verify')} title="Pre-Flight Electrical Verification">
            <ShieldCheck size={12} color="#4ade80" /> {PLAIN_LABELS.checkCircuit}
          </button>
        </div>

        {/* Center: Multi-Board Dock Pills */}
        <div className="board-dock-strip">
          {getEmulationLevel && <EmulationBadge getLevel={getEmulationLevel} getEngine={getEngine} lang={uiLang} />}
          {boards.map((b) => {
            const def = getBoardDefinition(b.boardKind, customBoards, b.revision);
            const active = b.id === activeBoardId;
            return (
              <div
                key={b.id}
                className={`board-dock-pill ${active ? 'active' : ''}`}
                onClick={() => onSelectBoard(b.id)}
                title={`${def.name} (${b.languageMode.toUpperCase()})`}
              >
                <span style={{ width: 7, height: 7, borderRadius: '50%', background: active ? '#4ade80' : def.accentColor }} />
                <span>{def.shortName}</span>
                <span className="chip" style={{ fontSize: 9, padding: '0 4px' }}>{b.languageMode.toUpperCase()}</span>
                <button
                  type="button"
                  className="board-settings-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenBoardOptions(b.id);
                  }}
                  style={{ background: 'transparent', border: 'none', padding: 1, display: 'inline-flex', alignItems: 'center', color: 'var(--text-muted)' }}
                  title="Board Settings"
                >
                  <Settings size={11} />
                </button>
              </div>
            );
          })}
          <button className="btn btn-sm" onClick={onOpenPicker} title="Add Another MCU Board to Multi-Board Simulation">
            <Plus size={11} /> {PLAIN_LABELS.addBoard}
          </button>
        </div>

        {/* Right: Quick Component, HEX, SDK, Custom Part, Datasheet, USB Flash, AI, Console */}
        <div className="toolbar-group">
          <button className="btn btn-sm btn-primary" onClick={onOpenPicker}>
            <Plus size={12} /> {PLAIN_LABELS.addPart}
          </button>
          <button className="btn btn-sm" onClick={onOpenHexUpload}>
            <Upload size={12} /> {PLAIN_LABELS.loadFirmware}
          </button>
          {activeBoardDef && isEspBoard(activeBoardDef) && (
            <button className="btn btn-sm btn-warning" onClick={onOpenSdkConfig}>
              <Sliders size={11} /> {PLAIN_LABELS.espSettings}
            </button>
          )}
          <button className="btn btn-sm" onClick={onOpenLibraries}>
            <Package size={12} /> {PLAIN_LABELS.libraries}
          </button>
          <button className="btn btn-sm" onClick={onOpenComponentStudio} title="Easy Component Builder & Editor">
            <Wrench size={12} /> {PLAIN_LABELS.buildPart}
          </button>
          <button className="btn btn-sm" onClick={onOpenCustomChip} title="Custom IC Chip Builder">
            <Cpu size={12} /> {PLAIN_LABELS.buildChip}
          </button>
          <button className="btn btn-sm" onClick={onOpenDatasheets}>
            <BookOpen size={12} /> {PLAIN_LABELS.datasheets}
          </button>
          <button className="btn btn-sm" onClick={onOpenFlashUsb} title="Flash Real Board over WebSerial USB">
            <Usb size={12} /> {PLAIN_LABELS.sendToBoard}
          </button>
          <button className="btn btn-sm" onClick={onOpenIotGateway} title="Virtual Wi-Fi & MQTT Gateway">
            <Wifi size={12} />
          </button>
          <button className="btn btn-sm btn-warning" onClick={onOpenAiStudio}>
            <Sparkles size={12} /> {PLAIN_LABELS.aiHelp}
          </button>
          <button
            className={`btn btn-sm ${bottomDockOpen ? 'btn-primary' : ''}`}
            onClick={onToggleBottomDock}
            title="Toggle Output Console & Oscilloscope Dock"
          >
            <Terminal size={12} />
          </button>
        </div>
      </div>
    </div>
  );
};
