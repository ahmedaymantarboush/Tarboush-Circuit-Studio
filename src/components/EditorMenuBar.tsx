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
import { makeEB } from '../services/editorBarStrings';
import { SpeedControl } from './SpeedControl';
import { EmulationBadge, type EmuLevel } from './EmulationBadge';

export type EditorLayoutMode = 'code' | 'both' | 'circuit';

interface Props {
  /** How the active board is simulated (real chip, simplified, limited). Omit to hide the badge. */
  getEmulationLevel?: () => EmuLevel | null | undefined;
  getEngine?: () => { kind: 'esp32sim' | 'interpreter' | 'generic-hex' | 'stopped'; name: string } | null | undefined;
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
  /** The frame's pacing snapshot, so the speed readout judges what the monitor panel judges. */
  pacing?: import('../simulation/pacing/verdict').PacingSnapshot | null;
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
  pacing,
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

  const t = makeEB(uiLang);
  const formattedTime = `${(simTimeMs / 1000).toFixed(2)}s`;

  if (isMobile) {
    return (
      <div className="editor-chrome" ref={menuRef}>
        <div className="editor-toolbar-row" style={{ gap: 5, padding: '4px 6px' }}>
          <button className={`btn btn-sm ${isRunning ? 'btn-danger' : 'btn-success'}`} onClick={onToggleRun}>
            {isRunning ? <Pause size={13} /> : <Play size={13} />}
            {isRunning ? t('stop') : t('run')}
          </button>
          <button className="btn btn-sm" onClick={onReset} title={t('tipReset')}>
            <RotateCcw size={12} />
          </button>
          <SpeedControl speed={simSpeed} onChange={onChangeSpeed} running={isRunning} achieved={achievedSpeed} pacing={pacing} compact lang={uiLang} />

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
          <button className="btn btn-sm btn-primary" onClick={onOpenPicker} title={t('tipAddPart')}>
            <Plus size={12} /> {t('addPart')}
          </button>
          {/* Same rule in the compact bar: no uploader for a board nothing defines. It has no label beyond its title,
              which is how it survived a label-based audit. */}
          {!activeBoardDef?.unresolved && (
          <button className="btn btn-sm" onClick={onOpenHexUpload} title={t('tipHex')}>
            {t('loadFirmware')}
          </button>
          )}
          <button className="btn btn-sm btn-warning" onClick={onOpenAiStudio} title={t('tipAi')}>
            <Sparkles size={12} /> {t('aiHelp')}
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
              {menuBtn('file', t('menuFile'))}
              {openMenu === 'file' && (
                <div className="dropdown-menu">
                  <button className="dropdown-item" onClick={() => { onNewWorkspace(); setOpenMenu(null); }}>{t('newWizard')}</button>
                  <button className="dropdown-item" onClick={() => { onNewAnalogWorkspace(); setOpenMenu(null); }}>{t('newAnalog')}</button>
                  <button className="dropdown-item" onClick={() => { onOpenUserProject(); setOpenMenu(null); }}>{t('openSample')}</button>
                  <button className="dropdown-item" onClick={() => { onNavigate('projects'); setOpenMenu(null); }}>{t('mySaved')}</button>
                  <button className="dropdown-item" onClick={() => { onOpenProjectDialog('computer'); setOpenMenu(null); }}>{t('openFolder')}</button>
                  <button className="dropdown-item" onClick={() => { onOpenProjectDialog('git'); setOpenMenu(null); }}>{t('openGit')}</button>
                  <button className="dropdown-item" onClick={() => { onOpenProjectDialog('public'); setOpenMenu(null); }}>{t('openPublic')}</button>
                  <button className="dropdown-item" disabled={!linkedLabel} onClick={() => { onSaveLinked(); setOpenMenu(null); }}>{linkedLabel ? t('saveTo', linkedLabel) : t('saveLinkedNone')}</button>
                  <div className="dropdown-sep" />
                  <label className="dropdown-item" style={{ cursor: 'pointer' }}>
                    <FolderOpen size={13} /> {t('importTcs')}
                    <input type="file" accept=".tcs,.vlx,.json" hidden onChange={(e) => { onImportTcs(e); setOpenMenu(null); }} />
                  </label>
                  <button className="dropdown-item" onClick={() => { onSaveToBrowser(); setOpenMenu(null); }}>{t('saveBrowser')}</button>
                  <button className="dropdown-item" onClick={() => { onSaveTcs(); setOpenMenu(null); }}>{t('downloadTcs')}</button>
                  <div className="dropdown-sep" />
                  <button className="dropdown-item" onClick={() => { onExportBom(); setOpenMenu(null); }}>{t('exportBom')}</button>
                  <button className="dropdown-item" onClick={() => { onExportPng(); setOpenMenu(null); }}>{t('exportPng')}</button>
                  <button className="dropdown-item" onClick={() => { onExportSvg(); setOpenMenu(null); }}>{t('exportSvg')}</button>
                  <button className="dropdown-item" onClick={() => { onExportSpice(); setOpenMenu(null); }}>{t('exportSpice')}</button>
                  <button className="dropdown-item" onClick={() => { onExportKicad(); setOpenMenu(null); }}>{t('exportKicad')}</button>
                  <button className="dropdown-item" onClick={() => { onExportReport(); setOpenMenu(null); }}>{t('exportReport')}</button>
                </div>
              )}
            </div>

            <div style={{ position: 'relative' }}>
              {menuBtn('edit', t('menuEdit'))}
              {openMenu === 'edit' && (
                <div className="dropdown-menu">
                  <button className="dropdown-item" disabled={!canUndo} onClick={() => { onUndo(); setOpenMenu(null); }}>{t('undoMenu')}</button>
                  <button className="dropdown-item" disabled={!canRedo} onClick={() => { onRedo(); setOpenMenu(null); }}>{t('redoMenu')}</button>
                  <div className="dropdown-sep" />
                  <button className="dropdown-item" onClick={() => { onFormatCode(); setOpenMenu(null); }}>{t('formatCode')}</button>
                  <button className="dropdown-item" onClick={() => { onAutoWireSelected(); setOpenMenu(null); }}>{t('autoWire')}</button>
                </div>
              )}
            </div>

            <div style={{ position: 'relative' }}>
              {menuBtn('view', t('menuView'))}
              {openMenu === 'view' && (
                <div className="dropdown-menu">
                  <button className="dropdown-item" onClick={() => { onChangeViewMode('code'); setOpenMenu(null); }}>
                    {viewMode === 'code' ? '✓ ' : '  '}{t('layoutCode')}
                  </button>
                  <button className="dropdown-item" onClick={() => { onChangeViewMode('both'); setOpenMenu(null); }}>
                    {viewMode === 'both' ? '✓ ' : '  '}{t('layoutSplit')}
                  </button>
                  <button className="dropdown-item" onClick={() => { onChangeViewMode('circuit'); setOpenMenu(null); }}>
                    {viewMode === 'circuit' ? '✓ ' : '  '}{t('layoutCircuit')}
                  </button>
                  <div className="dropdown-sep" />
                  <button className="dropdown-item" onClick={() => { onToggleExplorer(); setOpenMenu(null); }}>
                    {explorerOpen ? '✓ ' : '  '}{t('explorerSide')}
                  </button>
                  <button className="dropdown-item" onClick={() => { onToggleBottomDock(); setOpenMenu(null); }}>
                    {bottomDockOpen ? '✓ ' : '  '}{t('dockToggle')}
                  </button>
                  <button className="dropdown-item" onClick={() => { onToggleElectricalOverlay(); setOpenMenu(null); }}>
                    {showElectricalOverlay ? '✓ ' : '  '}{t('voltBadges')}
                  </button>
                  <button className="dropdown-item" onClick={() => { onToggleSnapToGrid(); setOpenMenu(null); }}>
                    {snapToGrid ? '✓ ' : '  '}{t('snapGrid')}
                  </button>
                </div>
              )}
            </div>

            <div style={{ position: 'relative' }}>
              {menuBtn('simulate', t('menuSimulate'))}
              {openMenu === 'simulate' && (
                <div className="dropdown-menu">
                  <button className="dropdown-item" onClick={() => { onCompile(); setOpenMenu(null); }}>{t('compileCheck')}</button>
                  <button className="dropdown-item" onClick={() => { onToggleRun(); setOpenMenu(null); }}>{isRunning ? t('stopSim') : t('runSim')}</button>
                  <button className="dropdown-item" onClick={() => { onStep(); setOpenMenu(null); }}>{t('step50')}</button>
                  <button className="dropdown-item" onClick={() => { onReset(); setOpenMenu(null); }}>{t('resetAll')}</button>
                  <div className="dropdown-sep" />
                  {onOpenNoise && <button className="dropdown-item" onClick={() => { onOpenNoise(); setOpenMenu(null); }}>{t('noise')}</button>}
                  <button className="dropdown-item" onClick={() => { onOpenVerify('verify'); setOpenMenu(null); }}>{t('preflight')}</button>
                  {!activeBoardDef?.unresolved && <button className="dropdown-item" onClick={() => { onOpenFlashUsb(); setOpenMenu(null); }}>{t('flashUsb')}</button>}
                </div>
              )}
            </div>

            <div style={{ position: 'relative' }}>
              {menuBtn('tools', t('menuTools'))}
              {openMenu === 'tools' && (
                <div className="dropdown-menu">
                  <button className="dropdown-item" onClick={() => { onOpenPicker(); setOpenMenu(null); }}>{t('addHw')}</button>
                  {!activeBoardDef?.unresolved && <button className="dropdown-item" onClick={() => { onOpenHexUpload(); setOpenMenu(null); }}>{t('uploadHex')}</button>}
                  {!activeBoardDef?.unresolved && <button className="dropdown-item" onClick={() => { onOpenSdkConfig(); setOpenMenu(null); }}>{t('sdkEditor')}</button>}
                  <button className="dropdown-item" onClick={() => { onOpenComponentStudio(); setOpenMenu(null); }}>{t('studioMenu')}</button>
                  <button className="dropdown-item" onClick={() => { onOpenCustomChip(); setOpenMenu(null); }}>{t('chipMenu')}</button>
                  <button className="dropdown-item" onClick={() => { onOpenToolchain(); setOpenMenu(null); }}>{t('toolchain')}</button>
                  {!activeBoardDef?.unresolved && <button className="dropdown-item" onClick={() => { onOpenLibraries(); setOpenMenu(null); }}>{t('libMenu')}</button>}
                  {!activeBoardDef?.unresolved && <button className="dropdown-item" onClick={() => { onOpenDatasheets(); setOpenMenu(null); }}>{t('dsMenu')}</button>}
                  {!activeBoardDef?.unresolved && <button className="dropdown-item" onClick={() => { onOpenIotGateway(); setOpenMenu(null); }}>{t('iotMenu')}</button>}
                  <button className="dropdown-item" onClick={() => { onOpenAiStudio(); setOpenMenu(null); }}>{t('aiMenu')}</button>
                  <button className="dropdown-item" onClick={() => { onNavigate('image-to-code'); setOpenMenu(null); }}>{t('oledMenu')}</button>
                </div>
              )}
            </div>

            <div style={{ position: 'relative' }}>
              {menuBtn('help', t('menuHelp'))}
              {openMenu === 'help' && (
                <div className="dropdown-menu">
                  <button className="dropdown-item" onClick={() => { onStartTour?.(); setOpenMenu(null); }}>{t('tour')}</button>
                  <button className="dropdown-item" onClick={() => { onOpenVerify('shortcuts'); setOpenMenu(null); }}>{t('shortcuts')}</button>
                  <button className="dropdown-item" onClick={() => { onNavigate('docs'); setOpenMenu(null); }}>{t('docsMenu')}</button>
                  <button className="dropdown-item" onClick={() => { onNavigate('examples'); setOpenMenu(null); }}>{t('examplesMenu')}</button>
                  <button className="dropdown-item" onClick={() => { onOpenExtras(); setOpenMenu(null); }}>{t('proMatrix')}</button>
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
              title={t('tipRename')}
            >
              {projectName}
            </button>
          )}
        </div>

        {/* Row 1 Right: Save, Share, Record, Split Layout */}
        <div className="toolbar-group">
          <button className="btn btn-sm" onClick={onSaveToBrowser} title={t('tipSave')}>
            <Save size={12} /> {t('save')}
          </button>
          <button className="btn btn-sm" onClick={onOpenShare} title={t('tipShare')}>
            <Share2 size={12} /> {t('share')}
          </button>
          <button className={`btn btn-sm ${isRecording ? 'btn-danger' : ''}`} onClick={onOpenRecord} title={t('tipRecord')}>
            <Video size={12} /> {isRecording ? t('recording') : t('record')}
          </button>

          <div style={{ display: 'flex', background: 'var(--bg-deep)', borderRadius: 7, padding: 2, border: '1px solid var(--border)' }}>
            <button
              className={`btn btn-sm ${viewMode === 'code' ? 'btn-primary' : ''}`}
              style={{ border: 'none', padding: '2px 8px' }}
              onClick={() => onChangeViewMode('code')}
            >
              <Code2 size={11} /> {t('viewCode')}
            </button>
            <button
              className={`btn btn-sm ${viewMode === 'both' ? 'btn-primary' : ''}`}
              style={{ border: 'none', padding: '2px 8px' }}
              onClick={() => onChangeViewMode('both')}
            >
              {t('viewSplit')}
            </button>
            <button
              className={`btn btn-sm ${viewMode === 'circuit' ? 'btn-primary' : ''}`}
              style={{ border: 'none', padding: '2px 8px' }}
              onClick={() => onChangeViewMode('circuit')}
            >
              <Activity size={11} /> {t('viewCircuit')}
            </button>
          </div>
        </div>
      </div>

      {/* ROW 2: DEDICATED EDITOR TOOLBAR + MULTI-BOARD DOCK PILLS + PRO ACTIONS */}
      <div className="editor-toolbar-row">
        {/* Left: Compile, Run, Timer, Step, Reset, Verify */}
        <div className="toolbar-group">
          <button className="btn btn-sm" onClick={onCompile} title={t('tipCompile')}>
            <Check size={13} color="#4ade80" /> {t('check')}
          </button>
          <button className={`btn btn-sm ${isRunning ? 'btn-danger' : 'btn-success'}`} onClick={onToggleRun}>
            {isRunning ? <Pause size={13} /> : <Play size={13} />}
            {isRunning ? t('stop') : t('compileRun')}
          </button>
          <span className="chip mono" title={t('tipClock')}>
            {formattedTime}
          </span>
          <button className="btn btn-sm" onClick={onStep} title={t('tipStep')}>
            <StepForward size={12} />
          </button>
          <button className="btn btn-sm" onClick={onReset} title={t('tipResetSim')}>
            <RotateCcw size={12} />
          </button>
          <button className="btn btn-sm" disabled={!canUndo} onClick={onUndo} title={t('tipUndo')} aria-label={t('undo')}>
            <Undo2 size={12} /> {t('undo')}
          </button>
          <button className="btn btn-sm" disabled={!canRedo} onClick={onRedo} title={t('tipRedo')} aria-label={t('redo')}>
            <Redo2 size={12} /> {t('redo')}
          </button>
          <SpeedControl speed={simSpeed} onChange={onChangeSpeed} running={isRunning} achieved={achievedSpeed} pacing={pacing} lang={uiLang} />
          <button className="btn btn-sm" onClick={() => onOpenVerify('verify')} title={t('tipPre')}>
            <ShieldCheck size={12} color="#4ade80" /> {t('checkCircuit')}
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
                title={def.unresolved ? def.name : `${def.name} (${b.languageMode.toUpperCase()})`}
              >
                <span style={{ width: 7, height: 7, borderRadius: '50%', background: active ? '#4ade80' : def.accentColor }} />
                <span>{def.shortName}</span>
                {!def.unresolved && (
                  <span className="chip" style={{ fontSize: 11, padding: '0 4px' }}>{b.languageMode.toUpperCase()}</span>
                )}
                <button
                  type="button"
                  className="board-settings-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenBoardOptions(b.id);
                  }}
                  style={{ background: 'transparent', border: 'none', padding: 1, display: 'inline-flex', alignItems: 'center', color: 'var(--text-muted)' }}
                  title={t('tipBoardSet')}
                >
                  <Settings size={11} />
                </button>
              </div>
            );
          })}
          <button className="btn btn-sm" onClick={onOpenPicker} title={t('tipAddBoard')}>
            <Plus size={11} /> {t('addBoard')}
          </button>
        </div>

        {/* Right: Quick Component, HEX, SDK, Custom Part, Datasheet, USB Flash, AI, Console */}
        <div className="toolbar-group">
          <button className="btn btn-sm btn-primary" onClick={onOpenPicker}>
            <Plus size={12} /> {t('addPart')}
          </button>
          {/* An unresolved board draws no control that configures a board: no uploader, no libraries for a language it
              does not run, no datasheet it has none of, no WebSerial flash for a board that is not there. */}
          {!activeBoardDef?.unresolved && (
          <button className="btn btn-sm" onClick={onOpenHexUpload}>
            <Upload size={12} /> {t('loadFirmware')}
          </button>
          )}
          {activeBoardDef && isEspBoard(activeBoardDef) && (
            <button className="btn btn-sm btn-warning" onClick={onOpenSdkConfig}>
              <Sliders size={11} /> {t('espSettings')}
            </button>
          )}
          {!activeBoardDef?.unresolved && (
          <button className="btn btn-sm" onClick={onOpenLibraries}>
            <Package size={12} /> {t('libraries')}
          </button>
          )}
          <button className="btn btn-sm" onClick={onOpenComponentStudio} title={t('tipBuildPart')}>
            <Wrench size={12} /> {t('buildPart')}
          </button>
          <button className="btn btn-sm" onClick={onOpenCustomChip} title={t('tipChip')}>
            <Cpu size={12} /> {t('buildChip')}
          </button>
          {!activeBoardDef?.unresolved && (
          <button className="btn btn-sm" onClick={onOpenDatasheets}>
            <BookOpen size={12} /> {t('datasheets')}
          </button>
          )}
          {!activeBoardDef?.unresolved && (
          <button className="btn btn-sm" onClick={onOpenFlashUsb} title={t('tipFlash')}>
            <Usb size={12} /> {t('sendToBoard')}
          </button>
          )}
          {/* Title-only control: gated here exactly as the Tools menu entry is, because a label-based audit cannot see it. */}
          {!activeBoardDef?.unresolved && (
          <button className="btn btn-sm" onClick={onOpenIotGateway} title={t('tipIot')}>
            <Wifi size={12} />
          </button>
          )}
          <button className="btn btn-sm btn-warning" onClick={onOpenAiStudio}>
            <Sparkles size={12} /> {t('aiHelp')}
          </button>
          <button
            className={`btn btn-sm ${bottomDockOpen ? 'btn-primary' : ''}`}
            onClick={onToggleBottomDock}
            title={t('tipDock')}
          >
            <Terminal size={12} />
          </button>
        </div>
      </div>
    </div>
  );
};
