import React, { useState } from 'react';
import { Check, CheckCircle2, Sparkles } from 'lucide-react';
import type { SiteRoute } from '../components/SiteHeader';

interface Props {
  onNavigate: (route: SiteRoute) => void;
  onOpenAiStudio: () => void;
}

export const PricingPage: React.FC<Props> = ({ onNavigate, onOpenAiStudio }) => {
  const [annual, setAnnual] = useState(true);

  const tiers = [
    {
      name: 'Community Starter',
      badge: 'Standard',
      price: '$0',
      note: 'Included in Studio',
      features: [
        'All 54+ AVR8, ARM Cortex-M, Raspberry Pi & ESP boards',
        'ESP-IDF on every Espressif MCU + sdkconfig',
        'Direct .HEX, .UF2, .BIN & .ELF binary upload',
        'Visual Component Studio & Custom Chip builder',
        '140+ hardware parts & Pure Analog SPICE solver',
      ],
      cta: 'Open Studio Editor',
      action: () => onNavigate('editor'),
    },
    {
      name: 'Hardware Bench',
      badge: 'Unlocked Free',
      price: annual ? '$0 (Normally $9/mo)' : '$0 (Normally $12/mo)',
      note: '100% Unlocked Here',
      features: [
        'Multi-board heterogeneous UART/I2C co-simulation',
        '4-Ch Oscilloscope, Serial Plotter & 8-Ch Logic Analyzer',
        'Live Internet Datasheet Search & Auto-Import',
        'WebSerial USB Hardware Flashing (esptool / avrdude)',
        'Smoke-Test Guard & Battery Life Estimator',
      ],
      cta: 'Launch Hardware Lab',
      action: () => onNavigate('simulators'),
    },
    {
      name: 'Maker AI & IoT',
      badge: 'Unlocked Free',
      price: annual ? '$0 (Normally $19/mo)' : '$0 (Normally $24/mo)',
      note: '100% Unlocked Here',
      features: [
        'AI Agent: text-to-circuit + auto-wiring + firmware',
        'AI Electrical Tutor inside bottom console',
        'AI Component Part Generator from descriptions',
        'Virtual Wi-Fi Access Point & MQTT Broker console',
        'OLED Bitmap Image-to-Code converter (.h / .py)',
      ],
      cta: 'Try AI Circuit Agent',
      action: onOpenAiStudio,
    },
    {
      name: 'Pro Max Suite',
      badge: 'ACTIVE EDITION',
      price: '$0 — All Pro Active',
      note: 'Tarboush Circuit Studio Pro',
      highlighted: true,
      features: [
        'Everything in Community, Hardware & Maker AI',
        'Pro Exports: BOM .CSV, PNG, SVG, SPICE .CIR, KiCad .NET',
        'Pre-Flight Electrical Verification & Telemetry Recorder',
        'Unlimited Custom Components saved to your browser',
        'Classroom Labs & Workspace Project Manager',
      ],
      cta: 'Start Pro Workspace',
      action: () => onNavigate('editor'),
    },
  ];

  return (
    <div className="site-scroll-page">
      <div className="site-container" style={{ padding: '30px 20px 60px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <span className="chip chip-purple">ALL PRO CAPABILITIES UNLOCKED</span>
            <h1 style={{ margin: '8px 0 4px', fontSize: 28 }}>Plans & Included Pro Capabilities</h1>
            <p style={{ margin: 0, color: 'var(--text-muted)' }}>
              Every single Pro feature in Tarboush Circuit Studio is active right in your workspace with zero paywalls.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 6, background: 'var(--bg-panel)', padding: 4, borderRadius: 8, border: '1px solid var(--border)' }}>
            <button className={`btn btn-sm ${!annual ? 'btn-primary' : ''}`} onClick={() => setAnnual(false)}>Monthly View</button>
            <button className={`btn btn-sm ${annual ? 'btn-primary' : ''}`} onClick={() => setAnnual(true)}>Annual View</button>
          </div>
        </div>

        <div className="cards-grid-4" style={{ marginTop: 22 }}>
          {tiers.map((t) => (
            <div
              key={t.name}
              className="showcase-card"
              style={{
                borderColor: t.highlighted ? '#FF9852' : undefined,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: 14,
              }}
            >
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <b style={{ fontSize: 15 }}>{t.name}</b>
                  <span className={`chip ${t.highlighted ? 'chip-green' : 'chip-purple'}`}>{t.badge}</span>
                </div>
                <div style={{ fontSize: 20, fontWeight: 800, marginTop: 10, color: 'var(--accent-text)' }}>{t.price}</div>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginBottom: 12 }}>{t.note}</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                  {t.features.map((f) => (
                    <div key={f} style={{ display: 'flex', gap: 7, fontSize: 12, alignItems: 'flex-start' }}>
                      <Check size={14} color="#22c55e" style={{ flexShrink: 0, marginTop: 2 }} />
                      <span>{f}</span>
                    </div>
                  ))}
                </div>
              </div>
              <button className={`btn ${t.highlighted ? 'btn-primary' : ''}`} onClick={t.action}>
                <Sparkles size={13} /> {t.cta}
              </button>
            </div>
          ))}
        </div>

        <div className="cta-banner" style={{ marginTop: 26 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <CheckCircle2 size={22} color="#22c55e" />
            <div>
              <b>No Feature Gating — Export Everything Offline or to Cloud</b>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                Includes KiCad .NET netlists, SPICE .CIR files, BOM CSV, PNG/SVG schematics, .HEX uploading, and AI circuit generation.
              </div>
            </div>
          </div>
          <button className="btn btn-primary" onClick={() => onNavigate('editor')}>
            Back to Studio Editor
          </button>
        </div>
      </div>
    </div>
  );
};
