import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Download,
  FileCode2,
  Globe,
  Laptop,
  Monitor,
  ShieldCheck,
  Smartphone,
  Tablet,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { DevicePreviewMode } from '../hooks/useViewport';
import type { SiteRoute } from '../components/SiteHeader';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';

interface Props {
  devicePreview: DevicePreviewMode;
  onChangeDevicePreview: (mode: DevicePreviewMode) => void;
  onNavigate: (route: SiteRoute) => void;
}

export const AppsDownloadPage: React.FC<Props> = ({
  devicePreview,
  onChangeDevicePreview,
  onNavigate,
}) => {
  const [installReady, setInstallReady] = useState(
    () => typeof window !== 'undefined' && Boolean((window as any).__tarboushDeferredPrompt)
  );
  const [installDone, setInstallDone] = useState(false);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onReady = () => setInstallReady(true);
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('tarboush-pwa-ready', onReady);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('tarboush-pwa-ready', onReady);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const handlePwaInstall = async () => {
    const promptEvt = (window as any).__tarboushDeferredPrompt;
    if (!promptEvt) return;
    promptEvt.prompt();
    try {
      const choice = await promptEvt.userChoice;
      if (choice?.outcome === 'accepted') setInstallDone(true);
    } catch {
      // ignore
    }
    (window as any).__tarboushDeferredPrompt = null;
    setInstallReady(false);
  };

  return (
    <div className="site-scroll-page">
      <div className="site-container" style={{ padding: '28px 18px 64px' }}>
        {/* Header & Offline Self-Contained Verification Banner */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <span className="chip chip-green">SELF-CONTAINED · MOBILE · DESKTOP · WEB</span>
            <h1 style={{ margin: '8px 0 4px', fontSize: 28 }}>
              Tarboush Circuit Studio Apps & Offline Bundles
            </h1>
            <p style={{ margin: 0, color: 'var(--text-muted)' }}>
              100% of dependencies, silicon emulators (`avr8js`, `rp2040js`), a source-level ESP-IDF/Arduino interpreter, the analog solver, and datasheets are bundled right inside the application.
            </p>
          </div>

          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span className={`chip ${isOnline ? 'chip-green' : 'chip-amber'}`}>
              {isOnline ? <Wifi size={12} /> : <WifiOff size={12} />}
              {isOnline ? 'Online (Offline Ready)' : 'Offline Mode Active'}
            </span>
            <button className="btn btn-primary" onClick={() => onNavigate('editor')}>
              Open Studio Editor
            </button>
          </div>
        </div>

        {/* Interactive Responsive Layout Preview Bar */}
        <div className="showcase-card" style={{ marginTop: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: 14 }}>
                Responsive Screen Layout Switcher (Phone, Tablet & Desktop)
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                Test or lock how the Studio Editor adapts across smartphone screens, tablets, and widescreen desktops.
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                className={`btn btn-sm ${devicePreview === 'auto' ? 'btn-primary' : ''}`}
                onClick={() => onChangeDevicePreview('auto')}
              >
                <Globe size={12} /> Auto (Responsive)
              </button>
              <button
                className={`btn btn-sm ${devicePreview === 'mobile' ? 'btn-primary' : ''}`}
                onClick={() => onChangeDevicePreview('mobile')}
              >
                <Smartphone size={12} /> Mobile (390px)
              </button>
              <button
                className={`btn btn-sm ${devicePreview === 'tablet' ? 'btn-primary' : ''}`}
                onClick={() => onChangeDevicePreview('tablet')}
              >
                <Tablet size={12} /> Tablet (840px)
              </button>
              <button
                className={`btn btn-sm ${devicePreview === 'desktop' ? 'btn-primary' : ''}`}
                onClick={() => onChangeDevicePreview('desktop')}
              >
                <Monitor size={12} /> Desktop
              </button>
            </div>
          </div>
        </div>

        {/* 3 Target Platform Cards: Mobile + Desktop + Portable Standalone */}
        <div className="cards-grid-3" style={{ marginTop: 18 }}>
          {/* 1. MOBILE APP (iOS / ANDROID PWA + CAPACITOR) */}
          <div className="showcase-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 12 }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 15 }}>
                  <Smartphone size={18} color="#FF9852" />
                  <span>Mobile App (iOS & Android)</span>
                </div>
                <span className="chip">PWA + Capacitor</span>
              </div>
              <p style={{ fontSize: 12.5, color: 'var(--text-muted)', lineHeight: 1.55, marginTop: 8 }}>
                Install directly onto iPhone, iPad, or Android with offline Service Worker caching, touch pinch-to-zoom circuit editing, and a 5-tab mobile bottom dock.
              </p>
              <ul style={{ fontSize: 12, color: 'var(--text-main)', paddingLeft: 18, lineHeight: 1.65 }}>
                <li><b>iPhone / iPad Safari:</b> Tap Share → Add to Home Screen</li>
                <li><b>Android Chrome:</b> Tap Install App below or Browser Menu → Install</li>
                <li><b>Native Store Wrapper:</b> Capacitor Android & iOS project in <span className="mono">mobile/</span></li>
              </ul>
            </div>
            <div>
              {installReady ? (
                <button className="btn btn-primary" style={{ width: '100%', justifyContent: 'center' }} onClick={handlePwaInstall}>
                  <Download size={14} /> Install Mobile / PWA App Now
                </button>
              ) : (
                <div className="chip chip-green" style={{ width: '100%', justifyContent: 'center', padding: '7px 10px' }}>
                  <CheckCircle2 size={13} />
                  {installDone ? 'App Installed!' : 'PWA Offline Worker Active — Install via Browser Menu'}
                </div>
              )}
            </div>
          </div>

          {/* 2. DESKTOP APPLICATION (macOS .app + Electron Win/Mac/Linux) */}
          <div className="showcase-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 12 }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 15 }}>
                  <Laptop size={18} color="#4ade80" />
                  <span>Desktop Application</span>
                </div>
                <span className="chip chip-green">macOS · Win · Linux</span>
              </div>
              <p style={{ fontSize: 12.5, color: 'var(--text-muted)', lineHeight: 1.55, marginTop: 8 }}>
                Native macOS desktop <span className="mono">.app</span> bundle (embedded offline HTML inside WKWebView) plus cross-platform Electron wrapper for Windows, macOS, and Linux.
              </p>
              <ul style={{ fontSize: 12, color: 'var(--text-main)', paddingLeft: 18, lineHeight: 1.65 }}>
                <li><b>macOS Native App:</b> Unzip and double-click <span className="mono">Tarboush Circuit Studio.app</span></li>
                <li><b>Windows / Linux / Mac Electron:</b> Configured inside <span className="mono">desktop/</span></li>
                <li>Runs completely offline without Node.js or internet access</li>
              </ul>
            </div>
            <a
              className="btn btn-success"
              style={{ width: '100%', justifyContent: 'center', textDecoration: 'none' }}
              href="./downloads/TarboushCircuitStudio-macOS-App.zip"
              download="TarboushCircuitStudio-macOS-App.zip"
            >
              <Download size={14} /> Download macOS Desktop App (.ZIP)
            </a>
          </div>

          {/* 3. SINGLE-FILE PORTABLE OFFLINE WEB/DESKTOP HTML */}
          <div className="showcase-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 12 }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 15 }}>
                  <FileCode2 size={18} color="#c084fc" />
                  <span>Single-File Offline App</span>
                </div>
                <span className="chip chip-purple">Zero Dependencies</span>
              </div>
              <p style={{ fontSize: 12.5, color: 'var(--text-muted)', lineHeight: 1.55, marginTop: 8 }}>
                All React UI, TypeScript modules, CSS styles, CPU emulators, 54+ MCUs, and 140+ hardware parts packed inside one single portable HTML file.
              </p>
              <ul style={{ fontSize: 12, color: 'var(--text-main)', paddingLeft: 18, lineHeight: 1.65 }}>
                <li>Double-click to open in any browser on Windows, Mac, Linux, or mobile</li>
                <li>Works over USB drives, classroom servers, or local <span className="mono">file://</span></li>
                <li>Includes embedded workspace projects & offline datasheets</li>
              </ul>
            </div>
            <a
              className="btn btn-primary"
              style={{ width: '100%', justifyContent: 'center', textDecoration: 'none' }}
              href="./TarboushCircuitStudio-Standalone.html"
              download="TarboushCircuitStudio-Standalone.html"
            >
              <Download size={14} /> Download Standalone Offline App (.HTML)
            </a>
          </div>
        </div>

        {/* Bundled Self-Contained Dependencies Inventory */}
        <div className="showcase-card" style={{ marginTop: 22 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 15, marginBottom: 12 }}>
            <ShieldCheck size={17} color="#4ade80" />
            <span>Bundled Runtime Dependencies Verification (Zero External CDNs)</span>
          </div>
          <div className="resp-grid-3">
            {[
              { name: 'AVR8 CPU Core (`avr8js`)', desc: 'Bundled locally for ATmega328P .HEX simulation (tested). Mega2560 and ATtiny are experimental and untested.' },
              { name: 'RP2040 Cortex-M0+ (`rp2040js`)', desc: 'Bundled locally for Raspberry Pi Pico UF2/ELF & PIO simulation' },
              { name: 'ESP-IDF & STM32 HAL Engines', desc: 'Source-level interpreters for app_main, HAL C and MicroPython sketches (behavioural, not compiled firmware)' },
              { name: `MCU & Board Catalog (${MCU_CATALOG.length})`, desc: 'Offline pinouts, clock rates, strapping notes & sdkconfig presets' },
              { name: `Component Library (${COMPONENT_CATALOG.length}+)`, desc: 'Passives, sensors, OLEDs, LCDs, PN532 NFC, servos & custom chips' },
              { name: 'MNA SPICE + Offline Datasheets', desc: 'Nodal electrical physics + 25+ bundled IC/sensor datasheets offline' },
            ].map((dep) => (
              <div
                key={dep.name}
                style={{
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                  padding: 10,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 12.5 }}>
                  <Cpu size={13} color="#FF9852" />
                  <span>{dep.name}</span>
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 4 }}>{dep.desc}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
