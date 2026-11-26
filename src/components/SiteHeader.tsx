import { BrandLogo } from './BrandLogo';
import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BookOpen,
  Code2,
  Cpu,
  FolderKanban,
  Globe,
  GraduationCap,
  Home,
  Image as ImageIcon,
  Info,
  Layers,
  Menu,
  Monitor,
  Moon,
  Newspaper,
  PlusCircle,
  Smartphone,
  Sparkles,
  Sun,
  Tablet,
  X,
} from 'lucide-react';
import type { DevicePreviewMode } from '../hooks/useViewport';

export type SiteRoute =
  | 'editor'
  | 'home'
  | 'analog'
  | 'examples'
  | 'simulators'
  | 'docs'
  | 'pricing'
  | 'classroom'
  | 'image-to-code'
  | 'projects'
  | 'blog'
  | 'about'
  | 'apps';

const INLINE_LINKS = 5; // the rest live under "All pages" so nothing is clipped off-screen

export type UiLang = 'EN' | 'AR' | 'ES' | 'FR' | 'DE';

interface Props {
  activeRoute: SiteRoute;
  theme: 'dark' | 'light';
  compact?: boolean;
  isMobile?: boolean;
  isTablet?: boolean;
  uiLang: UiLang;
  devicePreview: DevicePreviewMode;
  onChangeDevicePreview: (mode: DevicePreviewMode) => void;
  onChangeUiLang: (lang: UiLang) => void;
  /** Desktop app only: opens the GitHub and folders panel. Hidden when not given. */
  onOpenGitHub?: () => void;
  /** Opens the project folder tree. Hidden when not given. */
  onOpenFolder?: () => void;
  onOpenRadio?: () => void;
  onOpenNoise?: () => void;
  onNavigate: (route: SiteRoute) => void;
  onToggleTheme: () => void;
  onNewProject: () => void;
}

export const SiteHeader: React.FC<Props> = ({
  activeRoute,
  theme,
  compact = false,
  isMobile = false,
  isTablet = false,
  uiLang,
  devicePreview,
  onChangeDevicePreview,
  onChangeUiLang,
  onOpenGitHub,
  onOpenFolder,
  onOpenRadio,
  onOpenNoise,
  onNavigate,
  onToggleTheme,
  onNewProject,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);

  const links: Array<{ route: SiteRoute; label: string; icon: React.ReactNode }> = [
    { route: 'editor', label: 'Studio Editor', icon: <Code2 size={12} /> },
    { route: 'home', label: 'Home', icon: <Home size={12} /> },
    { route: 'analog', label: 'Pure Analog', icon: <Activity size={12} /> },
    { route: 'examples', label: 'Examples', icon: <Layers size={12} /> },
    { route: 'simulators', label: 'Simulators (54+)', icon: <Cpu size={12} /> },
    { route: 'docs', label: 'Docs', icon: <BookOpen size={12} /> },
    { route: 'pricing', label: 'Plans & Pro', icon: <Sparkles size={12} /> },
    { route: 'classroom', label: 'For Schools', icon: <GraduationCap size={12} /> },
    { route: 'image-to-code', label: 'Image-to-Code', icon: <ImageIcon size={12} /> },
    { route: 'projects', label: 'My Projects', icon: <FolderKanban size={12} /> },
    { route: 'apps', label: 'Apps & Offline', icon: <Smartphone size={12} /> },
    { route: 'blog', label: "What's New", icon: <Newspaper size={12} /> },
    { route: 'about', label: 'About', icon: <Info size={12} /> },
  ];

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  const handleNav = (r: SiteRoute) => {
    setDrawerOpen(false);
    onNavigate(r);
  };

  return (
    <>
      <header className={`site-header ${compact || isMobile ? 'site-header-compact' : ''}`}>
        <div className="site-header-inner site-header-fluid">
          <button
            className="site-brand-btn"
            onClick={() => handleNav('home')}
            title="Tarboush Circuit Studio — Home"
          >
            <BrandLogo variant="mark" size={compact || isMobile ? 24 : 30} />
            <span>{compact || isMobile ? 'Tarboush' : 'Tarboush Circuit Studio'}</span>
            {!isMobile && <span className="studio-brand-badge">PRO</span>}
          </button>

          {!isMobile && !isTablet && (
            <nav className="site-nav site-nav-scrollable" aria-label="Platform Pages">
              {links.slice(0, INLINE_LINKS).map((l) => (
                <button
                  key={l.route}
                  className={`site-nav-link ${activeRoute === l.route ? 'active' : ''}`}
                  onClick={() => handleNav(l.route)}
                >
                  {l.icon}
                  <span>{l.label}</span>
                </button>
              ))}
              <button className="site-nav-link" onClick={() => setDrawerOpen((o) => !o)} aria-expanded={drawerOpen}>
                <Menu size={12} />
                <span>All pages</span>
              </button>
            </nav>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0, marginLeft: isMobile ? 'auto' : 0 }}>
            {!isMobile && !isTablet && (
              <div
                style={{
                  display: 'inline-flex',
                  background: 'var(--bg-deep)',
                  border: '1px solid var(--border)',
                  borderRadius: 6,
                  padding: 2,
                  gap: 1,
                }}
                title="Switch Responsive Layout Mode (Auto / Mobile / Tablet / Desktop)"
              >
                <button
                  className={`btn btn-sm ${devicePreview === 'auto' ? 'btn-primary' : ''}`}
                  style={{ border: 'none', padding: '2px 5px', fontSize: 10 }}
                  onClick={() => onChangeDevicePreview('auto')}
                  title="Auto Responsive"
                >
                  Auto
                </button>
                <button
                  className={`btn btn-sm ${devicePreview === 'mobile' ? 'btn-primary' : ''}`}
                  style={{ border: 'none', padding: '2px 5px' }}
                  onClick={() => onChangeDevicePreview('mobile')}
                  title="Preview Mobile Screen"
                >
                  <Smartphone size={11} />
                </button>
                <button
                  className={`btn btn-sm ${devicePreview === 'tablet' ? 'btn-primary' : ''}`}
                  style={{ border: 'none', padding: '2px 5px' }}
                  onClick={() => onChangeDevicePreview('tablet')}
                  title="Preview Tablet Screen"
                >
                  <Tablet size={11} />
                </button>
                <button
                  className={`btn btn-sm ${devicePreview === 'desktop' ? 'btn-primary' : ''}`}
                  style={{ border: 'none', padding: '2px 5px' }}
                  onClick={() => onChangeDevicePreview('desktop')}
                  title="Desktop Widescreen"
                >
                  <Monitor size={11} />
                </button>
              </div>
            )}

            <button
              className="btn btn-sm btn-primary"
              onClick={onNewProject}
              title="Start New Board / Analog Project"
            >
              <PlusCircle size={12} /> {!isMobile && !isTablet && 'New Project'}
            </button>

            {onOpenFolder && !isMobile && (
              <button className="btn" onClick={onOpenFolder} title="Open a project folder and see its files">Folder</button>
            )}
            {onOpenRadio && !isMobile && (
              <button className="btn" onClick={onOpenRadio} title="See the simulated Wi-Fi and Bluetooth of your board">Wi-Fi / BLE</button>
            )}
            {onOpenGitHub && !isMobile && (
              <button className="btn" onClick={onOpenGitHub} title="Connect GitHub or open a folder">GitHub</button>
            )}

            {!isMobile && !isTablet && (
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }} title="Interface Language">
                <Globe size={12} color="#94a3b8" />
                <select
                  className="select"
                  style={{ padding: '3px 6px', fontSize: 11 }}
                  value={uiLang}
                  onChange={(e) => onChangeUiLang(e.target.value as UiLang)}
                >
                  <option value="EN">EN</option>
                  <option value="AR">AR</option>
                  <option value="ES">ES</option>
                  <option value="FR">FR</option>
                  <option value="DE">DE</option>
                </select>
              </label>
            )}

            <button className="btn btn-sm" onClick={onToggleTheme} title="Toggle Dark / Light Theme">
              {theme === 'dark' ? <Sun size={13} /> : <Moon size={13} />}
            </button>

            {activeRoute !== 'editor' && (
              <button className="btn btn-sm btn-success" onClick={() => handleNav('editor')}>
                Editor <ArrowRight size={12} />
              </button>
            )}

            {(isMobile || isTablet) && (
              <button
                className="btn btn-sm"
                onClick={() => setDrawerOpen((o) => !o)}
                aria-label="Open Navigation Menu"
              >
                {drawerOpen ? <X size={15} /> : <Menu size={15} />}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile / Tablet Pages Drawer */}
      {drawerOpen && (
        <div className="mobile-drawer">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <b>All Pages & Studio Views</b>
            <button className="btn btn-sm" onClick={() => setDrawerOpen(false)}>
              <X size={14} /> Close
            </button>
          </div>

          <div className="mobile-nav-grid">
            {links.map((l) => (
              <button
                key={l.route}
                className={`btn btn-wrap ${activeRoute === l.route ? 'btn-primary' : ''}`}
                style={{ justifyContent: 'flex-start', padding: '10px 12px', fontSize: 12.5 }}
                onClick={() => handleNav(l.route)}
              >
                {l.icon}
                <span>{l.label}</span>
              </button>
            ))}
          </div>

          {onOpenRadio && (
            <button className="btn btn-sm" data-testid="drawer-radio" style={{ justifyContent: 'flex-start' }} onClick={() => { setDrawerOpen(false); onOpenRadio(); }}>
              Wi-Fi / BLE (simulated)
            </button>
          )}
          {onOpenNoise && (
            <button className="btn btn-sm" data-testid="drawer-noise" style={{ justifyContent: 'flex-start' }} onClick={() => { setDrawerOpen(false); onOpenNoise(); }}>
              Realistic noise
            </button>
          )}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', borderTop: '1px solid var(--border)', paddingTop: 10 }}>
            <button className={`btn btn-sm ${devicePreview === 'auto' ? 'btn-primary' : ''}`} onClick={() => onChangeDevicePreview('auto')}>
              Auto Layout
            </button>
            <button className={`btn btn-sm ${devicePreview === 'mobile' ? 'btn-primary' : ''}`} onClick={() => onChangeDevicePreview('mobile')}>
              Mobile View
            </button>
            <button className={`btn btn-sm ${devicePreview === 'tablet' ? 'btn-primary' : ''}`} onClick={() => onChangeDevicePreview('tablet')}>
              Tablet View
            </button>
            <button className={`btn btn-sm ${devicePreview === 'desktop' ? 'btn-primary' : ''}`} onClick={() => onChangeDevicePreview('desktop')}>
              Desktop View
            </button>
            <select
              className="select"
              value={uiLang}
              onChange={(e) => onChangeUiLang(e.target.value as UiLang)}
            >
              <option value="EN">EN</option>
              <option value="AR">AR</option>
              <option value="ES">ES</option>
              <option value="FR">FR</option>
              <option value="DE">DE</option>
            </select>
          </div>
        </div>
      )}
    </>
  );
};
