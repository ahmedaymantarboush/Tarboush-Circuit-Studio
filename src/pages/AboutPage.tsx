import { BrandLogo } from '../components/BrandLogo';
import { pageTitle } from '../services/pageTitles';
import React from 'react';
import { ArrowRight, BookOpen, Cpu, Globe, Layers, ShieldCheck, Zap } from 'lucide-react';
import type { SiteRoute } from '../components/SiteHeader';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { isAr } from '../services/uiLang';

interface Props {
  lang?: string;
  onNavigate: (route: SiteRoute) => void;
  onOpenUserProject: () => void;
}

export const AboutPage: React.FC<Props> = ({ lang, onNavigate, onOpenUserProject }) => {
  const ar = isAr(lang);
  const msa = lang === 'MSA';
  return (
  <div className="site-scroll-page">
    <div className="site-container" style={{ padding: '30px 20px 60px' }}>
      <BrandLogo variant="horizontal" size={72} />
      <span className="chip" style={{ marginTop: 14, display: 'inline-block' }}>ARCHITECTURE & CREDITS</span>
      <h1 style={{ margin: '8px 0 6px', fontSize: 28 }}>{pageTitle('about', lang)}</h1>
      <p style={{ margin: 0, fontSize: 14.5, color: 'var(--text-muted)', maxWidth: 820, lineHeight: 1.6 }}>
        Built for <b>Ahmed Tarboush</b> as a browser-native hardware engineering environment uniting cycle-accurate AVR8 & RP2040 CPU emulation, ESP-IDF across all Espressif MCUs, STM32Cube HAL, Raspberry Pi Linux bash/VFS, live SPICE circuit physics, internet datasheet search, and visual component creation.
      </p>

      <div className="cards-grid-3" style={{ marginTop: 22 }}>
        {[
          { icon: <Cpu size={18} color="#FF9852" />, title: `${MCU_CATALOG.length} Boards & Bare MCUs`, text: 'Covers Arduino Uno/Mega/Nano, ATmega32A/328P DIP, ATtiny85, STM32 F1/F4/Nucleo, RP2040/RP2350, Raspberry Pi 3B/4B/5, and 17 ESP kits.' },
          { icon: <Layers size={18} color="#4ade80" />, title: `${COMPONENT_CATALOG.length}+ Built-In Components`, text: 'Passives, op-amps, NE555, OLEDs, LCDs, PN532 NFC, BME280, LoRa, servo/stepper motors, relays, and fully editable custom chips.' },
          { icon: <Zap size={18} color="#fbbf24" />, title: 'Solved MNA SPICE Engine', text: 'Real Modified Nodal Analysis solver evaluates resistors, diodes, LED forward currents, capacitors, switches, and op-amp dividers at every step.' },
          { icon: <ShieldCheck size={18} color="#f87171" />, title: 'Pre-Flight & Smoke Guard', text: 'Catches short circuits, missing LED current-limiting resistors, reverse electrolytic caps, and 5V-into-3.3V logic mistakes.' },
          { icon: <Globe size={18} color="#c084fc" />, title: 'Live Internet Datasheets', text: 'Searches Internet Archive manuals, Wikipedia specifications, and distributor PDFs with 1-click auto-import to Component Studio.' },
          { icon: <BookOpen size={18} color="#FF9852" />, title: 'Zero Paywall Pro Tools', text: 'AI Circuit Agent, Tutor, Image-to-Code, KiCad/SPICE/BOM exports, WebSerial flashing, and Telemetry Recorder unlocked natively.' },
        ].map((item) => (
          <div key={item.title} className="showcase-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 14 }}>
              {item.icon} <span>{item.title}</span>
            </div>
            <p style={{ margin: '8px 0 0', fontSize: 12.5, color: 'var(--text-muted)', lineHeight: 1.55 }}>{item.text}</p>
          </div>
        ))}
      </div>

      <div className="cta-banner" style={{ marginTop: 26 }}>
        <div>
          <b style={{ fontSize: 15 }}>{msa ? 'افتح المثال الجاهز مباشرة أو تصفّح المحرر' : ar ? 'افتح المثال الجاهز علطول أو اتفرج على المحرر' : 'Open the built-in sample or explore the workbench'}</b>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 2 }}>
            {msa ? 'هذا المثال جزء من التطبيق وليس مجلدًا على جهازك. يتضمن لوحة ESP32-S3 يمكنك فتحها وتشغيلها.' : ar ? 'المثال ده جزء من التطبيق، مش مجلد على جهازك. فيه بورد ESP32-S3 تقدر تفتحه وتشغّله.' : 'A ready-made ESP32-S3 sample that is part of the app, not a folder on your computer. Open it and run it.'}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-success" onClick={onOpenUserProject}>{msa ? 'افتح المثال الجاهز' : ar ? 'افتح المثال الجاهز' : 'Open the built-in sample'}</button>
          <button className="btn btn-primary" onClick={() => onNavigate('editor')}>
            {msa ? 'افتح محرر الاستوديو' : ar ? 'افتح محرر الاستوديو' : 'Open Studio Editor'} <ArrowRight size={14} style={ar ? { transform: "scaleX(-1)" } : undefined} />
          </button>
        </div>
      </div>
    </div>
  </div>
);
};
