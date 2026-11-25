import React, { useState } from 'react';
import { ArrowRight, CheckCircle2, Cpu, GraduationCap, ShieldCheck } from 'lucide-react';
import type { SiteRoute } from '../components/SiteHeader';

interface Props {
  onOpenExample: (exampleId: string) => void;
  onNavigate: (route: SiteRoute) => void;
}

export const ClassroomPage: React.FC<Props> = ({ onOpenExample, onNavigate }) => {
  const [courseName, setCourseName] = useState('EE-301 Embedded Systems & Microcontrollers');
  const [labDue, setLabDue] = useState('Friday 18:00');
  const [createdLabs, setCreatedLabs] = useState([
    { title: 'Lab 1: Arduino Uno Timer Interrupts & .HEX Verification', exampleId: 'uno-hex-blink', level: 'Intro AVR' },
    { title: 'Lab 2: ESP32-S3 Native ESP-IDF FreeRTOS + PN532 NFC', exampleId: 'esp32-s3-espidf-pro', level: 'ESP-IDF' },
    { title: 'Lab 3: STM32 BluePill HAL & Logic Analyzer Timing', exampleId: 'stm32-hal-blink', level: 'ARM Cortex-M' },
    { title: 'Lab 4: NE555 Astable Oscillator & SPICE Nodal Analysis', exampleId: 'analog-ne555-oscillator', level: 'Analog SPICE' },
  ]);

  return (
    <div className="site-scroll-page">
      <div className="site-container" style={{ padding: '30px 20px 60px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <span className="chip">FOR SCHOOLS, UNIVERSITIES & STEM LABS</span>
            <h1 style={{ margin: '8px 0 4px', fontSize: 28 }}>Tarboush Classroom & Virtual Lab Manager</h1>
            <p style={{ margin: 0, color: 'var(--text-muted)' }}>
              Zero bricked boards. Students run AVR and RP2040 machine code, behavioural STM32/ESP32 models and a simplified analog solver, with instant wiring grading.
            </p>
          </div>
          <button className="btn btn-primary" onClick={() => onNavigate('editor')}>
            Open Lab Workbench <ArrowRight size={14} />
          </button>
        </div>

        <div className="cards-grid-3" style={{ marginTop: 20 }}>
          {[
            { icon: <ShieldCheck size={18} color="#4ade80" />, title: 'Automated Smoke-Test Grading', desc: 'Instantly flags missing LED series resistors, 5V-into-3.3V IO mistakes, and power shorts before grading.' },
            { icon: <Cpu size={18} color="#FF9852" />, title: 'Zero Hardware Shipping Delays', desc: 'Students share identical simulated oscilloscopes, I2C protocol decoders, and .tcs starter kits.' },
            { icon: <GraduationCap size={18} color="#fbbf24" />, title: 'Built-In AI Electrical Tutor', desc: 'Guides students through Ohm’s law, strapping pins, and ESP-IDF FreeRTOS APIs step by step.' },
          ].map((c) => (
            <div key={c.title} className="showcase-card">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 14 }}>
                {c.icon} <span>{c.title}</span>
              </div>
              <p style={{ margin: '8px 0 0', fontSize: 12.5, color: 'var(--text-muted)', lineHeight: 1.5 }}>{c.desc}</p>
            </div>
          ))}
        </div>

        {/* Instructor Lab Pack Builder */}
        <div className="showcase-card" style={{ marginTop: 22 }}>
          <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 10 }}>
            Course & Ready-to-Assign Student Labs ({createdLabs.length})
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
            <input className="input" style={{ flex: 2, minWidth: 'min(200px, 100%)' }} value={courseName} onChange={(e) => setCourseName(e.target.value)} />
            <input className="input" style={{ flex: 1, minWidth: 'min(140px, 100%)' }} value={labDue} onChange={(e) => setLabDue(e.target.value)} />
            <button
              className="btn btn-sm btn-success"
              onClick={() =>
                setCreatedLabs((prev) => [
                  { title: `${courseName} — Custom Lab #${prev.length + 1} (Due ${labDue})`, exampleId: 'esp32-weather-station', level: 'Custom' },
                  ...prev,
                ])
              }
            >
              + Add Student Lab
            </button>
          </div>

          <div className="cards-grid-2">
            {createdLabs.map((lab) => (
              <div key={lab.title} style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 9, padding: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                <div>
                  <span className="chip">{lab.level}</span>
                  <div style={{ fontWeight: 700, fontSize: 13, marginTop: 5 }}>{lab.title}</div>
                  <div style={{ fontSize: 11, color: 'var(--syn-ok)', display: 'flex', alignItems: 'center', gap: 4, marginTop: 4 }}>
                    <CheckCircle2 size={12} /> Auto-Check & Pre-Flight Enabled
                  </div>
                </div>
                <button className="btn btn-sm btn-primary" onClick={() => onOpenExample(lab.exampleId)}>
                  Launch Lab →
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
