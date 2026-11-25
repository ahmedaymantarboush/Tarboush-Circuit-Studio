import React, { useState } from 'react';
import { ArrowRight, Newspaper } from 'lucide-react';
import type { SiteRoute } from '../components/SiteHeader';

interface Props {
  onNavigate: (route: SiteRoute) => void;
  onOpenExample: (exampleId: string) => void;
}

export const BlogPage: React.FC<Props> = ({ onNavigate, onOpenExample }) => {
  const posts = [
    {
      date: 'Release 3.2',
      tag: 'ESP-IDF Engine',
      title: 'Native ESP-IDF FreeRTOS Across All 17 Espressif Chips',
      summary: 'Run app_main(), xTaskCreate(), vTaskDelay(), LEDC PWM, ADC, and interactive sdkconfig on every ESP32, S2, S3, C3, C6, H2, P4, M5Stack, XIAO, and ESP8266 target.',
      exampleId: 'esp32-s3-espidf-pro',
    },
    {
      date: 'Release 3.1',
      tag: 'Binary Execution',
      title: 'Direct .HEX, .UF2, .BIN & .ELF Machine-Code Drag-and-Drop',
      summary: 'Drop Intel HEX onto Arduino Uno/Nano/Mega for real avr8js CPU emulation, or flash Raspberry Pi Pico UF2/ELF files onto rp2040js.',
      exampleId: 'uno-hex-blink',
    },
    {
      date: 'Release 3.0',
      tag: 'SPICE Solver',
      title: 'Modified Nodal Analysis Co-Simulation & Smoke-Test Fault Guard',
      summary: 'Every wire is solved electrically with simplified diode/LED models, RC memory, real-time current flow, and automatic short-circuit warnings.',
      exampleId: 'analog-ne555-oscillator',
    },
    {
      date: 'Release 2.9',
      tag: 'Datasheets & Studio',
      title: 'Live Internet Datasheet Search & 1-Click Component Creator',
      summary: 'Pull live technical manuals from Internet Archive & Wikipedia APIs, edit any built-in component’s pins visually, or build custom ICs.',
      exampleId: 'multi-board-uart-bridge',
    },
  ];

  const [expanded, setExpanded] = useState<string | null>(posts[0].title);

  return (
    <div className="site-scroll-page">
      <div className="site-container" style={{ padding: '30px 20px 60px' }}>
        <span className="chip">CHANGELOG & ENGINEERING NOTES</span>
        <h1 style={{ margin: '8px 0 4px', fontSize: 28 }}>What’s New in Tarboush Circuit Studio</h1>
        <p style={{ margin: '0 0 22px', color: 'var(--text-muted)' }}>
          Release highlights covering silicon emulators, ESP-IDF support, SPICE co-simulation, and Pro workflow tools.
        </p>

        <div className="cards-grid-2">
          {posts.map((p) => (
            <div key={p.title} className="showcase-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="chip chip-amber">{p.tag}</span>
                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{p.date}</span>
              </div>
              <h3 style={{ margin: '10px 0 6px', fontSize: 16, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Newspaper size={15} color="#FF9852" /> {p.title}
              </h3>
              <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.55 }}>{p.summary}</p>

              {expanded === p.title && (
                <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--border)', fontSize: 12, color: 'var(--text-main)' }}>
                  Available now across all workspaces in Tarboush Circuit Studio. Click below to load the companion circuit directly inside the live simulator.
                </div>
              )}

              <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                <button className="btn btn-sm" onClick={() => setExpanded(expanded === p.title ? null : p.title)}>
                  {expanded === p.title ? 'Show Less' : 'Read Notes'}
                </button>
                <button className="btn btn-sm btn-primary" onClick={() => onOpenExample(p.exampleId)}>
                  Try Live Demo <ArrowRight size={12} />
                </button>
                <button className="btn btn-sm" onClick={() => onNavigate('editor')}>
                  Open Editor
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
