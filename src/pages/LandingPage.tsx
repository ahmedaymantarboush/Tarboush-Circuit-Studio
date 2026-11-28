import { BrandLogo } from '../components/BrandLogo';
import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Cpu,
  FolderOpen,
  Globe,
  GraduationCap,
  Layers,
  Play,
  Sliders,
  Sparkles,
  Upload,
  Wifi,
  Wrench,
  Zap,
} from 'lucide-react';
import type { BoardDefinition } from '../types/circuit';
import { MCU_CATALOG, isEspBoard } from '../catalog/mcuCatalog';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { DEMO_PROJECTS } from '../services/demoProjects';
import type { SiteRoute } from '../components/SiteHeader';

interface Props {
  onNavigate: (route: SiteRoute) => void;
  onLaunchBoard: (board: BoardDefinition) => void;
  onOpenUserProject: () => void;
  onOpenExample: (exampleId: string) => void;
}

export const LandingPage: React.FC<Props> = ({
  onNavigate,
  onLaunchBoard,
  onOpenUserProject,
  onOpenExample,
}) => {
  const [featureTab, setFeatureTab] = useState(0);
  const [boardFilter, setBoardFilter] = useState<'ALL' | 'ESP' | 'AVR' | 'ARM' | 'PARTNER'>('ALL');
  const [heroLedOn, setHeroLedOn] = useState(true);

  useEffect(() => {
    const id = setInterval(() => setHeroLedOn((v) => !v), 700);
    return () => clearInterval(id);
  }, []);

  const featureTabs = [
    {
      title: 'ESP-IDF, Arduino C++, STM32 HAL & Python',
      headline: 'Write real firmware across every microcontroller family',
      desc: 'Switch seamlessly between native ESP-IDF FreeRTOS on every ESP chip, Arduino C++, STM32Cube HAL, bare-metal AVR registers, and MicroPython inside a syntax-highlighted multi-file IDE.',
      bullets: [
        'All 17+ ESP32 / S2 / S3 / C3 / C6 / H2 / P4 / ESP8266 / M5Stack boards support ESP-IDF natively',
        'Interactive sdkconfig GUI for CPU MHz, Flash size, FreeRTOS tick rate & PSRAM',
        'Multi-board heterogeneous simulation with cross-UART serial & I2C sharing',
      ],
    },
    {
      title: 'AVR & RP2040 Machine-Code Execution',
      headline: 'Flash compiled .HEX, .UF2, .BIN & .ELF binaries directly',
      desc: 'Drag and drop compiled Intel HEX, RP2040 UF2, ELF32, or raw ESP-IDF binaries straight onto any MCU on the canvas, inspect memory hex dumps, and trace live decoded instructions.',
      bullets: [
        'AVR8 machine-code execution (ATmega328P tested; Mega2560 and ATtiny85 experimental) powered by avr8js',
        'RP2040 ARM Cortex-M0+ machine-code execution via rp2040js. STM32 and ESP32 binaries use an experimental subset runner (most instructions and peripherals are not implemented)',
        'Built-in verified sample .HEX binaries + live PC, SP & register debugger',
      ],
    },
    {
      title: 'SPICE-Style Analog Solver & Fault Guard',
      headline: 'A behavioural nodal-analysis solver for teaching circuits',
      desc: 'Every wire is an electrical circuit node. Potentiometers, RC PWM filters, op-amps, diodes, BJTs, MOSFETs, and LEDs get approximate node voltages and currents from a simplified behavioural model (not full SPICE; BJTs, op-amps and the 555 are simplified).',
      bullets: [
        'Live 4-channel Oscilloscope, Serial Plotter & 8-channel Logic/Bus Analyzer',
        'Instant Smoke-Test Guard catches short circuits, LED burnout & 5V-to-3.3V logic issues',
        'Dedicated boardless Pure Analog SPICE Lab for NE555, LM358, and power circuits',
      ],
    },
    {
      title: 'Component Studio & Internet Datasheets',
      headline: 'Add new parts, edit existing ones, and fetch live datasheets',
      desc: 'Design custom components or modify any built-in part visually with zero coding, search live Internet Archive & manufacturer PDF datasheets, or write custom C/JSON IC chips.',
      bullets: [
        '140+ built-in parts across 11 categories including PN532 NFC, SSD1306, ILI9341 & BME280',
        'Live Internet Datasheet Browser with 1-click "Import as Studio Component"',
        'Custom Chip Builder supporting .chip.json manifests and Boolean/C logic models',
      ],
    },
    {
      title: 'AI Pro Agent, Tutor & Wi-Fi MQTT Gateway',
      headline: 'Full Pro cloud capabilities unlocked right in your browser',
      desc: 'Generate complete wired circuits from natural language, get step-by-step electrical tutoring over your design, connect simulated ESP32 boards to an interactive MQTT broker, and export CAD files.',
      bullets: [
        'AI Agent builds wired circuits + firmware; Tutor checks wiring and explains every pin',
        'Virtual Wi-Fi Access Points & interactive MQTT publish/subscribe console',
        'Pro Exports: BOM (.csv), Schematic (.png / .svg), SPICE (.cir), KiCad (.net) & .tcs',
      ],
    },
  ];

  const showcasedBoards = MCU_CATALOG.filter((b) => {
    if (boardFilter === 'ESP') return isEspBoard(b);
    if (boardFilter === 'AVR') return b.family === 'avr8';
    if (boardFilter === 'ARM') return b.family === 'arm-cortex-m';
    if (boardFilter === 'PARTNER') {
      return (
        b.family === 'arm-cortex-a' ||
        b.kind.includes('m5stack') ||
        b.kind.includes('xiao') ||
        b.kind.includes('badger') ||
        b.kind.includes('unihiker')
      );
    }
    return true;
  }).slice(0, 18);

  return (
    <div className="site-scroll-page">
      {/* HERO SECTION */}
      <section className="hero-section">
        <div className="site-container hero-grid">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <BrandLogo variant="horizontal" size={60} />
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <span className="chip">{MCU_CATALOG.length} MCUs & Bare Chips</span>
              <span className="chip chip-green">{COMPONENT_CATALOG.length}+ Hardware Parts</span>
              <span className="chip chip-amber">ESP-IDF on Every ESP</span>
              <span className="chip chip-purple">All Pro Features Unlocked</span>
            </div>

            <h1 className="hero-title">
              AVR, ARM, ESP32 & SPICE Analog.{' '}
              <span className="hero-accent">Simulated Live in Your Browser.</span>
            </h1>

            <p className="hero-sub">
              Design multi-board embedded circuits, run native ESP-IDF, Arduino C++, STM32 HAL,
              MicroPython, or raw <span className="mono">.HEX</span> binaries, fetch live datasheets
              from the internet, and create or customize any electronic component effortlessly — all
              inside <b>Tarboush Circuit Studio</b>.
            </p>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              <button className="btn btn-primary hero-cta" onClick={() => onNavigate('editor')}>
                <Play size={16} /> Launch Studio Editor
              </button>
              <button className="btn hero-cta" onClick={onOpenUserProject}>
                <FolderOpen size={16} /> Open My ESP32-S3 Project
              </button>
              <button className="btn hero-cta" onClick={() => onNavigate('examples')}>
                <Layers size={16} /> Explore {DEMO_PROJECTS.length} Examples
              </button>
              <button className="btn hero-cta" onClick={() => onNavigate('analog')}>
                <Activity size={16} /> Pure Analog SPICE Lab
              </button>
            </div>
          </div>

          {/* Interactive Live Hero Hardware Card */}
          <div className="hero-preview-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Cpu size={16} color="#FF9852" />
                <b style={{ fontSize: 13 }}>Live Workspace Preview · built-in sample</b>
              </div>
              <span className="chip chip-green">ESP-IDF Running</span>
            </div>

            <div
              className="resp-hero-circuit"
              style={{
                background: 'var(--code-bg)',
                border: '1px solid var(--border)',
                borderRadius: 10,
                padding: 16,
              }}
            >
              <div
                style={{
                  background: 'var(--code-bg-alt)',
                  border: '2px solid #f59e0b',
                  borderRadius: 9,
                  padding: 12,
                  textAlign: 'center',
                }}
              >
                <div style={{ fontWeight: 700, fontSize: 13 }}>ESP32-S3-DevKitC</div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>Dual LX7 @ 240MHz</div>
                <div style={{ marginTop: 8, display: 'flex', justifyContent: 'center', gap: 6 }}>
                  <span className="chip chip-amber">ESP-IDF</span>
                  <span className="chip">GPIO2: {heroLedOn ? '3.30V' : '0.00V'}</span>
                </div>
              </div>

              <svg width="68" height="40">
                <line x1="0" y1="20" x2="68" y2="20" stroke={heroLedOn ? '#22c55e' : '#334155'} strokeWidth="3" />
                <rect x="18" y="13" width="32" height="14" rx="4" fill="#d6b37c" stroke="#78350f" />
                <text x="34" y="38" fill="#94a3b8" fontSize="11" textAnchor="middle">220Ω</text>
              </svg>

              <div
                style={{
                  background: 'var(--code-bg-alt)',
                  border: '1px solid var(--border)',
                  borderRadius: 9,
                  padding: 12,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <div
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: '50%',
                    background: heroLedOn ? '#22c55e' : '#1e293b',
                    boxShadow: heroLedOn ? '0 0 18px 5px rgba(34,197,94,0.6)' : 'none',
                    border: '2px solid #22c55e',
                    transition: 'all 0.2s',
                  }}
                />
                <div className="mono" style={{ fontSize: 11, color: heroLedOn ? 'var(--syn-ok)' : 'var(--text-faint)' }}>
                  {heroLedOn ? 'If = 5.11 mA (LIT)' : 'If = 0.00 mA (OFF)'}
                </div>
              </div>
            </div>

            <pre
              className="mono"
              style={{
                margin: '12px 0 0',
                padding: 10,
                background: 'var(--code-bg)',
                border: '1px solid var(--border)',
                borderRadius: 8,
                fontSize: 11,
                color: '#93c5fd',
              }}
            >
              {`I (0) cpu_start: Pro cpu up @ 240 MHz (8MB Flash)\n` +
                `I (12) cpu_start: Calling app_main()\n` +
                `GPIO_NUM_2 -> ${heroLedOn ? 'HIGH (1)' : 'LOW (0)'} | Adafruit PN532 Ready`}
            </pre>
          </div>
        </div>
      </section>

      {/* ARCHITECTURE MARQUEE STRIP */}
      <section className="site-band-alt">
        <div className="site-container" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <span style={{ fontWeight: 700, fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-muted)' }}>
            Supported Hardware & Silicon Ecosystems
          </span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            {['Microchip AVR8', 'Espressif ESP-IDF', 'STM32 Cortex-M', 'Raspberry Pi RP2040/5', 'M5Stack Kits', 'Seeed XIAO', 'Pimoroni Badger', 'DFRobot UNIHIKER', 'NXP PN532 NFC'].map(
              (item) => (
                <span key={item} className="ecosystem-pill">{item}</span>
              )
            )}
          </div>
        </div>
      </section>

      {/* INTERACTIVE 5-TAB PLATFORM SHOWCASE */}
      <section className="site-section">
        <div className="site-container">
          <div className="section-head">
            <span className="chip">REAL SILICON · SOLVED PHYSICS · ONE STUDIO</span>
            <h2>Everything from bare DIP microcontrollers to multi-board IoT systems</h2>
          </div>

          <div className="resp-sidebar-layout" style={{ marginTop: 22 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {featureTabs.map((t, idx) => (
                <button
                  key={t.title}
                  onClick={() => setFeatureTab(idx)}
                  className={`feature-tab-btn ${featureTab === idx ? 'active' : ''}`}
                >
                  <div style={{ fontWeight: 700, fontSize: 13 }}>{t.title}</div>
                </button>
              ))}
            </div>

            <div className="feature-tab-panel">
              <h3 style={{ margin: '0 0 10px', fontSize: 20 }}>{featureTabs[featureTab].headline}</h3>
              <p style={{ margin: '0 0 16px', color: 'var(--text-muted)', lineHeight: 1.6, fontSize: 14 }}>
                {featureTabs[featureTab].desc}
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {featureTabs[featureTab].bullets.map((b) => (
                  <div key={b} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13.5 }}>
                    <CheckCircle2 size={16} color="#22c55e" />
                    <span>{b}</span>
                  </div>
                ))}
              </div>
              <div style={{ marginTop: 20, display: 'flex', gap: 10 }}>
                <button className="btn btn-primary" onClick={() => onNavigate('editor')}>
                  Try in Studio Editor <ArrowRight size={14} />
                </button>
                <button className="btn" onClick={() => onNavigate('docs')}>
                  Read Reference & Fetch Datasheets
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* INTERACTIVE 54-BOARD LAUNCHER */}
      <section className="site-section site-band-alt">
        <div className="site-container">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 }}>
            <div>
              <span className="chip chip-amber">EVERY ARCHITECTURE · ONE TOOL</span>
              <h2 style={{ margin: '8px 0 4px' }}>Pick any board and boot directly into the simulator</h2>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {(['ALL', 'ESP', 'AVR', 'ARM', 'PARTNER'] as const).map((f) => (
                <button
                  key={f}
                  className={`btn btn-sm ${boardFilter === f ? 'btn-primary' : ''}`}
                  onClick={() => setBoardFilter(f)}
                >
                  {f === 'ALL' ? `All (${MCU_CATALOG.length})` : f === 'ESP' ? 'ESP (ESP-IDF)' : f}
                </button>
              ))}
              <button className="btn btn-sm" onClick={() => onNavigate('simulators')}>
                Full Board Matrix →
              </button>
            </div>
          </div>

          <div className="cards-grid-3" style={{ marginTop: 18 }}>
            {showcasedBoards.map((b) => (
              <div key={b.kind} className="showcase-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 14 }}>{b.name}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 3 }}>
                      {b.cpu} · {b.clockMhz} MHz · {b.operatingVoltage}V
                    </div>
                  </div>
                  <span
                    style={{
                      width: 12,
                      height: 12,
                      borderRadius: '50%',
                      background: b.accentColor,
                      marginTop: 4,
                    }}
                  />
                </div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 10 }}>
                  {b.supportedLanguages.map((l) => (
                    <span key={l} className={`chip ${l === 'espidf' ? 'chip-amber' : ''}`}>
                      {l.toUpperCase()}
                    </span>
                  ))}
                </div>
                <div style={{ marginTop: 12, display: 'flex', gap: 8 }}>
                  <button className="btn btn-sm btn-primary" onClick={() => onLaunchBoard(b)}>
                    Simulate Board →
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ALL PRO CAPABILITIES UNLOCKED */}
      <section className="site-section">
        <div className="site-container">
          <div className="section-head">
            <span className="chip chip-purple">ALL PRO CAPABILITIES INCLUDED</span>
            <h2>Built-in professional workflow with zero paywalls</h2>
          </div>

          <div className="cards-grid-3" style={{ marginTop: 18 }}>
            {[
              { icon: <Sparkles size={18} color="#fbbf24" />, title: 'AI Agent, Tutor & Part Creator', text: 'Describe circuits to auto-build wiring + firmware, get live guided explanations, or synthesize new parts.' },
              { icon: <Upload size={18} color="#c084fc" />, title: 'Direct .HEX / .UF2 / .ELF Upload', text: 'Flash machine-code binaries straight onto AVR8, RP2040, STM32 & ESP32 CPUs with disassembly view.' },
              { icon: <Globe size={18} color="#FF9852" />, title: 'Internet Datasheet Browser', text: 'Query live online technical manuals & specs for any IC and auto-import new parts in 1 click.' },
              { icon: <Wrench size={18} color="#4ade80" />, title: 'Easy Component & Custom Chip Studio', text: 'Create new parts or edit any existing component pins, package style, and simulation model visually.' },
              { icon: <Wifi size={18} color="#FF9852" />, title: 'Virtual Wi-Fi & MQTT IoT Gateway', text: 'Simulate custom SSIDs, local board IPs, and real-time MQTT publish/subscribe telemetry streams.' },
              { icon: <Zap size={18} color="#f59e0b" />, title: 'Smart Auto-Wire & Pro Exports', text: 'Auto-wire I2C/SPI/UART/GPIO pins in 1 click and export BOM CSV, PNG, SVG, SPICE & KiCad netlists.' },
            ].map((item) => (
              <div key={item.title} className="showcase-card">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 14 }}>
                  {item.icon}
                  <span>{item.title}</span>
                </div>
                <p style={{ margin: '8px 0 0', fontSize: 12.5, color: 'var(--text-muted)', lineHeight: 1.5 }}>
                  {item.text}
                </p>
              </div>
            ))}
          </div>

          {/* Education & Workspace Quick Launch Banner */}
          <div className="cta-banner" style={{ marginTop: 26 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <GraduationCap size={32} color="#FF9852" />
              <div>
                <div style={{ fontWeight: 800, fontSize: 16 }}>
                  Ready for Labs, Prototyping & Your Saved Projects
                </div>
                <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 2 }}>
                  Open your ESP32-S3 project directly, browse {DEMO_PROJECTS.length} curated examples, or convert OLED bitmaps to C arrays.
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn btn-success" onClick={onOpenUserProject}>
                <FolderOpen size={14} /> Open the built-in sample
              </button>
              <button className="btn btn-primary" onClick={() => onOpenExample('esp32-weather-station')}>
                <Sliders size={14} /> Open Weather Station Demo
              </button>
              <button className="btn" onClick={() => onNavigate('image-to-code')}>
                <BookOpen size={14} /> OLED Image-to-Code
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* BRANDED FOOTER */}
      <footer className="site-footer">
        <div className="site-container" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
            <BrandLogo variant="mark" size={26} />
            <span>Tarboush Circuit Studio</span>
          </div>
          <div style={{ display: 'flex', gap: 12, fontSize: 12.5, flexWrap: 'wrap' }}>
            <button className="link-plain" onClick={() => onNavigate('editor')}>Editor</button>
            <button className="link-plain" onClick={() => onNavigate('examples')}>Examples</button>
            <button className="link-plain" onClick={() => onNavigate('simulators')}>Board Simulators</button>
            <button className="link-plain" onClick={() => onNavigate('analog')}>Pure Analog</button>
            <button className="link-plain" onClick={() => onNavigate('pricing')}>Plans & Pro</button>
            <button className="link-plain" onClick={() => onNavigate('classroom')}>For Schools</button>
            <button className="link-plain" onClick={() => onNavigate('image-to-code')}>Image-to-Code</button>
            <button className="link-plain" onClick={() => onNavigate('projects')}>My Projects</button>
            <button className="link-plain" onClick={() => onNavigate('apps')}>Apps & Offline</button>
            <button className="link-plain" onClick={() => onNavigate('blog')}>What's New</button>
            <button className="link-plain" onClick={() => onNavigate('docs')}>Docs</button>
            <button className="link-plain" onClick={() => onNavigate('about')}>About</button>
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            Crafted by Ahmed Tarboush · Browser-Native AVR / ARM / ESP-IDF & SPICE Simulator
          </div>
        </div>
      </footer>
    </div>
  );
};
