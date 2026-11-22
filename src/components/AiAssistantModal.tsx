import React, { useMemo, useState } from 'react';
import { Bot, GraduationCap, PlusCircle, Sparkles, X } from 'lucide-react';
import type { CircuitTelemetry, ComponentDefinition, TcsProject } from '../types/circuit';
import type { ChatMessage } from '../services/ai/types';
import { AiAgentPanel } from './AiAgentPanel';
import { inferComponentDraftFromDatasheet } from '../services/datasheetService';

interface Props {
  project: TcsProject;
  telemetry: CircuitTelemetry;
  messages: ChatMessage[];
  setMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  onApplyProject: (proj: TcsProject, notice: string) => void;
  onCreateAiPart: (def: ComponentDefinition) => void;
  onClose: () => void;
}

export const AiAssistantModal: React.FC<Props> = ({
  project,
  telemetry,
  messages,
  setMessages,
  onApplyProject,
  onCreateAiPart,
  onClose,
}) => {
  const [tab, setTab] = useState<'agent' | 'tutor' | 'part'>('agent');
  const [partPrompt, setPartPrompt] = useState('MAX31855 K-Type Thermocouple SPI Sensor (3.3V)');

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
      <div className="modal-card" style={{ maxWidth: 920 }} onClick={(e) => e.stopPropagation()}>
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
              <Bot size={14} /> Agent (Gemini)
            </button>
            <button className={`tab-btn ${tab === 'tutor' ? 'active' : ''}`} onClick={() => setTab('tutor')}>
              <GraduationCap size={14} /> Tutor (Inspect & Teach)
            </button>
            <button className={`tab-btn ${tab === 'part' ? 'active' : ''}`} onClick={() => setTab('part')}>
              <PlusCircle size={14} /> Create Part with AI
            </button>
          </div>

          {tab === 'agent' && (
            <AiAgentPanel project={project} telemetry={telemetry} messages={messages} setMessages={setMessages} onApply={onApplyProject} />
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
