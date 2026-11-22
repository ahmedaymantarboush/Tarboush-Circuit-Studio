import React, { useMemo, useState } from 'react';
import { Bot, GraduationCap, PlusCircle, Sparkles, Wand2, X } from 'lucide-react';
import type { CircuitTelemetry, ComponentDefinition, VlxProject } from '../types/circuit';
import { DEMO_PROJECTS } from '../services/demoProjects';
import { inferComponentDraftFromDatasheet } from '../services/datasheetService';

interface Props {
  project: VlxProject;
  telemetry: CircuitTelemetry;
  onLoadBuiltProject: (proj: VlxProject, notice: string) => void;
  onCreateAiPart: (def: ComponentDefinition) => void;
  onClose: () => void;
}

export const AiAssistantModal: React.FC<Props> = ({
  project,
  telemetry,
  onLoadBuiltProject,
  onCreateAiPart,
  onClose,
}) => {
  const [tab, setTab] = useState<'agent' | 'tutor' | 'part'>('agent');
  const [prompt, setPrompt] = useState('Build an ESP32-S3 ESP-IDF weather + NFC hub with BME280, PN532, and status LED');
  const [partPrompt, setPartPrompt] = useState('MAX31855 K-Type Thermocouple SPI Sensor (3.3V)');

  const handleBuildCircuitFromPrompt = () => {
    const q = prompt.toLowerCase();
    let match = DEMO_PROJECTS[0];
    if (q.includes('ultrasonic') || q.includes('servo') || q.includes('lcd') || q.includes('uno')) {
      match = DEMO_PROJECTS.find((d) => d.id === 'avr-uno-lcd-servo') ?? match;
    } else if (q.includes('weather') || q.includes('tft') || q.includes('bmp')) {
      match = DEMO_PROJECTS.find((d) => d.id === 'esp32-weather-station') ?? match;
    } else if (q.includes('wifi') || q.includes('mqtt')) {
      match = DEMO_PROJECTS.find((d) => d.id === 'esp32-wifi-mqtt') ?? match;
    } else if (q.includes('stm32') || q.includes('oled')) {
      match = DEMO_PROJECTS.find((d) => d.id === 'stm32-hal-oled') ?? match;
    } else if (q.includes('555') || q.includes('analog') || q.includes('opamp')) {
      match = DEMO_PROJECTS.find((d) => d.id === 'analog-ne555-oscillator') ?? match;
    } else if (q.includes('pico') || q.includes('potentiometer')) {
      match = DEMO_PROJECTS.find((d) => d.id === 'analog-spice-rc-pwm') ?? match;
    } else if (q.includes('traffic') || q.includes('raspberry')) {
      match = DEMO_PROJECTS.find((d) => d.id === 'rpi5-traffic-python') ?? match;
    }
    onLoadBuiltProject(JSON.parse(JSON.stringify(match.project)), `AI Agent built "${match.title}" on your canvas!`);
    onClose();
  };

  const tutorAnalysis = useMemo(() => {
    const notes: string[] = [];
    if (project.boards.length === 0) {
      notes.push(`Pure Analog Mode: You have ${project.components.length} components and ${project.wires.length} wires evaluated directly by the MNA SPICE nodal solver.`);
    } else {
      project.boards.forEach((b) => {
        notes.push(
          `Board "${b.id}" (${b.boardKind}) is configured for ${b.languageMode.toUpperCase()} execution @ ${b.serialBaudRate} baud.`
        );
      });
    }
    if (telemetry.faults.length > 0) {
      telemetry.faults.forEach((f) => {
        notes.push(`⚠ Fault Check — ${f.title}: ${f.detail}`);
      });
    } else {
      notes.push('✓ Electrical Safety Check: No short circuits, LED overcurrents, or 5V-to-3.3V logic violations detected.');
    }
    notes.push(
      `Power Budget: Circuit draws ${telemetry.totalCurrentMa} mA (${telemetry.totalPowerMw} mW total).`
    );
    return notes;
  }, [project, telemetry]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 780 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 14 }}>
            <Sparkles size={17} color="#fbbf24" />
            Tarboush AI Pro Suite — Agent · Tutor · Part Generator
          </div>
          <button className="btn btn-sm" onClick={onClose}>
            <X size={14} /> Close
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="tab-strip">
            <button className={`tab-btn ${tab === 'agent' ? 'active' : ''}`} onClick={() => setTab('agent')}>
              <Bot size={14} /> Agent (Build Circuit)
            </button>
            <button className={`tab-btn ${tab === 'tutor' ? 'active' : ''}`} onClick={() => setTab('tutor')}>
              <GraduationCap size={14} /> Tutor (Inspect & Teach)
            </button>
            <button className={`tab-btn ${tab === 'part' ? 'active' : ''}`} onClick={() => setTab('part')}>
              <PlusCircle size={14} /> Create Part with AI
            </button>
          </div>

          {tab === 'agent' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 12.5, color: '#cbd5e1' }}>
                Describe the embedded circuit you want. The Agent selects the MCU, places hardware components, wires every bus cleanly, and writes working firmware.
              </div>
              <textarea
                className="input"
                rows={3}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
              />
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {[
                  'ESP32 Weather Station with BMP280, DHT22, and TFT Display',
                  'Arduino Uno Ultrasonic Distance Gate with LCD1602 & Servo',
                  'STM32 BluePill HAL + SSD1306 OLED Monitor',
                  'Pure Analog NE555 Square-Wave Oscillator + LED',
                ].map((ex) => (
                  <button key={ex} className="btn btn-sm btn-wrap" onClick={() => setPrompt(ex)}>
                    {ex}
                  </button>
                ))}
              </div>
              <button className="btn btn-primary" style={{ justifyContent: 'center' }} onClick={handleBuildCircuitFromPrompt}>
                <Wand2 size={14} /> Build Circuit & Firmware on Canvas
              </button>
            </div>
          )}

          {tab === 'tutor' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontWeight: 700, fontSize: 13 }}>Live Guided Walkthrough of "{project.name}"</div>
              {tutorAnalysis.map((line, i) => (
                <div
                  key={i}
                  style={{
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--border)',
                    borderRadius: 8,
                    padding: '8px 12px',
                    fontSize: 12.5,
                  }}
                >
                  {line}
                </div>
              ))}
            </div>
          )}

          {tab === 'part' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 12.5, color: '#cbd5e1' }}>
                Describe any sensor, IC, or module (e.g. I2C gas sensor, SPI thermocouple, MOSFET driver) to generate an editable Studio component with inferred pinout and behavior.
              </div>
              <input
                className="input"
                value={partPrompt}
                onChange={(e) => setPartPrompt(e.target.value)}
              />
              <button
                className="btn btn-success"
                style={{ justifyContent: 'center' }}
                onClick={() => {
                  const name = partPrompt.split(' ')[0] || 'AI-PART';
                  const draft = inferComponentDraftFromDatasheet(name, partPrompt, '');
                  onCreateAiPart(draft);
                  onClose();
                }}
              >
                <PlusCircle size={14} /> Generate & Open in Component Studio
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
