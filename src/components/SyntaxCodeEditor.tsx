import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileCode2,
  FilePlus,
  FolderOpen,
  Trash2,
} from 'lucide-react';
import type { BoardDefinition, LanguageMode, TcsFile } from '../types/circuit';

interface Props {
  boardId: string;
  boardDef: BoardDefinition;
  languageMode: LanguageMode;
  files: TcsFile[];
  activeFileIndex: number;
  explorerOpen: boolean;
  activeDebugLine?: number;
  onSelectFile: (idx: number) => void;
  onChangeFileContent: (idx: number, content: string) => void;
  onCreateFile: (fileName: string, content?: string) => void;
  onDeleteFile: (idx: number) => void;
  onToggleExplorer: () => void;
}

const C_KEYWORDS = new Set([
  'void', 'int', 'char', 'float', 'double', 'long', 'short', 'bool', 'boolean', 'byte',
  'uint8_t', 'uint16_t', 'uint32_t', 'int32_t', 'size_t', 'const', 'static', 'volatile',
  'struct', 'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'break', 'continue',
  'return', 'from', 'import', 'def', 'True', 'False', 'None', 'in', 'and', 'or', 'not',
  'app_main', 'setup', 'loop', 'main', 'gpio_set_level', 'gpio_set_direction', 'gpio_reset_pin',
  'vTaskDelay', 'pdMS_TO_TICKS', 'ESP_LOGI', 'ESP_LOGW', 'ESP_LOGE', 'digitalWrite', 'pinMode',
  'analogRead', 'analogWrite', 'delay', 'Serial', 'HAL_GPIO_TogglePin', 'HAL_Delay',
]);

function highlightLine(line: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const trimmed = line.trimStart();
  if (trimmed.startsWith('//') || trimmed.startsWith('# ') && !trimmed.startsWith('#include') && !trimmed.startsWith('#define')) {
    return [<span key="c" style={{ color: '#64748b', fontStyle: 'italic' }}>{line}</span>];
  }
  if (trimmed.startsWith('#include') || trimmed.startsWith('#define')) {
    return [<span key="pp" style={{ color: '#c084fc' }}>{line}</span>];
  }
  const regex = /("(?:\\.|[^"])*"|'(?:\\.|[^'])*'|\/\/.*$|\b[A-Za-z_]\w*\b|\b0x[0-9a-fA-F]+\b|\b\d+(?:\.\d+)?\b)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let k = 0;
  while ((match = regex.exec(line)) !== null) {
    if (match.index > last) {
      parts.push(line.slice(last, match.index));
    }
    const tok = match[0];
    let color = '#e2e8f0';
    if (tok.startsWith('//')) color = '#64748b';
    else if (tok.startsWith('"') || tok.startsWith("'")) color = '#86efac';
    else if (/^(0x|\d)/.test(tok)) color = '#fbbf24';
    else if (C_KEYWORDS.has(tok)) color = '#38bdf8';
    parts.push(<span key={k++} style={{ color }}>{tok}</span>);
    last = match.index + tok.length;
  }
  if (last < line.length) parts.push(line.slice(last));
  return parts.length > 0 ? parts : [' '];
}

export const SyntaxCodeEditor: React.FC<Props> = ({
  boardId,
  boardDef,
  languageMode,
  files,
  activeFileIndex,
  explorerOpen,
  activeDebugLine,
  onSelectFile,
  onChangeFileContent,
  onCreateFile,
  onDeleteFile,
  onToggleExplorer,
}) => {
  const [newFileName, setNewFileName] = useState('');
  const [addingFile, setAddingFile] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const overlayRef = useRef<HTMLPreElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);

  const activeFile = files[activeFileIndex] ?? files[0];
  const content = activeFile?.content ?? '';
  const lines = useMemo(() => content.split('\n'), [content]);

  const estimatedBytes = useMemo(() => Math.max(1240, content.length * 14), [content.length]);
  const flashPct = Math.min(99, Math.max(1, Math.round((estimatedBytes / (boardDef.flashKb * 1024)) * 100)));

  const syncScroll = () => {
    const ta = textareaRef.current;
    if (!ta) return;
    if (overlayRef.current) {
      overlayRef.current.scrollTop = ta.scrollTop;
      overlayRef.current.scrollLeft = ta.scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = ta.scrollTop;
    }
  };

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      <div style={{ flex: 1, display: 'flex', minHeight: 0, overflow: 'hidden' }}>
        {/* Collapsible Project File Explorer */}
        {explorerOpen && (
          <div
            style={{
              width: 144,
              background: '#0a0f1a',
              borderRight: '1px solid var(--border)',
              display: 'flex',
              flexDirection: 'column',
              flexShrink: 0,
            }}
          >
            <div
              style={{
                padding: '6px 8px',
                borderBottom: '1px solid var(--border)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: 11,
                fontWeight: 700,
                color: 'var(--text-muted)',
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <FolderOpen size={12} color="#FF9852" /> {boardId}
              </span>
              <button
                className="btn btn-sm"
                style={{ padding: '2px 5px' }}
                title="New Source / Header File"
                onClick={() => setAddingFile((v) => !v)}
              >
                <FilePlus size={12} />
              </button>
            </div>

            {addingFile && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = newFileName.trim();
                  if (!clean) return;
                  onCreateFile(clean, `// ${clean}\n`);
                  setNewFileName('');
                  setAddingFile(false);
                }}
                style={{ padding: 6, borderBottom: '1px solid var(--border)', display: 'flex', gap: 4 }}
              >
                <input
                  className="input"
                  value={newFileName}
                  onChange={(e) => setNewFileName(e.target.value)}
                  placeholder="helper.h"
                  autoFocus
                />
                <button type="submit" className="btn btn-sm btn-primary">+</button>
              </form>
            )}

            <div style={{ flex: 1, overflowY: 'auto', padding: 4 }}>
              {files.map((f, idx) => (
                <div
                  key={`${f.name}-${idx}`}
                  onClick={() => onSelectFile(idx)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '5px 7px',
                    borderRadius: 6,
                    cursor: 'pointer',
                    background: idx === activeFileIndex ? 'rgba(232,119,46,0.14)' : 'transparent',
                    color: idx === activeFileIndex ? '#FF9852' : 'var(--text-main)',
                    fontSize: 11.5,
                    marginBottom: 2,
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 5, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    <FileCode2 size={12} />
                    {f.name}
                  </span>
                  {files.length > 1 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteFile(idx);
                      }}
                      style={{ background: 'transparent', border: 'none', color: '#64748b', padding: 2 }}
                      title="Delete File"
                    >
                      <Trash2 size={11} />
                    </button>
                  )}
                </div>
              ))}
              {languageMode === 'espidf' && !files.some((f) => f.name === 'CMakeLists.txt') && (
                <button
                  className="btn btn-sm"
                  style={{ width: '100%', marginTop: 6, fontSize: 10.5 }}
                  onClick={() =>
                    onCreateFile(
                      'CMakeLists.txt',
                      'idf_component_register(SRCS "main.c"\n                    INCLUDE_DIRS ".")\n'
                    )
                  }
                >
                  + Add CMakeLists.txt
                </button>
              )}
            </div>
          </div>
        )}

        {/* Code Area with Line Numbers & Syntax Highlighting */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, background: '#060a12' }}>
          <div
            style={{
              padding: '4px 8px',
              background: '#0c1220',
              borderBottom: '1px solid var(--border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 6,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <button
                className="btn btn-sm"
                style={{ padding: '2px 6px' }}
                onClick={onToggleExplorer}
                title={explorerOpen ? 'Hide Explorer' : 'Show Explorer'}
              >
                {explorerOpen ? <ChevronLeft size={12} /> : <ChevronRight size={12} />}
              </button>
              <span className="mono" style={{ fontSize: 11.5, fontWeight: 600 }}>
                {activeFile?.name ?? 'main.c'}
              </span>
              <span className="chip">{languageMode.toUpperCase()}</span>
            </div>
            {activeFile && (
              <button
                className="btn btn-sm"
                onClick={() => {
                  const blob = new Blob([activeFile.content], { type: 'text/plain' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = activeFile.name;
                  a.click();
                  URL.revokeObjectURL(url);
                }}
              >
                <Download size={11} /> Save File
              </button>
            )}
          </div>

          <div style={{ flex: 1, display: 'flex', position: 'relative', minHeight: 0, overflow: 'hidden' }}>
            {/* Line Number Gutter */}
            <div
              ref={gutterRef}
              className="mono"
              style={{
                width: 42,
                padding: '12px 6px 12px 4px',
                textAlign: 'right',
                fontSize: 12,
                lineHeight: '20px',
                color: '#475569',
                background: '#0D1017',
                borderRight: '1px solid var(--border)',
                overflow: 'hidden',
                userSelect: 'none',
                flexShrink: 0,
              }}
            >
              {lines.map((_, idx) => (
                <div
                  key={idx}
                  style={{
                    height: 20,
                    color: activeDebugLine === idx + 1 ? '#fbbf24' : '#475569',
                    fontWeight: activeDebugLine === idx + 1 ? 700 : 400,
                  }}
                >
                  {idx + 1}
                </div>
              ))}
            </div>

            {/* Layered Highlighted Pre + Transparent Textarea */}
            <div style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
              <pre
                ref={overlayRef}
                aria-hidden="true"
                className="mono"
                style={{
                  position: 'absolute',
                  inset: 0,
                  margin: 0,
                  padding: '12px',
                  fontSize: 12.5,
                  lineHeight: '20px',
                  overflow: 'hidden',
                  pointerEvents: 'none',
                  whiteSpace: 'pre',
                }}
              >
                {lines.map((ln, idx) => (
                  <div
                    key={idx}
                    style={{
                      minHeight: 20,
                      background:
                        activeDebugLine === idx + 1 ? 'rgba(250,204,21,0.1)' : 'transparent',
                    }}
                  >
                    {highlightLine(ln)}
                  </div>
                ))}
              </pre>
              <textarea
                ref={textareaRef}
                className="mono"
                spellCheck={false}
                value={content}
                onScroll={syncScroll}
                onKeyDown={(e) => {
                  if (e.key === 'Tab') {
                    e.preventDefault();
                    const el = e.currentTarget;
                    const start = el.selectionStart;
                    const end = el.selectionEnd;
                    const updated = content.slice(0, start) + '    ' + content.slice(end);
                    onChangeFileContent(activeFileIndex, updated);
                    requestAnimationFrame(() => {
                      el.selectionStart = el.selectionEnd = start + 4;
                    });
                  }
                }}
                onChange={(e) => onChangeFileContent(activeFileIndex, e.target.value)}
                style={{
                  position: 'absolute',
                  inset: 0,
                  width: '100%',
                  height: '100%',
                  padding: '12px',
                  fontSize: 12.5,
                  lineHeight: '20px',
                  background: 'transparent',
                  color: 'transparent',
                  caretColor: '#FF9852',
                  border: 'none',
                  outline: 'none',
                  resize: 'none',
                  whiteSpace: 'pre',
                  overflow: 'auto',
                }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Build & Flash Footprint Footer */}
      <div
        style={{
          padding: '5px 10px',
          borderTop: '1px solid var(--border)',
          background: '#0a0f1a',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: 11,
          color: 'var(--text-muted)',
        }}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: 5, color: '#4ade80' }}>
          <CheckCircle2 size={12} /> Ready ({boardDef.shortName} · {languageMode.toUpperCase()})
        </span>
        <span>
          Flash est: <b>{(estimatedBytes / 1024).toFixed(1)} KB</b> / {boardDef.flashKb} KB ({flashPct}%)
        </span>
      </div>
    </div>
  );
};
