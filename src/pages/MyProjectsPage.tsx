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
}) => (
  <div className="site-scroll-page">
    <div className="site-container" style={{ padding: '30px 20px 60px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <span className="chip">PERSONAL WORKSPACE HUB</span>
          <h1 style={{ margin: '8px 0 4px', fontSize: 28 }}>My Projects, Saved Circuits & Custom Chips</h1>
          <p style={{ margin: 0, color: 'var(--text-muted)' }}>
            Manage your local project folder (`my-test-project`), browser-saved workspaces, imported `.tcs` files, and custom components.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-sm btn-primary" onClick={onSaveCurrentProject}>
            <Save size={13} /> Save "{currentProject.name}"
          </button>
          <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
            <Upload size={13} /> Import .TCS
            <input type="file" accept=".tcs,.vlx,.json" hidden onChange={onImportTcs} />
          </label>
          <button className="btn btn-sm btn-success" onClick={onNewProject}>
            <PlusCircle size={13} /> New Project
          </button>
        </div>
      </div>

      {/* Built-in Disk Workspace Folder */}
      <h2 style={{ fontSize: 16, marginTop: 24, marginBottom: 10 }}>Local Workspace Folder</h2>
      <div className="showcase-card" style={{ borderColor: '#22c55e', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FolderOpen size={17} color="#4ade80" />
            <b style={{ fontSize: 15 }}>Projects/my-test-project</b>
            <span className="chip chip-amber">ESP32-S3 · ESP-IDF</span>
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 4 }}>
            Contains your ESP32-S3 board (`main.c` native FreeRTOS app_main) + repaired 115200 baud config + 220Ω resistor + green GPIO2 LED.
          </div>
        </div>
        <button className="btn btn-success" onClick={onOpenUserProject}>
          Open in Studio Editor
        </button>
      </div>

      {/* Browser-Saved Projects */}
      <h2 style={{ fontSize: 16, marginTop: 26, marginBottom: 10 }}>
        Browser-Saved Workspaces ({savedWorkspaces.length})
      </h2>
      {savedWorkspaces.length === 0 ? (
        <div className="showcase-card" style={{ color: 'var(--text-muted)', fontSize: 13 }}>
          No browser snapshots saved yet — click <b>Save "{currentProject.name}"</b> above or press Ctrl+S inside the Editor to snapshot any project here.
        </div>
      ) : (
        <div className="cards-grid-3">
          {savedWorkspaces.map((entry) => (
            <div key={entry.id} className="showcase-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>{entry.project.name}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                    Saved {entry.savedAt}
                  </div>
                </div>
                <button className="btn btn-sm btn-danger" onClick={() => onDeleteSavedProject(entry.id)} title="Delete Snapshot">
                  <Trash2 size={12} />
                </button>
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 8 }}>
                {entry.project.boards.length} Board(s) · {entry.project.components.length} Parts · {entry.project.wires.length} Wires
              </div>
              <button className="btn btn-sm btn-primary" style={{ marginTop: 10 }} onClick={() => onLoadSavedProject(entry.project)}>
                Open Workspace →
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Custom Parts & Edited Components ("My Chips") */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 28, marginBottom: 10 }}>
        <h2 style={{ fontSize: 16, margin: 0 }}>
          My Custom & Edited Components ({customComponents.length})
        </h2>
        <button className="btn btn-sm btn-primary" onClick={() => onOpenComponentStudio(null)}>
          <PlusCircle size={12} /> Create New Component
        </button>
      </div>
      {customComponents.length === 0 ? (
        <div className="showcase-card" style={{ color: 'var(--text-muted)', fontSize: 13 }}>
          Zero custom components saved yet. Create a brand new sensor/IC or edit any built-in component inside Part Studio or Datasheet Browser!
        </div>
      ) : (
        <div className="cards-grid-3">
          {customComponents.map((c) => (
            <div key={c.kind} className="showcase-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <b style={{ fontSize: 14 }}><Cpu size={13} /> {c.name}</b>
                <span className="chip">{c.pins.length} pins</span>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                {c.partNumber} · Behavior: {c.behavior}
              </div>
              <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
                <button className="btn btn-sm" onClick={() => onOpenComponentStudio(c)}>
                  <Edit3 size={12} /> Edit Part
                </button>
                <button className="btn btn-sm btn-primary" onClick={() => onPlaceCustomComponent(c)}>
                  Place in Editor
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  </div>
);
