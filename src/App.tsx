import { makeEB } from './services/editorBarStrings';
import { formatWhen, makeTT, describeError, sayNotice, switchToast, type ToastNotice } from './services/toastStrings';
import { OpenNotices } from './components/OpenNotices';
import { familyOf, switchModule } from './parts/moduleFamilies';
import { SpeedMeter } from './simulation/simSpeed';
import { AppliedClock } from './simulation/pacing/applied';
import { paceFrame } from './simulation/pacing/frame';
import { FrameGovernor } from './simulation/pacing/governor';
import type { PacingSnapshot } from './simulation/pacing/verdict';
import { FolderTreePanel } from './components/FolderTreePanel';
import { RadioPanel, type RadioSource } from './components/RadioPanel';
import { RadioHub } from './services/radioHub';
import { NoisePanel } from './components/NoisePanel';
import { getNoise, withNoise } from './services/simulationSettings';
import { GitHubPanel } from './components/GitHubPanel';
import { useFolderWorkspace } from './hooks/useFolderWorkspace';
import { buildShareUrl, decodeSharePayload, readSharePayload, shareLinkNotice } from './services/shareLink';
import { getDesktopGit } from './services/githubBridge';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { startEsp32sim } from './simulation/esp32sim/startup';
import {
  Activity,
  BookOpen,
  CheckCircle2,
  Code2,
  Cpu,
  Download,
  Edit3,
  FileCode2,
  HardDrive,
  Package,
  Plus,
  Hammer,
  Save,
  Share2,
  ShieldCheck,
  Sliders,
  Smartphone,
  Sparkles,
  Terminal,
  Upload,
  Usb,
  Video,
  Wand2,
  Wifi,
  Wrench,
  Zap,
} from 'lucide-react';
import type {
  BoardDefinition,
  CircuitTelemetry,
  ComponentDefinition,
  CpuDebugSnapshot,
  EspSdkConfig,
  FirmwareBinaryInfo,
  LanguageMode,
  ProtocolEvent,
  TcsBoard,
  TcsComponent,
  TcsFile,
  TcsProject,
} from './types/circuit';
import {
  MCU_CATALOG,
  getBoardDefinition,
  getDefaultSdkConfig,
  getStarterTemplatesForBoard,
  getStarterTemplatesForProjectBoard,
  isEspBoard,
  unknownBoardKindMessage,
} from './catalog/mcuCatalog';
import {
  COMPONENT_CATALOG,
  getComponentDefinition,
} from './catalog/componentCatalog';
import {
  SimulationEngine,
  type LogicSample,
  type PeripheralVisualState,
  type ScopeSample,
} from './simulation/simulationEngine';
import { autoParseFirmwareBytes } from './simulation/firmwareParsers';
import {
  exportBomCsv,
  exportKicadNetlist,
  exportMarkdownReport,
  exportSchematicSvg,
  exportSpiceNetlist,
  generateFirmwareForCircuit,
  normalizeTcsProject,
  projectVersionRefusal,
  smartAutoWireComponent,
} from './services/exportService';
import { DEMO_PROJECTS, getWorkspaceUserProject } from './services/demoProjects';
import { CircuitCanvas } from './components/CircuitCanvas';
import { BottomDock, type DockTab } from './components/BottomDock';
import { DatasheetModal } from './components/DatasheetModal';
import { ComponentStudioModal } from './components/ComponentStudioModal';
import { HexUploadModal } from './components/HexUploadModal';
import { SdkConfigModal } from './components/SdkConfigModal';
import { IdfBuildModal } from './components/IdfBuildModal';
import { ArduinoBuildModal } from './components/ArduinoBuildModal';
import { ExtrasShowcaseModal } from './components/ExtrasShowcaseModal';
import { SiteHeader, type SiteRoute, type UiLang } from './components/SiteHeader';
import { EditorMenuBar, type EditorLayoutMode } from './components/EditorMenuBar';
import { SyntaxCodeEditor } from './components/SyntaxCodeEditor';
import { ComponentPickerModal } from './components/ComponentPickerModal';
import { LibraryManagerModal } from './components/LibraryManagerModal';
import { CustomChipModal } from './components/CustomChipModal';
import { AiAssistantModal } from './components/AiAssistantModal';
import { AiAgentPanel } from './components/AiAgentPanel';
import { MonitorPanel } from './components/MonitorPanel';
import { ToolchainModal } from './components/ToolchainModal';
import { OpenProjectModal, type ProjectLink } from './components/OpenProjectModal';
import { folders as studioFolders } from './services/studioBackend';
import { saveProjectToHandle } from './services/projectFolders';
import { buildReport } from './services/buildReport';
import { needsRebuildOnRun } from './services/runControl';
import { saveDraft, loadDraft, trySetItem } from './services/autosave';
import { importHostDevices, exportHostDevices, onHostDevicesChange } from './services/hostPrefs';
import { resolveShortcut } from './services/shortcuts';
import { IotGatewayModal } from './components/IotGatewayModal';
import {
  BoardOptionsModal,
  CircuitVerificationModal,
  NewProjectDialog,
  RecordSimModal,
  ShareEmbedModal,
  WebSerialFlashModal,
} from './components/EditorExtraModals';
import type { ChatMessage } from './services/ai/types';
import { loadHistory, saveHistory } from './services/ai/history';
import { applyIfComplete, computeAiPreview } from './services/ai/applyGuard';
import { changedLineNumbers, diffFiles, type FileChange } from './services/ai/changes';
import type { SymbolStyle } from './components/PartArt';
import { PropertiesModal, PropertyControl } from './components/PropertiesModal';
import { getPropertyFields } from './catalog/propertySchemas';
import { InteractiveCliTerminal, VirtualFileSystemPanel } from './components/LinuxAndFsPanels';
import { LandingPage } from './pages/LandingPage';
import { ExamplesPage } from './pages/ExamplesPage';
import { BoardSimulatorsPage } from './pages/BoardSimulatorsPage';
import { ImageToCodePage } from './pages/ImageToCodePage';
import { DocsPage } from './pages/DocsPage';
import { PricingPage } from './pages/PricingPage';
import { ClassroomPage } from './pages/ClassroomPage';
import { MyProjectsPage, type SavedWorkspaceEntry } from './pages/MyProjectsPage';
import { BlogPage } from './pages/BlogPage';
import { AboutPage } from './pages/AboutPage';
import { AppsDownloadPage } from './pages/AppsDownloadPage';
import { pushHistory } from './canvas/history';
import { createPartsMemory, partsForStep, recordPartsStep } from './services/ai/partsUndo';
import { GuidedTour, shouldAutoStartTour } from './components/GuidedTour';
import { HostLiveBadge } from './components/HostLiveBadge';
import { useViewport, type DevicePreviewMode } from './hooks/useViewport';
import { isAr, htmlLangOf, parseUiLang } from './services/uiLang';
import { publishUiLang } from './services/uiLangRuntime';

const CUSTOM_COMP_STORAGE = 'tarboush_custom_components_v1';
const SAVED_PROJ_STORAGE = 'tarboush_saved_workspaces_v1';
const THEME_STORAGE = 'tarboush_theme_v1';
const UI_LANG_STORAGE = 'tarboush_ui_lang_v1';

function loadSavedCustomComponents(): ComponentDefinition[] {
  try {
    const raw = localStorage.getItem(CUSTOM_COMP_STORAGE);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadSavedWorkspaces(): SavedWorkspaceEntry[] {
  try {
    const raw = localStorage.getItem(SAVED_PROJ_STORAGE);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function parseRouteFromHash(): SiteRoute {
  if (typeof window === 'undefined') return 'editor';
  const h = window.location.hash.replace(/^#\/?/, '').split('?')[0];
  if (h === '' || h === 'editor') return 'editor';
  if (h === 'home') return 'home';
  if (h === 'analog') return 'analog';
  if (h === 'examples') return 'examples';
  if (h === 'simulators') return 'simulators';
  if (h === 'tools/image-to-code') return 'image-to-code';
  if (h === 'docs') return 'docs';
  if (h === 'pricing') return 'pricing';
  if (h === 'classroom') return 'classroom';
  if (h === 'projects') return 'projects';
  if (h === 'blog') return 'blog';
  if (h === 'about') return 'about';
  if (h === 'apps') return 'apps';
  return 'editor';
}

function routeToHash(route: SiteRoute): string {
  switch (route) {
    case 'editor': return '#/editor';
    case 'home': return '#/home';
    case 'analog': return '#/analog';
    case 'examples': return '#/examples';
    case 'simulators': return '#/simulators';
    case 'image-to-code': return '#/tools/image-to-code';
    case 'docs': return '#/docs';
    case 'pricing': return '#/pricing';
    case 'classroom': return '#/classroom';
    case 'projects': return '#/projects';
    case 'blog': return '#/blog';
    case 'about': return '#/about';
    case 'apps': return '#/apps';
  }
}

/** localStorage can be missing or throw (private mode, SSR, test runners) — preferences are best-effort. */
function readPref(key: string): string | null {
  try { return typeof localStorage?.getItem === 'function' ? localStorage.getItem(key) : null; } catch { return null; }
}
function writePref(key: string, value: string): void {
  try { if (typeof localStorage?.setItem === 'function') localStorage.setItem(key, value); } catch { /* ignore */ }
}

export function App() {
  const initialLoad = useMemo(() => {
    const draft = loadDraft(typeof localStorage !== 'undefined' ? localStorage : null);
    if (draft) {
      try {
        const res = normalizeTcsProject(draft.project);
        importHostDevices(res.project.hostDevices);
        return { ...res, restoredAt: draft.savedAt as number | undefined };
      } catch { /* fall through to the default project */ }
    }
    return { ...getWorkspaceUserProject(), restoredAt: undefined as number | undefined };
  }, []);
  const autosaveFailedRef = useRef(false);
  const [route, setRoute] = useState<SiteRoute>(() => parseRouteFromHash());
  const [devicePreview, setDevicePreview] = useState<DevicePreviewMode>('auto');
  const viewport = useViewport(devicePreview);
  const [mobileEditorTab, setMobileEditorTab] = useState<'circuit' | 'code' | 'console' | 'inspector' | 'tools'>('circuit');
  const [leftPaneWidth, setLeftPaneWidth] = useState(465);
  const [dockHeight, setDockHeight] = useState(224);
  const [uiLang, setUiLangState] = useState<UiLang>(() => {
    return parseUiLang(readPref(UI_LANG_STORAGE));
  });
  const setUiLang = (lang: UiLang) => { setUiLangState(lang); writePref(UI_LANG_STORAGE, lang); };
  const tt = makeTT(uiLang);
  const ebt = makeEB(uiLang);
  const ttRef = useRef(tt);
  ttRef.current = tt;
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      return localStorage.getItem(THEME_STORAGE) === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  const [project, setProjectState] = useState<TcsProject>(initialLoad.project);
  const workspace = useFolderWorkspace({ project, onProjectLoaded: (p, notice, diag) => { openProjectFromRaw(p, null, notice); if (diag.length) setOpenNotices((prev) => [...prev, ...diag]); }, onProjectChange: setProjectState });
  const [history, setHistory] = useState<{ past: TcsProject[]; future: TcsProject[] }>({
    past: [],
    future: [],
  });

  const partsMemory = useRef(createPartsMemory()).current; // custom parts that went with each undo step
  const [customComponents, setCustomComponents] = useState<ComponentDefinition[]>(() =>
    loadSavedCustomComponents()
  );
  const [savedWorkspaces, setSavedWorkspaces] = useState<SavedWorkspaceEntry[]>(() =>
    loadSavedWorkspaces()
  );
  const [customBoards] = useState<BoardDefinition[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  /** All notices from the last project open. Kept until closed, so none is hidden behind another. */
  const [openNotices, setOpenNotices] = useState<string[]>(initialLoad.diagnostics);

  // Editor & UI layout state
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    initialLoad.project.activeBoardId || null
  );
  const [selectedWireId, setSelectedWireId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<EditorLayoutMode>('both');
  const [leftPaneTab, setLeftPaneTab] = useState<'code' | 'hex' | 'cli' | 'vfs'>('code');
  const [explorerOpen, setExplorerOpen] = useState(true);
  const [bottomDockOpen, setBottomDockOpen] = useState(true);
  const [dockTab, setDockTab] = useState<DockTab>('serial');
  const [activeFileIndex, setActiveFileIndex] = useState(0);
  const [activeWireColor, setActiveWireColor] = useState<string>('#22c55e');
  const [showElectricalOverlay, setShowElectricalOverlay] = useState(true);
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [buildLogs, setBuildLogs] = useState<string[]>([]);
  const [vfsByBoard, setVfsByBoard] = useState<Record<string, TcsFile[]>>({});

  // Modals
  const [showNewProjectModal, setShowNewProjectModal] = useState(false);
  const [showPickerModal, setShowPickerModal] = useState(false);
  const [showLibraryModal, setShowLibraryModal] = useState(false);
  const [showCustomChipModal, setShowCustomChipModal] = useState(false);
  const [showAiModal, setShowAiModal] = useState(false);
  const [aiMessages, setAiMessages] = useState<ChatMessage[]>(loadHistory);
  const [aiMarks, setAiMarks] = useState<Record<string, number[]>>({});
  useEffect(() => { void startEsp32sim(); }, []); // probes the optional esp32sim engine once; no-op without the desktop bridge
  useEffect(() => {
    saveHistory(aiMessages);
  }, [aiMessages]);
  const [openProjectTab, setOpenProjectTab] = useState<null | 'computer' | 'git' | 'public'>(null);
  const [projectLink, setProjectLink] = useState<ProjectLink | null>(null);
  const [showToolchain, setShowToolchain] = useState(false);
  const [showIotModal, setShowIotModal] = useState(false);
  const [verifyModalTab, setVerifyModalTab] = useState<'verify' | 'shortcuts' | null>(null);
  const [showShareModal, setShowShareModal] = useState(false);
  const [showTour, setShowTour] = useState(false);
  useEffect(() => {
    if (route === 'editor' && shouldAutoStartTour()) setShowTour(true);
  }, [route]);
  const [showFlashModal, setShowFlashModal] = useState(false);
  const [showRecordModal, setShowRecordModal] = useState(false);
  const [boardOptionsId, setBoardOptionsId] = useState<string | null>(null);
  const [propsCompId, setPropsCompId] = useState<string | null>(null);
  const [symbolStyle, setSymbolStyleState] = useState<SymbolStyle>(() =>
    readPref('tcs.symbolStyle') === 'schematic' ? 'schematic' : 'realistic'
  );
  const setSymbolStyle = (s: SymbolStyle) => {
    setSymbolStyleState(s);
    writePref('tcs.symbolStyle', s);
  };
  const [datasheetModal, setDatasheetModal] = useState<{ query: string; url?: string } | null>(null);
  const [compStudioModal, setCompStudioModal] = useState<{
    draft: ComponentDefinition | null;
    isEditingBuiltin: boolean;
  } | null>(null);
  const [hexModalBoardId, setHexModalBoardId] = useState<string | null>(null);
  const [sdkModalBoardId, setSdkModalBoardId] = useState<string | null>(null);
  const [idfModalBoardId, setIdfModalBoardId] = useState<string | null>(null);
  const [arduinoModalBoardId, setArduinoModalBoardId] = useState<string | null>(null);
  const [showExtrasModal, setShowExtrasModal] = useState(false);

  // Simulation & Recorder State
  const [isRunning, setIsRunning] = useState(false);
  const [simSpeed, setSimSpeed] = useState(1);
  const [achievedSpeed, setAchievedSpeed] = useState<number | null>(null);
  const [pacingSnapshot, setPacingSnapshot] = useState<PacingSnapshot | null>(null);
  const speedMeterRef = useRef(new SpeedMeter());
  // Frame pacing: the governor keeps the time a frame could not advance, the applied clock reads what each
  // board actually ran, and paceFrame is the one place that feeds the meter (see src/simulation/pacing/frame.ts).
  const frameGovernorRef = useRef(new FrameGovernor());
  const appliedClockRef = useRef(new AppliedClock());
  const [simTimeMs, setSimTimeMs] = useState(0);
  const [isRecording, setIsRecording] = useState(false);
  const [recordedFrames, setRecordedFrames] = useState<Array<{ timeMs: number; currentMa: number; samples: number[] }>>([]);
  const engineRef = useRef<SimulationEngine | null>(null);
  const [telemetry, setTelemetry] = useState<CircuitTelemetry>({
    nodeVoltages: {},
    pinStates: {},
    componentStates: {},
    faults: [],
    totalCurrentMa: 0,
    totalPowerMw: 0,
  });
  const [serialLogs, setSerialLogs] = useState<Record<string, string>>({});
  const [scopeSamples, setScopeSamples] = useState<ScopeSample[]>([]);
  const [logicSamples, setLogicSamples] = useState<LogicSample[]>([]);
  const [protocolEvents, setProtocolEvents] = useState<ProtocolEvent[]>([]);
  const [peripheralState, setPeripheralState] = useState<PeripheralVisualState>({
    lcdLines: {},
    oledText: {},
    neopixels: {},
    servoAngles: {},
    shiftRegisterBits: {},
    cameras: {},
    oledFrames: {},
  });
  const [cpuSnapshots, setCpuSnapshots] = useState<CpuDebugSnapshot[]>([]);

  const [showGitHub, setShowGitHub] = useState(false);
  const activeBoardIdRef = useRef('');
  const getEmulationLevel = useCallback(() => engineRef.current?.getBoardMonitor(activeBoardIdRef.current)?.level ?? null, []);
  const getEngine = useCallback(() => engineRef.current?.getBoardEngine(activeBoardIdRef.current) ?? null, []);
  const [showFolder, setShowFolder] = useState(false);
  const [showRadio, setShowRadio] = useState(false);
  // Stable source over the running project's simulated radio; follows engine rebuilds.
  const radioHubRef = useRef<RadioHub | null>(null);
  if (!radioHubRef.current) radioHubRef.current = new RadioHub(() => engineRef.current, () => activeBoardIdRef.current);
  const radioSource: RadioSource = radioHubRef.current;
  const [showNoise, setShowNoise] = useState(false);
  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3600);
  };

  const lastMcuProjectRef = useRef<TcsProject | null>(null);

  const navigate = (nextRoute: SiteRoute, skipHashUpdate = false) => {
    setRoute(nextRoute);
    if (!skipHashUpdate && typeof window !== 'undefined') {
      window.location.hash = routeToHash(nextRoute);
    }
    if (nextRoute === 'analog') {
      setViewMode('circuit');
      if (project.boards.length > 0) {
        lastMcuProjectRef.current = project;
        const analogDemo = DEMO_PROJECTS.find((d) => d.id === 'analog-ne555-oscillator');
        if (analogDemo) {
          const clone = JSON.parse(JSON.stringify(analogDemo.project));
          setOpenNotices([]);
          setProjectState(clone);
          rebuildEngine(clone);
        }
      }
    } else if (nextRoute === 'editor') {
      if (project.boards.length === 0 && lastMcuProjectRef.current) {
        const restored = lastMcuProjectRef.current;
        lastMcuProjectRef.current = null;
        setOpenNotices([]);
        setProjectState(restored);
        rebuildEngine(restored);
        setViewMode('both');
      } else if (viewMode === 'circuit' && project.boards.length > 0) {
        setViewMode('both');
      }
    }
  };

  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  // Set once the engine builder exists further down; a share link that arrives
  // on a later hashchange must build with the current one, not the first.
  const rebuildEngineRef = useRef<(p: TcsProject) => void>(() => {});

  useEffect(() => {
    const onHashChange = () => navigateRef.current(parseRouteFromHash(), true);
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // A share link carries the whole project in the fragment. It is untrusted
  // input like any other, so it goes through the same normalisation a .tcs file
  // does, and a link that cannot be read says so instead of opening nothing.
  const appliedShareRef = useRef<string | null>(null);
  useEffect(() => {
    const apply = () => {
      const payload = readSharePayload(typeof window === 'undefined' ? '' : window.location.hash);
      if (!payload || appliedShareRef.current === payload) return;
      appliedShareRef.current = payload;
      void decodeSharePayload(payload).then((res) => {
        if (!res.ok) {
          setOpenNotices((prev) => [...prev, shareLinkNotice(res.reason, res.detail)]);
          return;
        }
        setIsRunning(false);
        setProjectState(res.project);
        rebuildEngineRef.current(res.project);
        if (res.diagnostics.length) setOpenNotices((prev) => [...prev, ...res.diagnostics]);
      }).catch(() => {
        // decodeSharePayload promises never to throw; this keeps that promise at the call site too, so a shape the
        // decoder misses is a notice instead of an unhandled rejection with a blank editor.
        setOpenNotices((prev) => [...prev, shareLinkNotice('damaged', 'the reader could not open this link')]);
      });
    };
    apply();
    window.addEventListener('hashchange', apply);
    return () => window.removeEventListener('hashchange', apply);
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    // The direction belongs to the document, not to each panel: the canvas and the editor stay LTR (their own containers
    // set it), while everything rendered outside those containers - modals, popovers, toasts - inherits the document's
    // direction. Setting it per modal left every modal that nobody remembered to patch in LTR inside an Arabic UI.
    document.documentElement.lang = htmlLangOf(uiLang);
    document.documentElement.dir = /^ar/i.test(htmlLangOf(uiLang)) ? 'rtl' : 'ltr';
    // the backend client speaks to a person too, and it has no React context to read the language from
    publishUiLang(uiLang);
  }, [uiLang]);

  useEffect(() => {
    try {
      localStorage.setItem(THEME_STORAGE, theme);
    } catch {
      // ignore
    }
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', theme);
    }
  }, [theme]);

  useEffect(() => {
    const r = trySetItem(typeof localStorage !== 'undefined' ? localStorage : null, CUSTOM_COMP_STORAGE, JSON.stringify(customComponents), 'Custom parts');
    if (!r.ok && customComponents.length > 0) showToast(tt('customSaveFail'));
  }, [customComponents]);

  useEffect(() => {
    const timer = setTimeout(() => {
      const r = saveDraft(typeof localStorage !== 'undefined' ? localStorage : null, project, Date.now());
      if (!r.ok && !autosaveFailedRef.current) showToast(ttRef.current('autosaveFail'));
      autosaveFailedRef.current = !r.ok;
    }, 800);
    return () => clearTimeout(timer);
  }, [project]); // eslint-disable-line react-hooks/exhaustive-deps

  // The camera, microphone and speaker the user picked are saved inside the project, so every save path carries them.
  useEffect(() => onHostDevicesChange(() => setProjectState((p) => ({ ...p, hostDevices: exportHostDevices() }))), []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (initialLoad.restoredAt) showToast(tt('restored', formatWhen(uiLang, initialLoad.restoredAt)));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Reload guard: only when autosave is failing, since then a reload would lose work.
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (autosaveFailedRef.current) { e.preventDefault(); e.returnValue = ''; }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  useEffect(() => {
    const r = trySetItem(typeof localStorage !== 'undefined' ? localStorage : null, SAVED_PROJ_STORAGE, JSON.stringify(savedWorkspaces), 'My Projects');
    if (!r.ok && savedWorkspaces.length > 0) showToast(tt('workspacesSaveFail'));
  }, [savedWorkspaces]);

  const setProject = (updater: React.SetStateAction<TcsProject>, recordHistory = true) => {
    setProjectState((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      if (recordHistory && next !== prev) {
        setHistory((h) => ({
          past: [...h.past.slice(-24), prev],
          future: [],
        }));
      }
      return next;
    });
  };

  const handleUndo = () => {
    if (history.past.length === 0) return;
    const previous = history.past[history.past.length - 1];
    setHistory((h) => ({
      past: h.past.slice(0, -1),
      future: [project, ...h.future],
    }));
    setProjectState(previous);
    const prevParts = partsForStep(partsMemory, { project, parts: customComponents }, previous);
    if (prevParts) setCustomComponents(prevParts);
    rebuildEngine(previous, prevParts ? mergeParts(prevParts) : undefined);
  };

  const handleRedo = () => {
    if (history.future.length === 0) return;
    const next = history.future[0];
    setHistory((h) => ({
      past: [...h.past, project],
      future: h.future.slice(1),
    }));
    setProjectState(next);
    const nextParts = partsForStep(partsMemory, { project, parts: customComponents }, next);
    if (nextParts) setCustomComponents(nextParts);
    rebuildEngine(next, nextParts ? mergeParts(nextParts) : undefined);
  };

  const mergeParts = (custom: ComponentDefinition[]) => {
    const customMap = new Map(custom.map((c) => [c.kind, c]));
    const base = COMPONENT_CATALOG.map((c) => customMap.get(c.kind) ?? c);
    const extras = custom.filter((c) => !COMPONENT_CATALOG.some((b) => b.kind === c.kind));
    return [...extras, ...base];
  };
  const mergedComponents = useMemo(() => mergeParts(customComponents), [customComponents]); // eslint-disable-line react-hooks/exhaustive-deps

  const builtProjectRef = useRef<TcsProject | undefined>(undefined);

  /**
   * Boards in this project whose kind nothing defines. It asks the live definition rather than the loader's diagnostic
   * flag: a project opened from the saved store, a share link or an AI reply never went through normalizeTcsProject,
   * and a custom board can stop being defined after the project was loaded. Nothing may run such a project.
   */
  const unresolvedBoards = (proj: TcsProject) =>
    proj.boards
      .map((b) => ({ board: b, def: getBoardDefinition(b.boardKind, customBoards, b.revision) }))
      .filter(({ def }) => def.unresolved);

  /** The refusal, in the same words the loader uses, on screen where a run would have reported. */
  const showRunRefusal = (proj: TcsProject, found: ReturnType<typeof unresolvedBoards>) => {
    const lines = found.map(({ board, def }) => `Project "${proj.name}", board "${board.label ?? board.id}": ${unknownBoardKindMessage(board.unresolvedBoardKind ?? def.kind)}`);
    setBuildLogs(lines);
    setBottomDockOpen(true);
    setDockTab('build');
    showToast(lines[0]);
    return false;
  };

  const rebuildEngine = (proj: TcsProject, parts: ComponentDefinition[] = mergedComponents) => {
    // No engine for a project nothing can run: building one would run the fallback board in silence.
    if (unresolvedBoards(proj).length > 0) {
      try { engineRef.current?.dispose(); } catch { /* the old engine is on its way out either way */ }
      engineRef.current = null;
      builtProjectRef.current = undefined;
      setIsRunning(false);
      return;
    }
    // The engine being replaced owns every board runner it built: dropping the reference without this kept their worker
    // slots, so a board restarted a few times was refused its own slot ("no esp32sim worker is available").
    try { engineRef.current?.dispose(); } catch { /* the old engine is on its way out either way */ }
    const engine = new SimulationEngine(proj, customBoards, parts);
    engineRef.current = engine;
    radioHubRef.current?.attach(engine);
    builtProjectRef.current = proj;
    setSimTimeMs(0);
    setTelemetry(engine.getTelemetry());
    setSerialLogs({ ...engine.getSerialDisplay() });
    setScopeSamples([...engine.getScopeSamples()]);
    setLogicSamples([...engine.getLogicSamples()]);
    setProtocolEvents([...engine.getProtocolEvents()]);
    setPeripheralState({ ...engine.getPeripheralState() });
    setCpuSnapshots(engine.getCpuSnapshots());
  };

  rebuildEngineRef.current = rebuildEngine;

  useEffect(() => {
    rebuildEngine(project);
    // A rebuilt engine restarts its counters and owes no time from the run before it.
    frameGovernorRef.current.reset();
    appliedClockRef.current.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (engineRef.current) {
      engineRef.current.updateProjectTopology(project);
      if (!isRunning) {
        engineRef.current.step(0);
        setTelemetry(engineRef.current.getTelemetry());
      }
    }
  }, [project, isRunning]);

  useEffect(() => {
    if (!isRunning) {
      speedMeterRef.current.reset();
      frameGovernorRef.current.reset();
      appliedClockRef.current.reset();
      setAchievedSpeed(null);
      setPacingSnapshot(null);
      // Paused boards have no pin timing: say so in the monitor too instead of leaving the last running verdict up.
      engineRef.current?.setPacing({ running: false });
      return;
    }
    let rafId = 0;
    let lastTs = performance.now();
    let lastReadout = 0;
    speedMeterRef.current.reset();

    const loop = (now: number) => {
      const elapsed = now - lastTs;
      lastTs = now;
      const engine = engineRef.current;
      if (engine) {
        const frame = paceFrame({
          meter: speedMeterRef.current,
          governor: frameGovernorRef.current,
          applied: appliedClockRef.current,
          boardIds: project.boards.map((b) => b.id),
          readBoardPacing: (id) => engine.getBoardPacing(id),
          speed: simSpeed,
          elapsedMs: elapsed,
          step: (d) => engine.step(d),
          now: () => performance.now(),
          publishPacing: (snap, boards) => engine.setPacing(snap, boards),
        });
        const dt = frame.simMs;
        if (now - lastReadout >= 250) {
          lastReadout = now;
          setAchievedSpeed(speedMeterRef.current.value());
          setPacingSnapshot(frame.pacing);
        }
        const tel = engine.getTelemetry();
        const scopes = engine.getScopeSamples();
        setSimTimeMs((t) => {
          const nextT = Math.round(t + dt);
          if (isRecording) {
            const latest = scopes[scopes.length - 1]?.channels ?? [];
            setRecordedFrames((prev) => [...prev.slice(-300), { timeMs: nextT, currentMa: tel.totalCurrentMa, samples: [...latest] }]);
          }
          return nextT;
        });
        setTelemetry(tel);
        setSerialLogs({ ...engine.getSerialDisplay() });
        setScopeSamples([...scopes]);
        setLogicSamples([...engine.getLogicSamples()]);
        setProtocolEvents([...engine.getProtocolEvents()]);
        setPeripheralState({ ...engine.getPeripheralState() });
        setCpuSnapshots(engine.getCpuSnapshots());
      }
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [isRunning, simSpeed, isRecording]);

  const activeBoard =
    project.boards.find((b) => b.id === project.activeBoardId) ?? project.boards[0];
  activeBoardIdRef.current = activeBoard?.id ?? '';
  const activeBoardDef = activeBoard
    ? getBoardDefinition(activeBoard.boardKind, customBoards, activeBoard.revision)
    : undefined;
  const activeFiles = activeBoard ? project.fileGroups[activeBoard.activeFileGroupId] ?? [] : [];
  const activeFile = activeFiles[activeFileIndex] ?? activeFiles[0];
  const activeVfsFiles: TcsFile[] = activeBoard
    ? vfsByBoard[activeBoard.id] ?? [
        { name: 'config.json', content: `{\n  "board": "${activeBoard.id}",\n  "wifiSsid": "Tarboush-Lab"\n}\n` },
        { name: 'README.txt', content: `Virtual Flash / LittleFS for ${activeBoard.id}\n` },
      ]
    : [];

  const handleCompile = (openConsole = true) => {
    // A board whose kind nothing defines is kept by the loader so its wires survive, but nothing may run it: the run stops
    // here, naming the project and the kind, instead of quietly running the fallback board and reporting its answers.
    // This asks the live definition, not the loader's diagnostic flag: a project opened from the saved store, a share
    // link or an AI reply never went through normalizeTcsProject, and a custom board can stop being defined after load.
    const unresolved = unresolvedBoards(project);
    if (unresolved.length > 0) return showRunRefusal(project, unresolved);
    const report = buildReport({
      projectName: project.name,
      now: new Date(),
      components: project.components.length,
      wires: project.wires.length,
      faults: telemetry.faults,
      boards: project.boards.map((b) => {
        const def = getBoardDefinition(b.boardKind, customBoards, b.revision);
        return {
          id: b.id,
          name: def.name,
          family: def.family,
          languageMode: b.languageMode,
          flashKb: def.flashKb,
          ramKb: def.ramKb,
          files: project.fileGroups[b.activeFileGroupId] ?? [],
          firmwareBinary: b.firmwareBinary
            ? { fileName: b.firmwareBinary.fileName, totalBytes: b.firmwareBinary.totalBytes, format: b.firmwareBinary.format }
            : undefined,
        };
      }),
    });
    setBuildLogs(report.lines);
    rebuildEngine(project);
    if (openConsole || !report.ok) {
      setBottomDockOpen(true);
      setDockTab('build');
    }
    showToast(report.ok ? tt('checkOk') : tt('checkFail', report.errors));
    return report.ok;
  };

  const handleToggleRun = () => {
    if (!isRunning) {
      // A board nothing defines cannot start, resume or step: the shortcut below would otherwise run the fallback board.
      const blocked = unresolvedBoards(project);
      if (blocked.length > 0) { showRunRefusal(project, blocked); return; }
      // Resume after Pause: keep the running engine and sim time when firmware is unchanged.
      if (engineRef.current && !needsRebuildOnRun(builtProjectRef.current, project)) {
        setIsRunning(true);
        return;
      }
      if (handleCompile(false)) setIsRunning(true);
    } else {
      setIsRunning(false);
    }
  };

  const handleStepOnce = () => {
    setIsRunning(false);
    const blocked = unresolvedBoards(project);
    if (blocked.length > 0) { showRunRefusal(project, blocked); return; }
    if (!engineRef.current) rebuildEngine(project);
    engineRef.current?.step(50);
    setSimTimeMs((t) => t + 50);
    if (engineRef.current) {
      setTelemetry(engineRef.current.getTelemetry());
      setSerialLogs({ ...engineRef.current.getSerialDisplay() });
      setScopeSamples([...engineRef.current.getScopeSamples()]);
      setLogicSamples([...engineRef.current.getLogicSamples()]);
      setProtocolEvents([...engineRef.current.getProtocolEvents()]);
      setPeripheralState({ ...engineRef.current.getPeripheralState() });
      setCpuSnapshots(engineRef.current.getCpuSnapshots());
    }
  };

  const handleFormatCode = () => {
    if (!activeBoard || !activeFile) return;
    const lines = activeFile.content.split('\n');
    let indent = 0;
    const formatted = lines
      .map((raw) => {
        const trimmed = raw.trim();
        if (trimmed.startsWith('}') && indent > 0) indent--;
        const out = trimmed ? `${'  '.repeat(indent)}${trimmed}` : '';
        if (trimmed.endsWith('{')) indent++;
        return out;
      })
      .join('\n');
    setProject((p) => ({
      ...p,
      fileGroups: {
        ...p.fileGroups,
        [activeBoard.activeFileGroupId]: activeFiles.map((f, i) =>
          i === activeFileIndex ? { ...f, content: formatted } : f
        ),
      },
    }));
    showToast(tt('formatted', activeFile.name));
  };

  const handleSaveToBrowser = () => {
    const entry: SavedWorkspaceEntry = {
      id: `${Date.now().toString(36)}`,
      savedAt: new Date().toLocaleString(),
      project: JSON.parse(JSON.stringify(project)),
    };
    setSavedWorkspaces((prev) => [entry, ...prev.slice(0, 19)]);
    showToast(tt('savedMine', project.name));
  };

  const applyAiProject = (applied: TcsProject, notice: string, complete = false) => {
    // All or nothing: refuse anything that did not come from a fully working selection, whatever called us.
    applyIfComplete(complete, () => applyAiProjectNow(applied, notice), showToast);
  };
  const applyAiProjectNow = (applied: TcsProject, notice: string) => {
    // Custom parts live in app state (and localStorage), not inside the project object.
    const { customComponents: nextParts, ...next } = applied;
    const parts = nextParts ?? customComponents;
    if (nextParts) { recordPartsStep(partsMemory, { project, parts: customComponents }, { project: next, parts: nextParts }); setCustomComponents(nextParts); }
    setProject(next); // goes through undo history; nothing was saved before approval
    rebuildEngine(next, mergeParts(parts)); // new parts must be known to the engine immediately (state is not updated yet)

    // Highlight what changed in the editor and show the first changed file.
    const changes = diffFiles(project, next);
    const marks: Record<string, number[]> = {};
    for (const c of changes) if (c.after !== null) marks[c.path] = changedLineNumbers(c.before, c.after);
    setAiMarks(marks);
    const board = next.boards.find((b) => b.id === next.activeBoardId) ?? next.boards[0];
    const files = board ? next.fileGroups[board.activeFileGroupId] ?? [] : [];
    const firstChanged = board ? changes.find((c) => c.after !== null && c.path.startsWith(`${board.id}/`)) : undefined;
    const idx = firstChanged ? files.findIndex((f) => `${board!.id}/${f.name}` === firstChanged.path) : -1;
    setActiveFileIndex((i) => (idx >= 0 ? idx : Math.max(0, Math.min(i, files.length - 1))));
    showToast(notice);
  };

  const monitorPanel = (
    <MonitorPanel
      boards={project.boards.map((b) => ({ id: b.id, label: b.label ?? b.id }))}
      getEngine={() => engineRef.current}
      activeBoardId={activeBoard?.id}
      lang={uiLang}
    />
  );

  // The pending (unresolved) proposal as file changes, shown inline in the editor. Derived from the chat, so it stays
  // visible while the AI panel is closed and always matches the checkboxes in the proposal card.
  const aiPreview = useMemo<FileChange[] | null>(() => {
    return computeAiPreview(aiMessages, { ...project, customComponents });
  }, [aiMessages, project, customComponents]);

  const aiPanel = (
    <AiAgentPanel
      project={project}
      customComponents={customComponents}
      telemetry={telemetry}
      messages={aiMessages}
      setMessages={setAiMessages}
      onApply={applyAiProject}
      lang={uiLang}
    />
  );

  const handleAddBoard = (def: BoardDefinition) => {
    const idx = project.boards.length + 1;
    const id = `${def.kind}-${idx}`;
    const groupId = `group-${id}`;
    const starter = getStarterTemplatesForBoard(def)[0];
    const newBoard: TcsBoard = {
      id,
      boardKind: def.kind,
      x: 80 + (idx - 1) * 260,
      y: 80,
      activeFileGroupId: groupId,
      languageMode: def.defaultLanguage,
      serialBaudRate: 115200,
      libraries: [],
      sdkConfig: isEspBoard(def) ? getDefaultSdkConfig(def) : undefined,
    };
    const nextProj: TcsProject = {
      ...project,
      boards: [...project.boards, newBoard],
      fileGroups: {
        ...project.fileGroups,
        [groupId]: [{ name: starter?.fileName ?? 'main.c', content: starter?.code ?? '// Ready\n' }],
      },
      activeBoardId: id,
    };
    importHostDevices(undefined); // a new workspace starts with no saved devices
    setProject(nextProj);
    setSelectedNodeId(id);
    rebuildEngine(nextProj);
    showToast(tt('addedBoard', def.name, def.defaultLanguage.toUpperCase()));
  };

  const handleLaunchFreshBoard = (
    def: BoardDefinition,
    customName?: string,
    lang?: LanguageMode,
    code?: string,
    fileName?: string
  ) => {
    const id = `${def.kind}-1`;
    const groupId = `group-${id}`;
    const starter = getStarterTemplatesForBoard(def)[0];
    const nextProj: TcsProject = {
      format: 'tarboush-project',
      version: 1,
      exportedAt: new Date().toISOString(),
      name: customName || `${def.shortName} Workspace`,
      boards: [
        {
          id,
          boardKind: def.kind,
          x: 90,
          y: 70,
          activeFileGroupId: groupId,
          languageMode: lang ?? def.defaultLanguage,
          serialBaudRate: 115200,
          libraries: [],
          sdkConfig: isEspBoard(def) ? getDefaultSdkConfig(def) : undefined,
        },
      ],
      fileGroups: {
        [groupId]: [{ name: fileName ?? starter?.fileName ?? 'main.c', content: code ?? starter?.code ?? '' }],
      },
      components: [
        { id: 'r1', kind: 'resistor', x: 390, y: 120, label: 'R1', props: { resistance: 220 } },
        { id: 'led1', kind: 'led-green', x: 520, y: 114, label: 'D1', props: { color: 'var(--syn-ok)' } },
      ],
      wires: [],
      activeBoardId: id,
    };
    setIsRunning(false);
    importHostDevices(undefined); // a new workspace starts with no saved devices
    setOpenNotices([]);
    setProjectState(nextProj);
    rebuildEngine(nextProj);
    setSelectedNodeId(id);
    setLeftPaneTab((lang ?? def.defaultLanguage) === 'hex' ? 'hex' : 'code');
    setViewMode('both');
    navigate('editor');
    showToast(tt('booted', def.name, (lang ?? def.defaultLanguage).toUpperCase()));
  };

  const handleOpenExample = (exampleId: string) => {
    const found = DEMO_PROJECTS.find((d) => d.id === exampleId);
    if (!found) return;
    const clone = JSON.parse(JSON.stringify(found.project)) as TcsProject;
    setIsRunning(false);
    setOpenNotices([]);
    setProjectState(clone);
    rebuildEngine(clone);
    setSelectedNodeId(clone.activeBoardId || clone.components[0]?.id || null);
    setViewMode(clone.boards.length === 0 ? 'circuit' : 'both');
    navigate(clone.boards.length === 0 ? 'analog' : 'editor');
    showToast(tt('loaded', found.title));
  };

  const handleOpenUserProject = () => {
    const res = getWorkspaceUserProject();
    setIsRunning(false);
    setOpenNotices([]);
    setProjectState(res.project);
    rebuildEngine(res.project);
    setSelectedNodeId(res.project.activeBoardId || null);
    setLeftPaneTab('code');
    setViewMode('both');
    navigate('editor');
    showToast(tt('loadedWorkspace'));
  };

  const handleAddComponent = (def: ComponentDefinition) => {
    const count = project.components.length + 1;
    const id = `${def.kind}-${Date.now().toString(36).slice(-4)}`;
    const newComp: TcsComponent = {
      id,
      kind: def.kind,
      x: 380 + ((count * 34) % 240),
      y: 90 + ((count * 28) % 240),
      rotation: 0,
      label: `${def.partNumber.slice(0, 6)}${count}`,
      props: { ...def.defaultProps },
    };
    setProject((p) => ({
      ...p,
      components: [...p.components, newComp],
    }));
    setSelectedNodeId(id);
  };

  const handleSaveCustomComponent = (def: ComponentDefinition) => {
    setCustomComponents((prev) => [def, ...prev.filter((c) => c.kind !== def.kind)]);
    showToast(tt('savedStudio', def.name));
  };

  const handleFlashFirmware = (boardId: string, info: FirmwareBinaryInfo) => {
    // A board nothing defines takes no firmware from any route. The drop on the canvas, the uploader dialog and the
    // mobile panel all land here, so the guard sits here and returns before anything is written: no languageMode, no
    // firmwareBinary, no "flashed" toast. The card and the notice would otherwise say the board was not found while the
    // file panel said it was loaded.
    const target = project.boards.find((b) => b.id === boardId);
    if (target && getBoardDefinition(target.boardKind, customBoards, target.revision).unresolved) {
      showRunRefusal(project, unresolvedBoards(project));
      return;
    }
    setIsRunning(false);
    const nextProject: TcsProject = {
      ...project,
      boards: project.boards.map((b) =>
        b.id === boardId ? { ...b, languageMode: 'hex', firmwareBinary: info } : b
      ),
    };
    importHostDevices(undefined); // a new workspace starts with no saved devices
    setProject(nextProject);
    rebuildEngine(nextProject);
    setLeftPaneTab('hex');
    showToast(tt('flashed', info.fileName, info.totalBytes, boardId));
  };

  const handleDropFirmwareFile = async (boardId: string, file: File) => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const parsed = autoParseFirmwareBytes(bytes, file.name);
    if (!parsed.valid) {
      showToast(tt('fwBad', parsed.errors[0] ?? tt('fwBadDefault')));
      return;
    }
    handleFlashFirmware(boardId, parsed.info);
  };

  const handleSmartAutoWire = (compId: string) => {
    const comp = project.components.find((c) => c.id === compId);
    if (!comp || !activeBoard) {
      showToast(tt('pickPart'));
      return;
    }
    const wires = smartAutoWireComponent(
      project,
      comp,
      activeBoard,
      customBoards,
      mergedComponents
    );
    if (wires.length === 0) {
      showToast(tt('noFreePins'));
      return;
    }
    setProject((p) => ({ ...p, wires: [...p.wires, ...wires] }));
    showToast(tt('autoWired', wires.length, activeBoard.id));
  };

  const handleDownloadText = (filename: string, content: string, mime = 'text/plain') => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadPng = (svgContent: string, filename: string) => {
    const svgBlob = new Blob([svgContent], { type: 'image/svg+xml;charset=utf-8' });
    const svgUrl = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width * 2;
      canvas.height = img.height * 2;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.scale(2, 2);
        ctx.drawImage(img, 0, 0);
        canvas.toBlob((pngBlob) => {
          if (pngBlob) {
            const pngUrl = URL.createObjectURL(pngBlob);
            const a = document.createElement('a');
            a.href = pngUrl;
            a.download = filename;
            a.click();
            URL.revokeObjectURL(pngUrl);
          }
          URL.revokeObjectURL(svgUrl);
        }, 'image/png');
      } else {
        URL.revokeObjectURL(svgUrl);
      }
    };
    img.src = svgUrl;
  };

  /** Open a project from any source (folder, repo, public GitHub). Custom parts travel inside the file. */
  const openProjectFromRaw = (raw: unknown, link: ProjectLink | null, notice: ToastNotice) => {
    try {
      const tooNew = projectVersionRefusal(raw);
      if (tooNew) throw new Error(tooNew);
      const { project: norm, diagnostics } = normalizeTcsProject(raw);
      const { customComponents: incoming, ...next } = norm;
      importHostDevices(next.hostDevices);
      const merged = [...(incoming ?? []), ...mergedComponents.filter((c) => !(incoming ?? []).some((i) => i.kind === c.kind))];
      if (incoming?.length) setCustomComponents((prev) => [...incoming, ...prev.filter((c) => !incoming.some((i) => i.kind === c.kind))]);
      setIsRunning(false);
      setProjectState(next);
      setHistory({ past: [], future: [] });
      rebuildEngine(next, merged);
      setProjectLink(link);
      setSelectedNodeId(next.activeBoardId || null);
      setActiveFileIndex(0);
      navigate('editor');
      setOpenNotices(diagnostics);
      showToast(sayNotice(tt, notice));
    } catch (e) {
      showToast(tt('openFail', describeError(e, tt)));
    }
  };

  const handleSaveLinked = async () => {
    const json = { ...project, customComponents };
    try {
      if (projectLink?.type === 'folder') {
        await saveProjectToHandle(projectLink.handle, JSON.stringify(json, null, 2));
        showToast(tt('savedFolder', projectLink.name));
      } else if (projectLink?.type === 'repo') {
        await studioFolders.save(projectLink.folder, json);
        showToast(tt('savedProjectFile', projectLink.folder));
      }
    } catch (e) {
      showToast(tt('saveFailed', describeError(e, tt)));
    }
  };

  const shortcutRef = useRef<(e: KeyboardEvent) => void>(() => {});
  shortcutRef.current = (e: KeyboardEvent) => {
    if (route !== 'editor') return;
    const action = resolveShortcut(e);
    if (!action) return;
    e.preventDefault();
    if (action === 'toggleRun') handleToggleRun();
    else if (action === 'undo') handleUndo();
    else if (action === 'redo') handleRedo();
    else if (action === 'save') { if (projectLink) void handleSaveLinked(); else handleSaveToBrowser(); }
    else if (action === 'delete') {
      if (selectedWireId) {
        const wId = selectedWireId;
        setProject((p) => ({ ...p, wires: p.wires.filter((w) => w.id !== wId) }));
        setSelectedWireId(null);
      } else if (selectedNodeId && project.components.some((c) => c.id === selectedNodeId)) {
        // Boards are selected by default, so Delete only removes parts (use the Delete button for boards).
        const id = selectedNodeId;
        setProject((p) => ({
          ...p,
          boards: p.boards.filter((b) => b.id !== id),
          components: p.components.filter((c) => c.id !== id),
          wires: p.wires.filter((w) => w.from.nodeId !== id && w.to.nodeId !== id),
        }));
        setSelectedNodeId(null);
      }
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => shortcutRef.current(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const handleOpenTcsFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const raw = JSON.parse(String(reader.result));
        const tooNew = projectVersionRefusal(raw);
        if (tooNew) {
          setOpenNotices((prev) => [...prev, `This project was not opened: ${tooNew}.`]);
          return;
        }
        const { project: norm, diagnostics } = normalizeTcsProject(raw);
        setIsRunning(false);
        setProject(norm);
        rebuildEngine(norm);
        navigate('editor');
        setOpenNotices(diagnostics);
        showToast(tt('loaded', norm.name));
      } catch {
        showToast(tt('invalidTcs'));
      }
    };
    reader.readAsText(file);
  };

  const updateCompProp = (compId: string, key: string, value: any) =>
    setProject((p) => ({
      ...p,
      components: p.components.map((c) =>
        c.id === compId ? { ...c, props: { ...(c.props ?? {}), [key]: value } } : c
      ),
    }));
  const updateComp = (compId: string, patch: Partial<TcsComponent>) =>
    setProject((p) => ({
      ...p,
      components: p.components.map((c) => (c.id === compId ? { ...c, ...patch } : c)),
    }));

  const selectedComp = project.components.find((c) => c.id === selectedNodeId);
  const selectedBoard = project.boards.find((b) => b.id === selectedNodeId);
  const selectedCompDef = selectedComp
    ? getComponentDefinition(selectedComp.kind, mergedComponents)
    : undefined;
  const activeSnap = cpuSnapshots.find((s) => s.boardId === activeBoard?.id);
  const isWorkspaceRoute = route === 'editor' || route === 'analog';
  const boardOptionsBoard = project.boards.find((b) => b.id === boardOptionsId);
  const boardOptionsDef = boardOptionsBoard
    ? getBoardDefinition(boardOptionsBoard.boardKind, customBoards, boardOptionsBoard.revision)
    : undefined;

  const frameClass =
    devicePreview === 'mobile'
      ? 'preview-frame-mobile'
      : devicePreview === 'tablet'
      ? 'preview-frame-tablet'
      : '';

  const startResizingV = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = leftPaneWidth;
    const onMove = (mv: MouseEvent) => {
      setLeftPaneWidth(Math.max(300, Math.min(760, startW + (mv.clientX - startX))));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startResizingH = (e: React.MouseEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = dockHeight;
    const onMove = (mv: MouseEvent) => {
      setDockHeight(Math.max(140, Math.min(460, startH - (mv.clientY - startY))));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const stackSplitVertically = viewport.isMobile || (viewport.isTablet && viewport.width <= 900 && viewMode === 'both');
  const overlayInspector = !viewport.isMobile && viewport.width < 1240 && viewMode === 'both';
  const effectiveLeftWidth = Math.min(leftPaneWidth, Math.max(290, Math.round(viewport.width * 0.45)));
  const effectiveDockHeight = Math.min(dockHeight, Math.max(150, Math.round(viewport.height * 0.34)));

  return (
    <div className={`platform-shell ${frameClass}`} data-theme={theme} dir={isAr(uiLang) ? 'rtl' : 'ltr'}>
      <HostLiveBadge />
      {/* PERSISTENT GLOBAL PLATFORM HEADER WITH ALL PAGE TABS */}
      <SiteHeader
        activeRoute={route}
        theme={theme}
        compact={isWorkspaceRoute}
        isMobile={viewport.isMobile}
        isTablet={viewport.isTablet}
        uiLang={uiLang}
        devicePreview={devicePreview}
        onChangeDevicePreview={setDevicePreview}
        onChangeUiLang={(lang) => {
          setUiLang(lang);
          showToast(makeTT(lang)('langChanged', lang));
        }}
        onNavigate={navigate}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onNewProject={() => setShowNewProjectModal(true)}
        onOpenFolder={() => setShowFolder(true)}
        onOpenRadio={() => setShowRadio(true)}
        onOpenNoise={() => setShowNoise(true)}
        onOpenGitHub={getDesktopGit() ? () => setShowGitHub(true) : undefined}
      />
      {showRadio && <RadioPanel radio={radioSource} board={activeBoardDef ? { name: activeBoardDef.name, kind: activeBoardDef.kind, hasWifi: activeBoardDef.hasWifi, hasBle: activeBoardDef.hasBle } : null} lang={uiLang} onClose={() => setShowRadio(false)} />}
      {showNoise && <NoisePanel noise={getNoise(project)} lang={uiLang} onChange={(n) => setProjectState((p) => withNoise(p, n))} onClose={() => setShowNoise(false)} />}
      {showFolder && <FolderTreePanel ws={workspace} lang={uiLang} onClose={() => setShowFolder(false)} />}
      {showGitHub && <GitHubPanel lang={uiLang} onClose={() => setShowGitHub(false)} workspace={workspace.rootId ? { rootId: workspace.rootId, name: workspace.name } : null} onFilesChanged={workspace.markDiskChanged} />}

      {/* ALL SITE / PLATFORM PAGES */}
      {!isWorkspaceRoute && (
        <>
          {route === 'home' && (
            <LandingPage
              onNavigate={navigate}
              onLaunchBoard={(b) => handleLaunchFreshBoard(b)}
              onOpenUserProject={handleOpenUserProject}
              onOpenExample={handleOpenExample}
            />
          )}
          {route === 'examples' && (
            <ExamplesPage
              lang={uiLang}
              onOpenExample={handleOpenExample}
              onOpenUserProject={handleOpenUserProject}
            />
          )}
          {route === 'simulators' && (
            <BoardSimulatorsPage
              lang={uiLang}
              onLaunchBoard={(b) => handleLaunchFreshBoard(b)}
              onOpenDatasheet={(query, url) => setDatasheetModal({ query, url })}
            />
          )}
          {route === 'image-to-code' && (
            <ImageToCodePage
              onAddHeaderToProject={(fileName, content) => {
                if (!activeBoard) return;
                setProject((p) => ({
                  ...p,
                  fileGroups: {
                    ...p.fileGroups,
                    [activeBoard.activeFileGroupId]: [
                      ...(p.fileGroups[activeBoard.activeFileGroupId] ?? []),
                      { name: fileName, content },
                    ],
                  },
                }));
                navigate('editor');
                showToast(tt('addedFile', fileName, activeBoard.id));
              }}
            />
          )}
          {route === 'docs' && (
            <DocsPage
              lang={uiLang}
              onOpenDatasheet={(q) => setDatasheetModal({ query: q })}
              onOpenEditor={() => navigate('editor')}
            />
          )}
          {route === 'pricing' && (
            <PricingPage
              onNavigate={navigate}
              onOpenAiStudio={() => {
                navigate('editor');
                setShowAiModal(true);
              }}
            />
          )}
          {route === 'classroom' && (
            <ClassroomPage
              onOpenExample={handleOpenExample}
              onNavigate={navigate}
            />
          )}
          {route === 'projects' && (
            <MyProjectsPage
              lang={uiLang}
              sampleCounts={(() => { const sp = getWorkspaceUserProject().project; return { boards: sp.boards.length, parts: sp.components.length, wires: sp.wires.length }; })()}
              currentProject={project}
              savedWorkspaces={savedWorkspaces}
              customComponents={customComponents}
              onSaveCurrentProject={handleSaveToBrowser}
              onLoadSavedProject={(proj) => {
                setIsRunning(false);
                setOpenNotices([]);
                setProjectState(JSON.parse(JSON.stringify(proj)));
                rebuildEngine(proj);
                navigate('editor');
                showToast(tt('opened', proj.name));
              }}
              onDeleteSavedProject={(id) =>
                setSavedWorkspaces((prev) => prev.filter((e) => e.id !== id))
              }
              onOpenUserProject={handleOpenUserProject}
              onImportTcs={handleOpenTcsFile}
              onNewProject={() => setShowNewProjectModal(true)}
              onOpenComponentStudio={(draft) =>
                setCompStudioModal({ draft, isEditingBuiltin: false })
              }
              onPlaceCustomComponent={(def) => {
                handleAddComponent(def);
                navigate('editor');
              }}
            />
          )}
          {route === 'blog' && (
            <BlogPage
              onNavigate={navigate}
              onOpenExample={handleOpenExample}
            />
          )}
          {route === 'about' && (
            <AboutPage
              lang={uiLang}
              onNavigate={navigate}
              onOpenUserProject={handleOpenUserProject}
            />
          )}
          {route === 'apps' && (
            <AppsDownloadPage
              devicePreview={devicePreview}
              onChangeDevicePreview={setDevicePreview}
              onNavigate={navigate}
            />
          )}
        </>
      )}

      {/* FULL STUDIO EDITOR / PURE ANALOG WORKSPACE */}
      {isWorkspaceRoute && (
        <div className="studio-shell" style={{ flex: 1, minHeight: 0 }}>
          <EditorMenuBar
            getEmulationLevel={getEmulationLevel}
            getEngine={getEngine}
            uiLang={uiLang}
            projectName={project.name}
            isMobile={viewport.isMobile}
            onRenameProject={(name) => setProject((p) => ({ ...p, name }), false)}
            boards={project.boards}
            activeBoardId={activeBoard?.id ?? ''}
            customBoards={customBoards}
            isRunning={isRunning}
            isRecording={isRecording}
            simTimeMs={simTimeMs}
            simSpeed={simSpeed}
            viewMode={viewMode}
            explorerOpen={explorerOpen}
            bottomDockOpen={bottomDockOpen}
            showElectricalOverlay={showElectricalOverlay}
            snapToGrid={snapToGrid}
            canUndo={history.past.length > 0}
            canRedo={history.future.length > 0}
            onSelectBoard={(bId) => {
              setProject((p) => ({ ...p, activeBoardId: bId }), false);
              setActiveFileIndex(0);
            }}
            onOpenBoardOptions={(bId) => setBoardOptionsId(bId)}
            onNavigate={navigate}
            onCompile={() => handleCompile(true)}
            onToggleRun={handleToggleRun}
            onStep={handleStepOnce}
            onReset={() => {
              setIsRunning(false);
              rebuildEngine(project);
              showToast(tt('resetAll'));
            }}
            onChangeSpeed={setSimSpeed}
            achievedSpeed={achievedSpeed}
            pacing={pacingSnapshot}
            onChangeViewMode={setViewMode}
            onToggleExplorer={() => setExplorerOpen((v) => !v)}
            onToggleBottomDock={() => setBottomDockOpen((v) => !v)}
            onToggleElectricalOverlay={() => setShowElectricalOverlay((v) => !v)}
            onToggleSnapToGrid={() => setSnapToGrid((v) => !v)}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onFormatCode={handleFormatCode}
            onNewWorkspace={() => setShowNewProjectModal(true)}
            onNewAnalogWorkspace={() => navigate('analog')}
            onOpenUserProject={handleOpenUserProject}
            onSaveToBrowser={handleSaveToBrowser}
            onImportTcs={handleOpenTcsFile}
            onOpenToolchain={() => setShowToolchain(true)}
            onOpenProjectDialog={(t) => setOpenProjectTab(t)}
            linkedLabel={projectLink ? (projectLink.type === 'folder' ? projectLink.name : `Projects/${projectLink.folder}`) : undefined}
            onSaveLinked={handleSaveLinked}
            onSaveTcs={() =>
              handleDownloadText(
                `${project.name.replace(/\s+/g, '-').toLowerCase()}.tcs`,
                JSON.stringify({ ...project, customComponents }, null, 2),
                'application/json'
              )
            }
            onExportBom={() =>
              handleDownloadText(
                `${project.name}-bom.csv`,
                exportBomCsv(project, customBoards, mergedComponents),
                'text/csv'
              )
            }
            onExportSvg={() =>
              handleDownloadText(
                `${project.name}-schematic.svg`,
                exportSchematicSvg(project, customBoards, mergedComponents),
                'image/svg+xml'
              )
            }
            onExportPng={() =>
              handleDownloadPng(
                exportSchematicSvg(project, customBoards, mergedComponents),
                `${project.name}-schematic.png`
              )
            }
            onExportSpice={() =>
              handleDownloadText(
                `${project.name}.cir`,
                exportSpiceNetlist(project, customBoards, mergedComponents)
              )
            }
            onExportKicad={() =>
              handleDownloadText(
                `${project.name}.net`,
                exportKicadNetlist(project, customBoards, mergedComponents)
              )
            }
            onExportReport={() =>
              handleDownloadText(
                `${project.name}-report.md`,
                exportMarkdownReport(project, telemetry, customBoards, mergedComponents)
              )
            }
            onAutoWireSelected={() => {
              if (selectedComp) handleSmartAutoWire(selectedComp.id);
              else if (project.components[0]) handleSmartAutoWire(project.components[0].id);
            }}
            onOpenPicker={() => setShowPickerModal(true)}
            onOpenHexUpload={() => activeBoard && setHexModalBoardId(activeBoard.id)}
            onOpenSdkConfig={() => activeBoard && setSdkModalBoardId(activeBoard.id)}
            onOpenComponentStudio={() => setCompStudioModal({ draft: null, isEditingBuiltin: false })}
            onOpenCustomChip={() => setShowCustomChipModal(true)}
            onOpenLibraries={() => activeBoard && setShowLibraryModal(true)}
            onOpenDatasheets={() =>
              setDatasheetModal({
                query: activeBoardDef?.shortName || 'ESP32-S3',
                url: activeBoardDef?.datasheetUrl,
              })
            }
            onOpenIotGateway={() => setShowIotModal(true)}
            onOpenAiStudio={() => setShowAiModal(true)}
            onOpenExtras={() => setShowExtrasModal(true)}
            onOpenVerify={(t = 'verify') => setVerifyModalTab(t)}
            onOpenShare={() => setShowShareModal(true)}
            onOpenFlashUsb={() => setShowFlashModal(true)}
            onOpenNoise={() => setShowNoise(true)}
            onOpenRecord={() => setShowRecordModal(true)}
            onStartTour={() => setShowTour(true)}
          />

          <div
            className="studio-main"
            style={{
              flexDirection: stackSplitVertically ? 'column' : 'row',
              position: 'relative',
            }}
          >
            {/* DESKTOP / TABLET OR MOBILE-CODE: LEFT CODE IDE + HEX + LINUX CLI + VIRTUAL FS */}
            {((!viewport.isMobile && (viewMode === 'code' || viewMode === 'both')) ||
              (viewport.isMobile && mobileEditorTab === 'code')) &&
              activeBoard &&
              activeBoardDef && (
                <aside
                  className="left-palette"
                  style={{
                    width: stackSplitVertically
                      ? '100%'
                      : viewMode === 'code'
                      ? '100%'
                      : viewport.isTablet
                      ? '42%'
                      : effectiveLeftWidth,
                    height: !viewport.isMobile && stackSplitVertically ? '44%' : undefined,
                    flex: viewport.isMobile ? 1 : undefined,
                    borderRight: stackSplitVertically ? 'none' : '1px solid var(--border)',
                    borderBottom: !viewport.isMobile && stackSplitVertically ? '1px solid var(--border)' : 'none',
                    borderLeft: 'none',
                  }}
                >
                  <div className="panel-header" style={{ padding: '4px 8px', gap: 4 }}>
                    <div className="tab-strip">
                      <button
                        className={`tab-btn ${leftPaneTab === 'code' ? 'active' : ''}`}
                        onClick={() => setLeftPaneTab('code')}
                      >
                        <Code2 size={12} /> {ebt('tabCode')}
                      </button>
                      {/* No pane that configures a board is offered for a board nothing defines: no firmware pane, no
                          SDK/CLI pane, no virtual flash filesystem. The code pane stays, with the refusal in it. */}
                      {!activeBoardDef.unresolved && (
                      <button
                        className={`tab-btn ${leftPaneTab === 'hex' ? 'active' : ''}`}
                        onClick={() => setLeftPaneTab('hex')}
                      >
                        <FileCode2 size={12} /> .HEX / Bin
                      </button>
                      )}
                      {!activeBoardDef.unresolved && (
                      <button
                        className={`tab-btn ${leftPaneTab === 'cli' ? 'active' : ''}`}
                        onClick={() => setLeftPaneTab('cli')}
                      >
                        <Terminal size={12} /> {activeBoardDef.family === 'arm-cortex-a' ? ebt('tabBash') : ebt('tabCli')}
                      </button>
                      )}
                      {!activeBoardDef.unresolved && (
                      <button
                        className={`tab-btn ${leftPaneTab === 'vfs' ? 'active' : ''}`}
                        onClick={() => setLeftPaneTab('vfs')}
                      >
                        <HardDrive size={12} /> {ebt('tabVfs')}
                      </button>
                      )}
                    </div>
                  </div>

                  {leftPaneTab === 'code' && (
                    <>
                      <div className="panel-header" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                          {activeBoardDef.unresolved ? (
                            <span className="chip" style={{ flex: 1, minWidth: 140, color: 'var(--chip-orange-fg)' }}>
                              Board not found: no language runs on it
                            </span>
                          ) : (
                          <select
                            className="select"
                            style={{ flex: 1, minWidth: 140 }}
                            value={activeBoard.languageMode}
                            onChange={(e) => {
                              const nextMode = e.target.value as LanguageMode;
                              setProject((p) => ({
                                ...p,
                                boards: p.boards.map((b) =>
                                  b.id === activeBoard.id ? { ...b, languageMode: nextMode } : b
                                ),
                              }));
                              if (nextMode === 'hex') setLeftPaneTab('hex');
                            }}
                          >
                            {activeBoardDef.supportedLanguages.map((lang) => (
                              <option key={lang} value={lang}>
                                {lang === 'espidf'
                                  ? 'ESP-IDF (Native FreeRTOS C)'
                                  : lang === 'arduino'
                                  ? 'Arduino C++'
                                  : lang === 'stm32hal'
                                  ? 'STM32Cube HAL C'
                                  : lang === 'avrc'
                                  ? 'AVR Bare-Metal C'
                                  : lang === 'micropython'
                                  ? 'MicroPython'
                                  : 'Direct .HEX / Binary CPU'}
                              </option>
                            ))}
                          </select>
                          )}

                          {/* An unresolved board draws no control that configures a board: no sdkconfig, no arduino-cli
                              build (its family is the placeholder's avr8, so the old family test let it through), no
                              uploader. The mechanical rule, not a judgement per control. */}
                          {!activeBoardDef.unresolved && isEspBoard(activeBoardDef) && (
                            <button className="btn btn-sm btn-warning" onClick={() => setSdkModalBoardId(activeBoard.id)}>
                              <Sliders size={11} /> sdkconfig
                            </button>
                          )}
                          {isEspBoard(activeBoardDef) && activeBoard.languageMode === 'espidf' && projectLink?.type === 'repo' && (
                            <button className="btn btn-sm" title="Build this project with the ESP-IDF you installed. Asks before it runs." onClick={() => setIdfModalBoardId(activeBoard.id)}>
                              <Hammer size={11} /> Build (ESP-IDF)
                            </button>
                          )}
                          {!activeBoardDef.unresolved && activeBoardDef.family === 'avr8' && (
                            <button className="btn btn-sm" title="Compile a sketch (.ino) with the arduino-cli you installed, and load the hex it produces." onClick={() => setArduinoModalBoardId(activeBoard.id)}>
                              <Hammer size={11} /> Build (.ino)
                            </button>
                          )}
                          {!activeBoardDef.unresolved && (
                            <button className="btn btn-sm btn-primary" onClick={() => setHexModalBoardId(activeBoard.id)}>
                              <Upload size={11} /> .HEX
                            </button>
                          )}
                        </div>

                        {!activeBoardDef.unresolved && (
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                          <select
                            className="select"
                            style={{ flex: 1, minWidth: 130 }}
                            value=""
                            onChange={(e) => {
                              const tpl = getStarterTemplatesForProjectBoard(activeBoard, customBoards).find((t) => t.id === e.target.value);
                              if (!tpl) return;
                              setProject((p) => ({
                                ...p,
                                boards: p.boards.map((b) =>
                                  b.id === activeBoard.id ? { ...b, languageMode: tpl.language } : b
                                ),
                                fileGroups: {
                                  ...p.fileGroups,
                                  [activeBoard.activeFileGroupId]: [{ name: tpl.fileName, content: tpl.code }],
                                },
                              }));
                              setActiveFileIndex(0);
                              showToast(tt('loaded', tpl.title));
                            }}
                          >
                            <option value="">{ebt('tplPick')}</option>
                            {getStarterTemplatesForProjectBoard(activeBoard, customBoards).map((t) => (
                              <option key={t.id} value={t.id}>[{t.language.toUpperCase()}] {t.title}</option>
                            ))}
                          </select>
                          <button
                            className="btn btn-sm"
                            onClick={() => {
                              const code = generateFirmwareForCircuit(project, activeBoard, customBoards, mergedComponents);
                              setProject((p) => ({
                                ...p,
                                fileGroups: {
                                  ...p.fileGroups,
                                  [activeBoard.activeFileGroupId]: [{ name: activeFile?.name ?? 'main.c', content: code }],
                                },
                              }));
                              showToast(tt('autoFwWired'));
                            }}
                          >
                            <Wand2 size={11} /> {ebt('autoCode')}
                          </button>
                          <button className="btn btn-sm" onClick={() => setShowLibraryModal(true)}>
                            <Package size={11} /> {ebt('libs', activeBoard.libraries.length)}
                          </button>
                          {isEspBoard(activeBoardDef) && (
                            <button className="btn btn-sm" onClick={() => setShowIotModal(true)} title="Wi-Fi & MQTT Gateway">
                              <Wifi size={11} />
                            </button>
                          )}
                        </div>
                        )}
                      </div>

                      <SyntaxCodeEditor
                        lang={uiLang}
                        boardId={activeBoard.id}
                        boardDef={activeBoardDef}
                        languageMode={activeBoard.languageMode}
                        files={activeFiles}
                        activeFileIndex={activeFileIndex}
                        explorerOpen={!viewport.isMobile && explorerOpen}
                        activeDebugLine={activeSnap?.activeLine}
                        onSelectFile={setActiveFileIndex}
                        aiPreview={aiPreview}
                        aiMarks={aiMarks}
                        onClearAiMarks={() => setAiMarks({})}
                        onChangeFileContent={(idx, content) => {
                          const editedPath = activeFiles[idx] ? `${activeBoard.id}/${activeFiles[idx].name}` : '';
                          setAiMarks((m) => {
                            if (!m[editedPath]) return m;
                            const { [editedPath]: _drop, ...rest } = m;
                            return rest;
                          });
                          setProject((p) => ({
                            ...p,
                            fileGroups: {
                              ...p.fileGroups,
                              [activeBoard.activeFileGroupId]: activeFiles.map((f, i) =>
                                i === idx ? { ...f, content } : f
                              ),
                            },
                          }), false);
                        }}
                        onCreateFile={(fileName, content = '') => {
                          setProject((p) => ({
                            ...p,
                            fileGroups: {
                              ...p.fileGroups,
                              [activeBoard.activeFileGroupId]: [...activeFiles, { name: fileName, content }],
                            },
                          }));
                          setActiveFileIndex(activeFiles.length);
                        }}
                        onDeleteFile={(idx) => {
                          setProject((p) => ({
                            ...p,
                            fileGroups: {
                              ...p.fileGroups,
                              [activeBoard.activeFileGroupId]: activeFiles.filter((_, i) => i !== idx),
                            },
                          }));
                          setActiveFileIndex(0);
                        }}
                        onToggleExplorer={() => setExplorerOpen((v) => !v)}
                      />
                    </>
                  )}

                  {leftPaneTab === 'hex' && (
                    <div style={{ flex: 1, padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-bright)', borderRadius: 9, padding: 12 }}>
                        <div style={{ fontWeight: 700, color: 'var(--syn-preproc)', marginBottom: 4 }}>
                          Direct Binary (.HEX / .UF2 / .BIN / .ELF) Loader
                        </div>
                        <div style={{ fontSize: 12 }}>
                          {activeBoard.firmwareBinary
                            ? `Loaded ${activeBoard.firmwareBinary.fileName} (${activeBoard.firmwareBinary.totalBytes} bytes · ${activeBoard.firmwareBinary.archHint})`
                            : 'Upload a .HEX / .BIN / .UF2 file or choose a built-in verified sample binary.'}
                        </div>
                        <button className="btn btn-primary" style={{ marginTop: 10 }} onClick={() => setHexModalBoardId(activeBoard.id)}>
                          <Upload size={14} /> Upload / Inspect .HEX
                        </button>
                      </div>
                      {activeBoard.firmwareBinary?.rawText && (
                        <pre className="mono" style={{ flex: 1, margin: 0, background: 'var(--code-bg)', border: '1px solid var(--border)', borderRadius: 7, padding: 10, fontSize: 11, overflow: 'auto', color: '#93c5fd' }}>
                          {activeBoard.firmwareBinary.rawText}
                        </pre>
                      )}
                    </div>
                  )}

                  {leftPaneTab === 'cli' && (
                    <InteractiveCliTerminal
                      board={activeBoard}
                      boardDef={activeBoardDef}
                      project={project}
                      telemetry={telemetry}
                      vfsFiles={activeVfsFiles}
                      onRunSimulation={() => {
                        if (!isRunning) handleToggleRun();
                      }}
                      onCompileFirmware={() => handleCompile(true)}
                    />
                  )}

                  {leftPaneTab === 'vfs' && (
                    <VirtualFileSystemPanel
                      board={activeBoard}
                      files={activeVfsFiles}
                      onChangeFiles={(nextFiles) =>
                        setVfsByBoard((prev) => ({ ...prev, [activeBoard.id]: nextFiles }))
                      }
                    />
                  )}
                </aside>
              )}

            {/* Desktop Vertical Split Resizer */}
            {viewport.isDesktop && !stackSplitVertically && viewMode === 'both' && activeBoard && (
              <div className="pane-resizer-v" onMouseDown={startResizingV} title="Drag to resize Code & Canvas split" />
            )}

            {/* CIRCUIT CANVAS + BOTTOM DOCK (DESKTOP/TABLET SPLIT OR MOBILE CANVAS/CONSOLE TABS) */}
            {((!viewport.isMobile && viewMode !== 'code') ||
              (viewport.isMobile && (mobileEditorTab === 'circuit' || mobileEditorTab === 'console'))) && (
              <div className="center-workspace">
                {(!viewport.isMobile || mobileEditorTab === 'circuit') && (
                  <div style={{ flex: 1, position: 'relative', display: 'flex', minHeight: 0 }}>
                    <CircuitCanvas
                      lang={uiLang}
                      project={project}
                      telemetry={telemetry}
                      peripheralState={peripheralState}
                      customBoards={customBoards}
                      customComponents={mergedComponents}
                      selectedNodeId={selectedNodeId}
                      selectedWireId={selectedWireId}
                      isRunning={isRunning}
                      isMobile={viewport.isMobile}
                      activeWireColor={activeWireColor}
                      showElectricalOverlay={showElectricalOverlay}
                      snapToGrid={snapToGrid}
                      canUndo={history.past.length > 0}
                      canRedo={history.future.length > 0}
                      onChangeWireColor={setActiveWireColor}
                      onRecolorSelectedWire={(wId, color) =>
                        setProject((p) => ({
                          ...p,
                          wires: p.wires.map((w) => (w.id === wId ? { ...w, color } : w)),
                        }))
                      }
                      onToggleElectricalOverlay={() => setShowElectricalOverlay((v) => !v)}
                      onToggleSnapToGrid={() => setSnapToGrid((v) => !v)}
                      onUndo={handleUndo}
                      onRedo={handleRedo}
                      onOpenPicker={() => setShowPickerModal(true)}
                      onOpenVerify={() => setVerifyModalTab('verify')}
                      onOpenScope={() => {
                        if (viewport.isMobile) {
                          setMobileEditorTab('console');
                        } else {
                          setBottomDockOpen(true);
                        }
                        setDockTab('scope');
                      }}
                      onOpenInspector={viewport.isMobile ? () => setMobileEditorTab('inspector') : undefined}
                      onSelectNode={setSelectedNodeId}
                      onBeginGesture={() => setHistory((h) => pushHistory(h, project))}
                      onSelectWire={setSelectedWireId}
                      onMoveBoard={(id, x, y) =>
                        setProject((p) => ({
                          ...p,
                          boards: p.boards.map((b) => (b.id === id ? { ...b, x, y } : b)),
                        }), false)
                      }
                      onMoveComponent={(id, x, y) =>
                        setProject((p) => ({
                          ...p,
                          components: p.components.map((c) => (c.id === id ? { ...c, x, y } : c)),
                        }), false)
                      }
                      onRotateComponent={(id) =>
                        setProject((p) => ({
                          ...p,
                          components: p.components.map((c) =>
                            c.id === id ? { ...c, rotation: ((c.rotation ?? 0) + 90) % 360 } : c
                          ),
                        }))
                      }
                      onDeleteNode={(id) => {
                        setProject((p) => ({
                          ...p,
                          boards: p.boards.filter((b) => b.id !== id),
                          components: p.components.filter((c) => c.id !== id),
                          wires: p.wires.filter((w) => w.from.nodeId !== id && w.to.nodeId !== id),
                        }));
                        setSelectedNodeId(null);
                      }}
                      onDeleteWire={(wId) => {
                        setProject((p) => ({ ...p, wires: p.wires.filter((w) => w.id !== wId) }));
                        setSelectedWireId(null);
                      }}
                      onAddWire={(wire) => setProject((p) => ({ ...p, wires: [...p.wires, wire] }))}
                      onUpdateWire={(wId, waypoints) =>
                        setProject((p) => ({
                          ...p,
                          wires: p.wires.map((w) => {
                            if (w.id !== wId) return w;
                            const { waypoints: _old, ...rest } = w;
                            return waypoints && waypoints.length > 0 ? { ...rest, waypoints } : rest;
                          }),
                        }), false)
                      }
                      onUpdateCompProp={updateCompProp}
                      symbolStyle={symbolStyle}
                      onChangeSymbolStyle={setSymbolStyle}
                      onOpenComponentProps={setPropsCompId}
                      onOpenBoardOptions={setBoardOptionsId}
                      onDuplicateComp={(compId) => {
                        const orig = project.components.find((c) => c.id === compId);
                        if (!orig) return;
                        const copy: TcsComponent = {
                          ...JSON.parse(JSON.stringify(orig)),
                          id: `${orig.kind}-${Date.now().toString(36).slice(-4)}`,
                          x: orig.x + 30,
                          y: orig.y + 30,
                        };
                        setProject((p) => ({ ...p, components: [...p.components, copy] }));
                        setSelectedNodeId(copy.id);
                      }}
                      onEditComponent={(kind) => {
                        const def = getComponentDefinition(kind, mergedComponents);
                        setCompStudioModal({
                          draft: def,
                          isEditingBuiltin: COMPONENT_CATALOG.some((b) => b.kind === kind),
                        });
                      }}
                      onOpenDatasheet={(query, url) => setDatasheetModal({ query, url })}
                      onOpenHexUpload={(boardId) => setHexModalBoardId(boardId)}
                      onDropFirmwareFile={handleDropFirmwareFile}
                      onSmartAutoWire={handleSmartAutoWire}
                    />
                  </div>
                )}

                {!viewport.isMobile && bottomDockOpen && (
                  <div className="pane-resizer-h" onMouseDown={startResizingH} title="Drag to resize Instruments Dock" />
                )}

                {((!viewport.isMobile && bottomDockOpen) || (viewport.isMobile && mobileEditorTab === 'console')) && (
                  <div
                    style={
                      viewport.isMobile
                        ? { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }
                        : { height: effectiveDockHeight, display: 'flex', flexDirection: 'column', flexShrink: 0 }
                    }
                  >
                    <BottomDock
                      lang={uiLang}
                      activeTab={dockTab}
                      onChangeTab={setDockTab}
                      activeBoard={activeBoard}
                      activeBoardDef={activeBoardDef}
                      buildLogs={buildLogs}
                      onRunCompile={() => handleCompile(true)}
                      serialLog={activeBoard ? serialLogs[activeBoard.id] ?? '' : ''}
                      onClearSerial={() => {
                        if (activeBoard) setSerialLogs((s) => ({ ...s, [activeBoard.id]: '' }));
                      }}
                      onSendSerial={(txt) => {
                        if (activeBoard) engineRef.current?.sendSerialInput(activeBoard.id, txt);
                      }}
                      onUpdateBaud={(baud) => {
                        if (!activeBoard) return;
                        setProject((p) => ({
                          ...p,
                          boards: p.boards.map((b) =>
                            b.id === activeBoard.id ? { ...b, serialBaudRate: baud } : b
                          ),
                        }));
                      }}
                      scopeSamples={scopeSamples}
                      logicSamples={logicSamples}
                      protocolEvents={protocolEvents}
                      telemetry={telemetry}
                      cpuSnapshots={cpuSnapshots}
                      onOpenFullAi={() => setShowAiModal(true)}
                      aiPanel={aiPanel}
                      monitorPanel={monitorPanel}
                    />
                  </div>
                )}
              </div>
            )}

            {/* MOBILE FULL-WIDTH TOOLS LAUNCHPAD TAB */}
            {viewport.isMobile && mobileEditorTab === 'tools' && (
              <div style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ fontWeight: 700, fontSize: 14 }}>{ebt('mobToolsTitle')}</div>
                <div className="mobile-nav-grid">
                  <button className="btn btn-primary" onClick={() => setShowTour(true)}>
                    <BookOpen size={14} /> {ebt('mobTour')}
                  </button>
                  <button className="btn btn-primary" onClick={() => setShowPickerModal(true)}>
                    <Plus size={14} /> {ebt('mobAddPartBoard')}
                  </button>
                  <button className="btn" onClick={() => setShowNewProjectModal(true)}>
                    <Cpu size={14} /> {ebt('mobNewProject')}
                  </button>
                  <button className="btn" onClick={() => activeBoard && setHexModalBoardId(activeBoard.id)}>
                    <Upload size={14} /> {ebt('loadFirmware')}
                  </button>
                  <button className="btn" onClick={() => setCompStudioModal({ draft: null, isEditingBuiltin: false })}>
                    <Wrench size={14} /> {ebt('buildPart')}
                  </button>
                  <button className="btn" onClick={() => setShowCustomChipModal(true)}>
                    <Cpu size={14} /> {ebt('buildChip')}
                  </button>
                  {/* No datasheet for a board nothing defines. This button fell back to 'ESP32-S3' when the board had no
                      short name, which named a chip this board is not. */}
                  {!activeBoardDef?.unresolved && (
                    <button className="btn" onClick={() => setDatasheetModal({ query: activeBoardDef?.shortName || 'ESP32-S3', url: activeBoardDef?.datasheetUrl })}>
                      <BookOpen size={14} /> {ebt('mobDatasheets')}
                    </button>
                  )}
                  <button className="btn" onClick={() => setVerifyModalTab('verify')}>
                    <ShieldCheck size={14} color="#4ade80" /> {ebt('checkCircuit')}
                  </button>
                  <button className="btn btn-warning" onClick={() => setShowAiModal(true)}>
                    <Sparkles size={14} /> {ebt('mobAiStudio')}
                  </button>
                  <button className="btn" onClick={() => setShowFlashModal(true)}>
                    <Usb size={14} /> {ebt('sendToBoard')}
                  </button>
                  <button className="btn" onClick={() => setShowIotModal(true)}>
                    <Wifi size={14} /> {ebt('mobWifiMqtt')}
                  </button>
                  <button className="btn" data-testid="tools-radio" onClick={() => setShowRadio(true)}>
                    <Wifi size={14} /> {ebt('mobRadio')}
                  </button>
                  <button className="btn" data-testid="tools-noise" onClick={() => setShowNoise(true)}>
                    <Activity size={14} /> {ebt('mobNoise')}
                  </button>
                  <button className="btn" onClick={() => setShowShareModal(true)}>
                    <Share2 size={14} /> {ebt('mobShare')}
                  </button>
                  <button className="btn" onClick={() => setShowRecordModal(true)}>
                    <Video size={14} /> {ebt('mobRecord')}
                  </button>
                  <button className="btn" onClick={handleSaveToBrowser}>
                    <Save size={14} /> {ebt('mobSaveSnap')}
                  </button>
                  <button
                    className="btn btn-success"
                    onClick={() =>
                      handleDownloadText(
                        `${project.name.replace(/\s+/g, '-').toLowerCase()}.tcs`,
                        JSON.stringify({ ...project, customComponents }, null, 2),
                        'application/json'
                      )
                    }
                  >
                    <Download size={14} /> {ebt('mobExportTcs')}
                  </button>
                  <button
                    className="btn"
                    onClick={() =>
                      handleDownloadText(
                        `${project.name}-bom.csv`,
                        exportBomCsv(project, customBoards, mergedComponents),
                        'text/csv'
                      )
                    }
                  >
                    <Download size={14} /> {ebt('mobExportBom')}
                  </button>
                  <button className="btn" onClick={() => navigate('apps')}>
                    <Smartphone size={14} /> {ebt('mobInstallApp')}
                  </button>
                </div>
              </div>
            )}

            {/* COMPACT PART INSPECTOR SIDEBAR (OVERLAYS BELOW 1240px SO CANVAS NEVER CRUSHES) */}
            {((!viewport.isMobile && selectedComp && selectedCompDef && viewMode !== 'code') ||
              (viewport.isMobile && mobileEditorTab === 'inspector')) && (
              <aside
                className="right-ide"
                style={{
                  width: viewport.isMobile ? '100%' : 268,
                  flex: viewport.isMobile ? 1 : undefined,
                  borderLeft: viewport.isMobile ? 'none' : '1px solid var(--border)',
                  ...(overlayInspector
                    ? {
                        position: 'absolute',
                        right: 0,
                        top: 0,
                        bottom: 0,
                        zIndex: 35,
                        boxShadow: '-12px 0 28px rgba(0,0,0,0.55)',
                      }
                    : {}),
                }}
              >
                {selectedComp && selectedCompDef ? (
                  <>
                    <div className="panel-header">
                      <b style={{ fontSize: 12.5 }}>{selectedCompDef.name}</b>
                      <button className="btn btn-sm" onClick={() => setSelectedNodeId(null)}>×</button>
                    </div>
                    <div style={{ flex: 1, overflowY: 'auto', padding: 10, display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button className="btn btn-sm btn-primary" style={{ flex: 1 }} onClick={() => handleSmartAutoWire(selectedComp.id)}>
                          <Zap size={12} /> Auto-Wire
                        </button>
                        <button
                          className="btn btn-sm"
                          onClick={() =>
                            setCompStudioModal({
                              draft: selectedCompDef,
                              isEditingBuiltin: COMPONENT_CATALOG.some((b) => b.kind === selectedCompDef.kind),
                            })
                          }
                        >
                          <Edit3 size={12} /> Edit
                        </button>
                      </div>

                      {familyOf(selectedComp.kind) && (
                        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, fontWeight: 700 }}>
                          Module
                          <select
                            value={selectedComp.kind}
                            onChange={(e) => {
                              const res = switchModule(project, selectedComp.id, e.target.value, (k) => getComponentDefinition(k, mergedComponents).pins.map((q) => q.id));
                              setProject(() => res.project);
                              const label = familyOf(selectedComp.kind)!.members.find((m) => m.kind === e.target.value)?.label ?? e.target.value;
                              const sw = switchToast(tt, label, res.dropped);
                              if (sw) showToast(sw);
                            }}
                          >
                            {familyOf(selectedComp.kind)!.members.map((m) => (
                              <option key={m.kind} value={m.kind}>{m.label}</option>
                            ))}
                          </select>
                        </label>
                      )}

                      {getPropertyFields(selectedCompDef).map((ctrl) => (
                        <PropertyControl
                          key={ctrl.key}
                          ctrl={ctrl}
                          value={selectedComp.props?.[ctrl.key] ?? selectedCompDef.defaultProps[ctrl.key]}
                          onChange={(val) => updateCompProp(selectedComp.id, ctrl.key, val)}
                        />
                      ))}

                      <div style={{ background: 'var(--bg-deep)', border: '1px solid var(--border)', borderRadius: 8, padding: 8 }}>
                        <div style={{ fontSize: 11, fontWeight: 700, marginBottom: 4 }}>Live SPICE Voltages</div>
                        {selectedCompDef.pins.map((p) => {
                          const v = telemetry.nodeVoltages[`${selectedComp.id}:${p.id}`] ?? 0;
                          return (
                            <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                              <span>{p.label}</span>
                              <b className="mono">{v.toFixed(2)} V</b>
                            </div>
                          );
                        })}
                      </div>

                      <button
                        className="btn btn-sm"
                        onClick={() =>
                          setDatasheetModal({
                            query: selectedCompDef.partNumber || selectedCompDef.name,
                            url: selectedCompDef.datasheetUrl,
                          })
                        }
                      >
                        <BookOpen size={12} /> {ebt('mobFetchDatasheet')}
                      </button>
                    </div>
                  </>
                ) : (
                  <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <b>{ebt('mobNoComp')}</b>
                    <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                      {ebt('mobNoCompHint')}
                    </div>
                    {activeBoard && activeBoardDef && (
                      <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 8, padding: 10 }}>
                        <div style={{ fontWeight: 700, fontSize: 13 }}>{activeBoardDef.name}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                          {ebt('mobMode', activeBoard.languageMode.toUpperCase(), activeBoard.serialBaudRate)}
                        </div>
                        <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                          <button className="btn btn-sm btn-primary" onClick={() => setBoardOptionsId(activeBoard.id)}>
                            {ebt('mobBoardOptions')}
                          </button>
                          <button className="btn btn-sm" onClick={() => setHexModalBoardId(activeBoard.id)}>
                            {ebt('mobFlashHex')}
                          </button>
                        </div>
                      </div>
                    )}
                    <button className="btn btn-primary" onClick={() => setMobileEditorTab('circuit')}>
                      {ebt('mobBackCanvas')}
                    </button>
                  </div>
                )}
              </aside>
            )}
          </div>

          {/* Persistent Mobile 5-Tab Bottom Navigation Bar */}
          {viewport.isMobile && (
            <nav className="mobile-bottom-tabs" aria-label="Mobile Studio Views">
              <button
                className={`mobile-tab-btn ${mobileEditorTab === 'circuit' ? 'active' : ''}`}
                onClick={() => setMobileEditorTab('circuit')}
              >
                <Activity size={16} />
                <span>{ebt('mobTabCircuit')}</span>
              </button>
              <button
                className={`mobile-tab-btn ${mobileEditorTab === 'code' ? 'active' : ''}`}
                onClick={() => setMobileEditorTab('code')}
              >
                <Code2 size={16} />
                <span>{ebt('mobTabCode')}</span>
              </button>
              <button
                className={`mobile-tab-btn ${mobileEditorTab === 'console' ? 'active' : ''}`}
                onClick={() => setMobileEditorTab('console')}
              >
                <Terminal size={16} />
                <span>{ebt('mobTabConsole')}</span>
              </button>
              <button
                className={`mobile-tab-btn ${mobileEditorTab === 'inspector' ? 'active' : ''}`}
                onClick={() => setMobileEditorTab('inspector')}
              >
                <Sliders size={16} />
                <span>{ebt('mobTabInspector')}</span>
              </button>
              <button
                className={`mobile-tab-btn ${mobileEditorTab === 'tools' ? 'active' : ''}`}
                onClick={() => setMobileEditorTab('tools')}
              >
                <Wrench size={16} />
                <span>{ebt('mobTabTools')}</span>
              </button>
            </nav>
          )}
        </div>
      )}

      {/* MODALS */}
      {showNewProjectModal && (
        <NewProjectDialog
          onCreateProject={(boardDef, name, lang, code, fileName) =>
            handleLaunchFreshBoard(boardDef, name, lang, code, fileName)
          }
          onStartAnalog={(name) => {
            const analogDemo = DEMO_PROJECTS.find((d) => d.id === 'analog-ne555-oscillator');
            if (analogDemo) {
              const clone = JSON.parse(JSON.stringify(analogDemo.project)) as TcsProject;
              clone.name = name;
              setProjectState(clone);
              rebuildEngine(clone);
              navigate('analog');
              showToast(tt('createdAnalog', name));
            }
          }}
          onClose={() => setShowNewProjectModal(false)}
        />
      )}

      {verifyModalTab && (
        <CircuitVerificationModal
          project={project}
          telemetry={telemetry}
          customBoards={customBoards}
          customComponents={mergedComponents}
          initialTab={verifyModalTab}
          onAutoWireAll={() => {
            if (project.components[0]) handleSmartAutoWire(project.components[0].id);
          }}
          onClose={() => setVerifyModalTab(null)}
        />
      )}

      <GuidedTour open={showTour} lang={uiLang} onClose={() => setShowTour(false)} />

      {showShareModal && (
        <ShareEmbedModal
          project={project}
          onDownloadTcs={() =>
            handleDownloadText(
              `${project.name.replace(/\s+/g, '-').toLowerCase()}.tcs`,
              JSON.stringify({ ...project, customComponents }, null, 2),
              'application/json'
            )
          }
          onClose={() => setShowShareModal(false)}
        />
      )}

      {showFlashModal && activeBoard && activeBoardDef && (
        <WebSerialFlashModal
          board={activeBoard}
          boardDef={activeBoardDef}
          onClose={() => setShowFlashModal(false)}
        />
      )}

      {showRecordModal && (
        <RecordSimModal
          isRecording={isRecording}
          recordedFramesCount={recordedFrames.length}
          onToggleRecord={() => setIsRecording((r) => !r)}
          onExportSessionJson={() =>
            handleDownloadText(
              `${project.name}-trace.json`,
              JSON.stringify({ project: project.name, frames: recordedFrames }, null, 2),
              'application/json'
            )
          }
          onExportSvgSnapshot={() =>
            handleDownloadText(
              `${project.name}-snapshot.svg`,
              exportSchematicSvg(project, customBoards, mergedComponents),
              'image/svg+xml'
            )
          }
          onExportPngSnapshot={() =>
            handleDownloadPng(
              exportSchematicSvg(project, customBoards, mergedComponents),
              `${project.name}-snapshot.png`
            )
          }
          onClose={() => setShowRecordModal(false)}
        />
      )}

      {propsCompId && (() => {
        const pc = project.components.find((c) => c.id === propsCompId);
        if (!pc) return null;
        const pd = getComponentDefinition(pc.kind, mergedComponents);
        return (
          <PropertiesModal
            comp={pc}
            def={pd}
            telemetry={telemetry}
            onUpdateProp={(k, v) => updateCompProp(pc.id, k, v)}
            onUpdateComp={(patch) => updateComp(pc.id, patch)}
            onEditDefinition={() => {
              setPropsCompId(null);
              setCompStudioModal({ draft: pd, isEditingBuiltin: COMPONENT_CATALOG.some((b) => b.kind === pd.kind) });
            }}
            onOpenDatasheet={() => setDatasheetModal({ query: pd.partNumber || pd.name, url: pd.datasheetUrl })}
            onClose={() => setPropsCompId(null)}
            lang={uiLang}
          />
        );
      })()}

      {boardOptionsBoard && boardOptionsDef && (
        <BoardOptionsModal
          board={boardOptionsBoard}
          boardDef={boardOptionsDef}
          lang={uiLang}
          canDelete={project.boards.length > 1}
          onUpdateBoard={(patch) =>
            setProject((p) => ({
              ...p,
              boards: p.boards.map((b) =>
                b.id === boardOptionsBoard.id ? { ...b, ...patch } : b
              ),
            }))
          }
          onOpenSdkConfig={() => setSdkModalBoardId(boardOptionsBoard.id)}
          onOpenHexUpload={() => setHexModalBoardId(boardOptionsBoard.id)}
          onDeleteBoard={() => {
            setProject((p) => {
              const remaining = p.boards.filter((b) => b.id !== boardOptionsBoard.id);
              return {
                ...p,
                boards: remaining,
                activeBoardId: remaining[0]?.id ?? '',
              };
            });
          }}
          onClose={() => setBoardOptionsId(null)}
        />
      )}

      {showPickerModal && (
        <ComponentPickerModal
          lang={uiLang}
          components={mergedComponents}
          onAddComponent={handleAddComponent}
          onAddBoard={handleAddBoard}
          onEditComponent={(def) =>
            setCompStudioModal({
              draft: def,
              isEditingBuiltin: COMPONENT_CATALOG.some((b) => b.kind === def.kind),
            })
          }
          onCreateNewComponent={() => setCompStudioModal({ draft: null, isEditingBuiltin: false })}
          onOpenDatasheet={(query, url) => setDatasheetModal({ query, url })}
          onClose={() => setShowPickerModal(false)}
        />
      )}

      {showLibraryModal && activeBoard && (
        <LibraryManagerModal
          board={activeBoard}
          lang={uiLang}
          onToggleLibrary={(bId, libName) => {
            setProject((p) => ({
              ...p,
              boards: p.boards.map((b) =>
                b.id === bId
                  ? {
                      ...b,
                      libraries: b.libraries.includes(libName)
                        ? b.libraries.filter((l) => l !== libName)
                        : [...b.libraries, libName],
                    }
                  : b
              ),
            }));
          }}
          onUploadCustomLibrary={(bId, libName, headerContent) => {
            setProject((p) => {
              const targetBoard = p.boards.find((b) => b.id === bId);
              if (!targetBoard) return p;
              const existingFiles = p.fileGroups[targetBoard.activeFileGroupId] ?? [];
              return {
                ...p,
                boards: p.boards.map((b) =>
                  b.id === bId && !b.libraries.includes(libName)
                    ? { ...b, libraries: [...b.libraries, libName] }
                    : b
                ),
                fileGroups: {
                  ...p.fileGroups,
                  [targetBoard.activeFileGroupId]: [
                    ...existingFiles,
                    { name: libName.endsWith('.h') ? libName : `${libName}.h`, content: headerContent },
                  ],
                },
              };
            });
          }}
          onClose={() => setShowLibraryModal(false)}
        />
      )}

      {showCustomChipModal && (
        <CustomChipModal
          onSaveCustomChip={handleSaveCustomComponent}
          onPlaceOnCanvas={handleAddComponent}
          lang={uiLang}
          onClose={() => setShowCustomChipModal(false)}
        />
      )}

      {showToolchain && <ToolchainModal lang={uiLang} onClose={() => setShowToolchain(false)} />}

      {openProjectTab && (
        <OpenProjectModal
          initialTab={openProjectTab}
          projectName={project.name}
          link={projectLink}
          getProjectJson={() => ({ ...project, customComponents })}
          onOpen={openProjectFromRaw}
          onLinkChange={setProjectLink}
          onToast={showToast}
          tt={tt}
          onClose={() => setOpenProjectTab(null)}
        />
      )}

      {showAiModal && (
        <AiAssistantModal
          project={project}
          customComponents={customComponents}
          telemetry={telemetry}
          aiPanel={aiPanel}
          lang={uiLang}
          onCreateAiPart={(draft) => setCompStudioModal({ draft, isEditingBuiltin: false })}
          onClose={() => setShowAiModal(false)}
        />
      )}

      {/* Only boards that exist go on the network: a board nothing defines was given a 192.168.4.x address here. */}
      {showIotModal && (
        <IotGatewayModal
          boards={project.boards.filter((b) => !getBoardDefinition(b.boardKind, customBoards, b.revision).unresolved)}
          protocolEvents={protocolEvents}
          lang={uiLang}
          onClose={() => setShowIotModal(false)}
        />
      )}

      {datasheetModal && (
        <DatasheetModal
          initialQuery={datasheetModal.query}
          initialUrl={datasheetModal.url}
          lang={uiLang}
          onClose={() => setDatasheetModal(null)}
          onCreateComponentFromDatasheet={(draft) => {
            setDatasheetModal(null);
            setCompStudioModal({ draft, isEditingBuiltin: false });
          }}
        />
      )}

      {compStudioModal && (
        <ComponentStudioModal
          initialDraft={compStudioModal.draft}
          isEditingBuiltin={compStudioModal.isEditingBuiltin}
          lang={uiLang}
          onSave={handleSaveCustomComponent}
          onResetBuiltin={(kind) => {
            setCustomComponents((prev) => prev.filter((c) => c.kind !== kind));
            showToast(tt('restoredDefaults'));
          }}
          onClose={() => setCompStudioModal(null)}
        />
      )}

      {hexModalBoardId && (
        <HexUploadModal
          board={project.boards.find((b) => b.id === hexModalBoardId) ?? activeBoard!}
          boardDef={getBoardDefinition(
            (project.boards.find((b) => b.id === hexModalBoardId) ?? activeBoard!).boardKind,
            customBoards,
            (project.boards.find((b) => b.id === hexModalBoardId) ?? activeBoard!).revision
          )}
          onFlashFirmware={handleFlashFirmware}
          lang={uiLang}
          onClose={() => setHexModalBoardId(null)}
        />
      )}

      {idfModalBoardId && projectLink?.type === 'repo' && (() => {
        const b = project.boards.find((x) => x.id === idfModalBoardId);
        if (!b) return null;
        return (
          <IdfBuildModal
            folder={projectLink.folder}
            lang={uiLang}
            boardDef={getBoardDefinition(b.boardKind, customBoards, b.revision)}
            onLoad={(info) => handleFlashFirmware(b.id, info)}
            onClose={() => setIdfModalBoardId(null)}
          />
        );
      })()}
      {arduinoModalBoardId && (() => {
        const b = project.boards.find((x) => x.id === arduinoModalBoardId);
        if (!b) return null;
        return (
          <ArduinoBuildModal
            boardDef={getBoardDefinition(b.boardKind, customBoards, b.revision)}
            lang={uiLang}
            onLoad={(info) => handleFlashFirmware(b.id, info)}
            onOpenToolchain={() => {
              setArduinoModalBoardId(null);
              setShowToolchain(true);
            }}
            onClose={() => setArduinoModalBoardId(null)}
          />
        );
      })()}
      {sdkModalBoardId && (
        <SdkConfigModal
          board={project.boards.find((b) => b.id === sdkModalBoardId) ?? activeBoard!}
          boardDef={getBoardDefinition(
            (project.boards.find((b) => b.id === sdkModalBoardId) ?? activeBoard!).boardKind,
            customBoards,
            (project.boards.find((b) => b.id === sdkModalBoardId) ?? activeBoard!).revision
          )}
          onSave={(bId, cfg: EspSdkConfig) => {
            setProject((p) => ({
              ...p,
              boards: p.boards.map((b) => (b.id === bId ? { ...b, sdkConfig: cfg } : b)),
            }));
            showToast(tt('sdkUpdated', cfg.cpuFreqMhz, cfg.flashSizeMb));
          }}
          onClose={() => setSdkModalBoardId(null)}
        />
      )}

      {showExtrasModal && (
        <ExtrasShowcaseModal
          onClose={() => setShowExtrasModal(false)}
          onTriggerFeature={(action) => {
            if (action === 'faults') setDockTab('faults');
            else if (action === 'logic') setDockTab('logic');
            else if (action === 'cpu') setDockTab('cpu');
            else if (action === 'datasheet')
              setDatasheetModal({ query: activeBoardDef?.shortName || 'ESP32-S3' });
            else if (action === 'component')
              setCompStudioModal({ draft: null, isEditingBuiltin: false });
            else if (action === 'hex' && activeBoard) setHexModalBoardId(activeBoard.id);
            else if (action === 'autowire') {
              if (selectedComp) handleSmartAutoWire(selectedComp.id);
              else if (project.components[0]) handleSmartAutoWire(project.components[0].id);
            } else if (action === 'genfirmware' && activeBoard) {
              const code = generateFirmwareForCircuit(
                project,
                activeBoard,
                customBoards,
                mergedComponents
              );
              setProject((p) => ({
                ...p,
                fileGroups: {
                  ...p.fileGroups,
                  [activeBoard.activeFileGroupId]: [
                    { name: activeFile?.name ?? 'main.c', content: code },
                  ],
                },
              }));
              showToast(tt('autoFwCircuit'));
            }
          }}
        />
      )}

      {!showTour && <OpenNotices notices={openNotices} lang={uiLang} onClose={() => setOpenNotices([])} />}

      {toast && (
        <div className="banner-toast">
          <CheckCircle2 size={15} color="#FF9852" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}

export default App;
