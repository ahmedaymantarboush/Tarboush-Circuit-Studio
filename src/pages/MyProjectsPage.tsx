import { makeMP, formatCounts } from '../services/myProjectsStrings';
import React from 'react';
import {
  Cpu,
  Edit3,
  FolderOpen,
  PlusCircle,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import type { ComponentDefinition, TcsProject } from '../types/circuit';
import { isAr } from '../services/uiLang';

export interface SavedWorkspaceEntry {
  id: string;
  savedAt: string;
  project: TcsProject;
}

interface Props {
  currentProject: TcsProject;
  savedWorkspaces: SavedWorkspaceEntry[];
  customComponents: ComponentDefinition[];
  onSaveCurrentProject: () => void;
  onLoadSavedProject: (proj: TcsProject) => void;
  onDeleteSavedProject: (id: string) => void;
  onOpenUserProject: () => void;
  onImportTcs: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onNewProject: () => void;
  onOpenComponentStudio: (draft: ComponentDefinition | null) => void;
  onPlaceCustomComponent: (def: ComponentDefinition) => void;
  lang?: string;
  /** Size of the built-in sample, read from the project itself so the page never claims more than it has. */
  sampleCounts?: { boards: number; parts: number; wires: number };
}

/** Saved dates are stored as a locale string; show them in the page language (Arabic digits and no AM/PM in Arabic). */
function fmtSaved(raw: string, lang?: string): string {
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleString(isAr(lang) ? 'ar-EG' : undefined);
}

export const MyProjectsPage: React.FC<Props> = ({
  currentProject,
  savedWorkspaces,
  customComponents,
  onSaveCurrentProject,
  onLoadSavedProject,
  onDeleteSavedProject,
  onOpenUserProject,
  onImportTcs,
  onNewProject,
  onOpenComponentStudio,
  onPlaceCustomComponent,
  lang,
  sampleCounts,
}) => {
  const t = makeMP(lang);
  return (
  <div className="site-scroll-page" dir={isAr(lang) ? 'rtl' : undefined}>
    <div className="site-container" style={{ padding: '30px 20px 60px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <span className="chip">{t('badge')}</span>
          <h1 style={{ margin: '8px 0 4px', fontSize: 28 }}>{t('title')}</h1>
          <p style={{ margin: 0, color: 'var(--text-muted)' }}>{t('intro')}</p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-sm btn-primary" onClick={onSaveCurrentProject}>
            <Save size={13} /> {t('save', currentProject.name)}
          </button>
          <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
            <Upload size={13} /> {t('importTcs')}
            <input type="file" accept=".tcs,.vlx,.json" hidden onChange={onImportTcs} />
          </label>
          <button className="btn btn-sm btn-success" onClick={onNewProject}>
            <PlusCircle size={13} /> {t('newProject')}
          </button>
        </div>
      </div>

      {/* Built-in sample project (part of the app, not a folder on disk) */}
      <h2 style={{ fontSize: 16, marginTop: 24, marginBottom: 10 }}>{t('localTitle')}</h2>
      <div className="showcase-card" style={{ borderColor: 'var(--success)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FolderOpen size={17} color="var(--syn-ok)" />
            <b dir="ltr" style={{ fontSize: 15 }}>my-test-project</b>
            <span className="chip chip-amber">ESP32-S3 · ESP-IDF</span>
            <span className="chip">{t('sampleTag')}</span>
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 4 }}>{t('localBlurb')}</div>
          {sampleCounts && <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 4 }}>{formatCounts(lang, sampleCounts.boards, sampleCounts.parts, sampleCounts.wires)}</div>}
        </div>
        <button className="btn btn-success" onClick={onOpenUserProject}>
          {t('openStudio')}
        </button>
      </div>

      {/* Browser-Saved Projects */}
      <h2 style={{ fontSize: 16, marginTop: 26, marginBottom: 10 }}>{t('savedTitle', savedWorkspaces.length)}</h2>
      {savedWorkspaces.length === 0 ? (
        <div className="showcase-card" style={{ color: 'var(--text-muted)', fontSize: 13 }}>{t('savedEmpty')}</div>
      ) : (
        <div className="cards-grid-3">
          {savedWorkspaces.map((entry) => (
            <div key={entry.id} className="showcase-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>{entry.project.name}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>{t('savedAt', fmtSaved(entry.savedAt, lang))}</div>
                </div>
                <button className="btn btn-sm btn-danger" onClick={() => onDeleteSavedProject(entry.id)} title={t('deleteSnap')} aria-label={t('deleteSnap')}>
                  <Trash2 size={12} />
                </button>
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 8 }}>
                {formatCounts(lang, entry.project.boards.length, entry.project.components.length, entry.project.wires.length)}
              </div>
              <button className="btn btn-sm btn-primary" style={{ marginTop: 10 }} onClick={() => onLoadSavedProject(entry.project)}>
                {t('openWorkspace')} {isAr(lang) ? '←' : '→'}
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Custom Parts & Edited Components ("My Chips") */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 28, marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
        <h2 style={{ fontSize: 16, margin: 0 }}>{t('customTitle', customComponents.length)}</h2>
        <button className="btn btn-sm btn-primary" onClick={() => onOpenComponentStudio(null)}>
          <PlusCircle size={12} /> {t('createComp')}
        </button>
      </div>
      {customComponents.length === 0 ? (
        <div className="showcase-card" style={{ color: 'var(--text-muted)', fontSize: 13 }}>{t('customEmpty')}</div>
      ) : (
        <div className="cards-grid-3">
          {customComponents.map((c) => (
            <div key={c.kind} className="showcase-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <b style={{ fontSize: 14 }}><Cpu size={13} /> {c.name}</b>
                <span className="chip">{t('pins', c.pins.length)}</span>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                {c.partNumber} · {t('behavior', c.behavior)}
              </div>
              <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
                <button className="btn btn-sm" onClick={() => onOpenComponentStudio(c)}>
                  <Edit3 size={12} /> {t('editPart')}
                </button>
                <button className="btn btn-sm btn-primary" onClick={() => onPlaceCustomComponent(c)}>
                  {t('placeInEditor')}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  </div>
  );
};
