import { makeEB } from '../services/editorBarStrings';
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
import { fullDiff, type FileChange } from '../services/ai/changes';
import { CODE_COLORS } from './codeColors';

interface Props {
  boardId: string;
  boardDef: BoardDefinition;
  languageMode: LanguageMode;
  lang?: string;
  files: TcsFile[];
  activeFileIndex: number;
  explorerOpen: boolean;
  activeDebugLine?: number;
  onSelectFile: (idx: number) => void;
  onChangeFileContent: (idx: number, content: string) => void;
  onCreateFile: (fileName: string, content?: string) => void;
  onDeleteFile: (idx: number) => void;
  onToggleExplorer: () => void;
  /** AI proposal not applied yet: shown inline as a diff for the files it touches. */
  aiPreview?: FileChange[] | null;
  /** Lines the AI changed (already applied), per `<boardId>/<file>` path; tinted until the user edits the file or clears them. */
  aiMarks?: Record<string, number[]>;
  onClearAiMarks?: () => void;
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
    return [<span key="c" style={{ color: CODE_COLORS.comment, fontStyle: 'italic' }}>{line}</span>];
  }
  if (trimmed.startsWith('#include') || trimmed.startsWith('#define')) {
    return [<span key="pp" style={{ color: CODE_COLORS.preproc }}>{line}</span>];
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
    let color: string = CODE_COLORS.text;
    if (tok.startsWith('//')) color = CODE_COLORS.comment;
    else if (tok.startsWith('"') || tok.startsWith("'")) color = CODE_COLORS.string;
    else if (/^(0x|\d)/.test(tok)) color = CODE_COLORS.number;
    else if (C_KEYWORDS.has(tok)) color = CODE_COLORS.keyword;
    parts.push(<span key={k++} style={{ color }}>{tok}</span>);
    last = match.index + tok.length;
  }
  if (last < line.length) parts.push(line.slice(last));
  return parts.length > 0 ? parts : [' '];
}

export const SyntaxCodeEditor: React.FC<Props> = ({
  lang,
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
  aiPreview,
  aiMarks,
  onClearAiMarks,
}) => {
  const t = makeEB(lang);
  const [viewCurrent, setViewCurrent] = useState(false);
  const [focusPath, setFocusPath] = useState<string | null>(null);
  const [newFileName, setNewFileName] = useState('');
  const [addingFile, setAddingFile] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const overlayRef = useRef<HTMLPreElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);

  const activeFile = files[activeFileIndex] ?? files[0];
  const content = activeFile?.content ?? '';
  const lines = useMemo(() => content.split('\n'), [content]);

  // ── AI proposal / applied-change overlays ──
  const pathOf = (name: string) => `${boardId}/${name}`;
  const pending = aiPreview ?? [];
  const pendingNew = pending.filter((c) => c.kind === 'created' && c.path.startsWith(`${boardId}/`) && !files.some((f) => pathOf(f.name) === c.path));
  const focused = focusPath ? pending.find((c) => c.path === focusPath) : undefined;
  const activePending = focused ?? (activeFile ? pending.find((c) => c.path === pathOf(activeFile.name)) : undefined);
  const showDiff = Boolean(activePending) && !viewCurrent;
  const diffLines = useMemo(() => (showDiff && activePending ? fullDiff(activePending.before, activePending.after) : []), [showDiff, activePending]);
  const marks = new Set(activeFile ? aiMarks?.[pathOf(activeFile.name)] ?? [] : []);

  const estimatedBytes = useMemo(() => Math.max(1240, content.length * 14), [content.length]);
  // A capacity of zero has no percentage: dividing by it produced a real-looking "1.2 KB / 0 KB (99%)" for a board
  // nothing defines, and any board with no flash to speak of would print the same invented number.
  const flashCapacity = boardDef.flashKb * 1024;
  const flashPct = flashCapacity > 0 ? Math.min(99, Math.max(1, Math.round((estimatedBytes / flashCapacity) * 100))) : null;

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
          <div style={{
              width: 144,
              background: 'var(--code-bg)',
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
                <FolderOpen size={12} color="var(--accent-text)" /> {boardId}
              </span>
              <button
                className="btn btn-sm"
                style={{ padding: '2px 5px' }}
                title={t('ceNewSrc')}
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
                  onClick={() => { setFocusPath(null); onSelectFile(idx); }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '5px 7px',
                    borderRadius: 6,
                    cursor: 'pointer',
                    background: idx === activeFileIndex ? 'rgba(232,119,46,0.14)' : 'transparent',
                    color: idx === activeFileIndex ? 'var(--accent-text)' : 'var(--text-main)',
                    fontSize: 11.5,
                    marginBottom: 2,
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 5, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    <FileCode2 size={12} />
                    {f.name}
                    {pending.find((c) => c.path === pathOf(f.name)) && (
                      <span title={`AI proposal: ${pending.find((c) => c.path === pathOf(f.name))!.kind}`} style={{ color: pending.find((c) => c.path === pathOf(f.name))!.kind === 'deleted' ? 'var(--syn-err)' : 'var(--syn-ok)', fontSize: 14, lineHeight: 1 }}>●</span>
                    )}
                    {(aiMarks?.[pathOf(f.name)]?.length ?? 0) > 0 && <span title="Changed by the AI" style={{ color: 'var(--syn-ok)', fontSize: 14, lineHeight: 1 }}>▌</span>}
                  </span>
                  {files.length > 1 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteFile(idx);
                      }}
                      style={{ background: 'transparent', border: 'none', color: CODE_COLORS.comment, padding: 2 }}
                      title="Delete File"
                    >
                      <Trash2 size={11} />
                    </button>
                  )}
                </div>
              ))}
              {pendingNew.map((c) => (
                <div
                  key={c.path}
                  onClick={() => { setFocusPath(c.path); setViewCurrent(false); }}
                  title="New file proposed by the AI — not created yet"
                  style={{ padding: '5px 7px', borderRadius: 6, cursor: 'pointer', border: '1px dashed var(--syn-ok)', color: 'var(--syn-ok)', fontSize: 11.5, marginBottom: 2, display: 'flex', gap: 5, alignItems: 'center' }}
                >
                  <FilePlus size={12} /> {c.path.slice(boardId.length + 1)}
                </div>
              ))}
              {languageMode === 'espidf' && !files.some((f) => f.name === 'CMakeLists.txt') && (
                <button
                  className="btn btn-sm"
                  style={{ width: '100%', marginTop: 6, fontSize: 11 }}
                  onClick={() =>
                    onCreateFile(
                      'CMakeLists.txt',
                      'idf_component_register(SRCS "main.c"\n                    INCLUDE_DIRS ".")\n'
                    )
                  }
                >
                  {t('ceAddCmake')}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Code Area with Line Numbers & Syntax Highlighting */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, background: 'var(--code-bg-alt)' }}>
          <div style={{
              padding: '4px 8px',
              background: 'var(--code-bg-alt)',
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
                title={explorerOpen ? t('ceHide') : t('ceShow')}
              >
                {explorerOpen ? <ChevronLeft size={12} /> : <ChevronRight size={12} />}
              </button>
              <span className="mono" style={{ fontSize: 11.5, fontWeight: 600 }}>
                {focused ? focused.path.slice(boardId.length + 1) : activeFile?.name ?? 'main.c'}
              </span>
              {!boardDef.unresolved && <span className="chip">{languageMode.toUpperCase()}</span>}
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
                <Download size={11} /> {t('ceSaveFile')}
              </button>
            )}
          </div>

          {activePending && (
            <div style={{ padding: '4px 10px', background: 'rgba(232,119,46,0.14)', borderBottom: '1px solid var(--accent)', fontSize: 11.5, display: 'flex', alignItems: 'center', gap: 10 }}>
              <b>AI proposal ({activePending.kind})</b>
              <span style={{ color: 'var(--syn-ok)' }}>+{diffLines.filter((l) => l.t === 'add').length || (showDiff ? 0 : '')}</span>
              <span style={{ color: 'var(--syn-err)' }}>−{diffLines.filter((l) => l.t === 'del').length || (showDiff ? 0 : '')}</span>
              <span style={{ color: 'var(--text-muted)' }}>not applied yet — Apply it in the AI panel</span>
              {!focused && (
                <button className="btn btn-sm" style={{ marginLeft: 'auto' }} onClick={() => setViewCurrent((v) => !v)}>{viewCurrent ? 'Show diff' : 'Show current file'}</button>
              )}
            </div>
          )}
          {!activePending && marks.size > 0 && (
            <div style={{ padding: '3px 10px', background: 'rgba(34,197,94,0.10)', borderBottom: '1px solid rgba(34,197,94,0.4)', fontSize: 11.5, display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ color: 'var(--syn-ok)' }}>▌ {marks.size} line{marks.size === 1 ? '' : 's'} changed by the AI</span>
              <span style={{ color: 'var(--text-muted)' }}>highlight clears when you edit this file</span>
              {onClearAiMarks && <button className="btn btn-sm" style={{ marginLeft: 'auto' }} onClick={onClearAiMarks}>Clear highlight</button>}
            </div>
          )}

          {showDiff && (
            <div className="mono" style={{ flex: 1, overflow: 'auto', fontSize: 12.5, lineHeight: '20px', padding: '8px 0' }}>
              {(() => {
                let oldNo = 0, newNo = 0;
                return diffLines.map((l, i) => {
                  if (l.t !== 'add') oldNo++;
                  if (l.t !== 'del') newNo++;
                  return (
                    <div
                      key={i}
                      style={{
                        display: 'flex',
                        whiteSpace: 'pre',
                        background: l.t === 'add' ? 'rgba(34,197,94,0.16)' : l.t === 'del' ? 'rgba(239,68,68,0.16)' : 'transparent',
                        borderLeft: `3px solid ${l.t === 'add' ? '#22c55e' : l.t === 'del' ? '#ef4444' : 'transparent'}`,
                      }}
                    >
                      <span style={{ width: 34, textAlign: 'right', color: CODE_COLORS.gutter, userSelect: 'none', paddingRight: 6 }}>{l.t === 'add' ? '' : oldNo}</span>
                      <span style={{ width: 34, textAlign: 'right', color: CODE_COLORS.gutter, userSelect: 'none', paddingRight: 8 }}>{l.t === 'del' ? '' : newNo}</span>
                      <span style={{ width: 14, color: l.t === 'add' ? 'var(--syn-ok)' : l.t === 'del' ? 'var(--syn-err)' : 'transparent', userSelect: 'none' }}>{l.t === 'add' ? '+' : l.t === 'del' ? '−' : ' '}</span>
                      <span style={{ textDecoration: l.t === 'del' ? 'line-through' : undefined, opacity: l.t === 'del' ? 0.8 : 1 }}>{highlightLine(l.text)}</span>
                    </div>
                  );
                });
              })()}
            </div>
          )}

          <div dir="ltr" style={{ flex: 1, display: showDiff ? 'none' : 'flex', position: 'relative', minHeight: 0, overflow: 'hidden' }}>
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
                color: CODE_COLORS.gutter,
                background: 'var(--code-bg-alt)',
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
                    color: activeDebugLine === idx + 1 ? 'var(--syn-warn)' : marks.has(idx + 1) ? 'var(--syn-ok)' : CODE_COLORS.gutter,
                    fontWeight: activeDebugLine === idx + 1 || marks.has(idx + 1) ? 700 : 400,
                    borderRight: marks.has(idx + 1) ? '3px solid #22c55e' : undefined,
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
                        activeDebugLine === idx + 1 ? 'var(--code-line)' : marks.has(idx + 1) ? 'rgba(34,197,94,0.14)' : 'transparent',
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
      <div style={{
          padding: '5px 10px',
          borderTop: '1px solid var(--border)',
          background: 'var(--code-bg)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: 11,
          color: 'var(--text-muted)',
        }}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: 5, color: boardDef.unresolved ? 'var(--syn-warn, #d97706)' : 'var(--syn-ok)' }}>
          <CheckCircle2 size={12} />
          {boardDef.unresolved
            ? `Board not found (${boardDef.shortName}): nothing runs on it`
            : `Ready (${boardDef.shortName} · ${languageMode.toUpperCase()})`}
        </span>
        <span>
          {flashPct === null
            ? `${t('ceFlash')} cannot be computed`
            : `${t('ceFlash')} ${(estimatedBytes / 1024).toFixed(1)} KB / ${boardDef.flashKb} KB (${flashPct}%)`}
        </span>
      </div>
    </div>
  );
};
