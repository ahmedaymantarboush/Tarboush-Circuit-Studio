import React, { useMemo, useState } from 'react';
import { Bot, GraduationCap, PlusCircle, Sparkles, X } from 'lucide-react';
import type { CircuitTelemetry, ComponentDefinition, TcsProject } from '../types/circuit';
import { makeAiT } from '../services/aiStrings';
import { inferComponentDraftFromDatasheet } from '../services/datasheetService';

interface Props {
  project: TcsProject;
  customComponents: ComponentDefinition[];
  telemetry: CircuitTelemetry;
  /** The real Gemini agent panel (shared with the bottom dock). */
  aiPanel: React.ReactNode;
  onCreateAiPart: (def: ComponentDefinition) => void;
  onClose: () => void;
  lang?: string;
}

export const AiAssistantModal: React.FC<Props> = ({
  project,
  customComponents,
  telemetry,
  aiPanel,
  onCreateAiPart,
  onClose,
  lang,
}) => {
  const t = makeAiT(lang);
  const [tab, setTab] = useState<'agent' | 'tutor' | 'part'>('agent');
  const [partPrompt, setPartPrompt] = useState('MAX31855 K-Type Thermocouple SPI Sensor (3.3V)');

  const tutorAnalysis = useMemo(() => {
    const notes: string[] = [];
    if (project.boards.length === 0) {
      notes.push(`Pure Analog Mode: You have ${project.components.length} components and ${project.wires.length} wires evaluated by the built-in (simplified) nodal solver.`);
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
      <div className="modal-card" style={{ maxWidth: 920 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header ai-modal-header">
          <div className="ai-modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 14 }}>
            <Sparkles size={17} color="#fbbf24" />
            {t('mTitle')}
          </div>
          <button className="btn btn-sm" onClick={onClose}>
            <X size={14} /> {t('mClose')}
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="tab-strip ai-modal-tabs">
            <button className={`tab-btn ${tab === 'agent' ? 'active' : ''}`} onClick={() => setTab('agent')}>
              <Bot size={14} /> {t('mAgent')}
            </button>
            <button className={`tab-btn ${tab === 'tutor' ? 'active' : ''}`} onClick={() => setTab('tutor')}>
              <GraduationCap size={14} /> {t('mChecks')}
            </button>
            <button className={`tab-btn ${tab === 'part' ? 'active' : ''}`} onClick={() => setTab('part')}>
              <PlusCircle size={14} /> {t('mPart')}
            </button>
          </div>

          {tab === 'agent' && aiPanel}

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
              <div style={{ fontSize: 12.5, color: 'var(--syn-text)' }}>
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
