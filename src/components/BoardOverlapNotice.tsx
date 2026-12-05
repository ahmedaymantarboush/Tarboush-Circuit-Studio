/**
 * One line in the canvas when a board card that got wider now covers a part or another board that a saved project placed beside
 * it. The user takes the nudge; nothing moves on its own. The list comes from boardOverlap.ts, so the notice never fires on a
 * project that was already overlapping before the labels widened.
 */
import React, { useState } from 'react';
import { AlertTriangle, ArrowRight, X } from 'lucide-react';
import { isAr } from '../services/uiLang';
import { isolateLatin } from '../services/boardOptionsStrings';
import type { NudgeBlocked, WidthOverlap } from './boardOverlap';

const EN = {
  one: 'One item now sits under a board card that got wider.',
  many: '{0} items now sit under a board card that got wider.',
  nudge: 'Nudge right',
  hide: 'Hide',
  blocked: 'Not moved: {0} would land on {1}.',
};
const AR = {
  one: 'حاجة واحدة بقت تحت كارت بورد بقى أعرض.',
  many: '{0} حاجات بقوا تحت كارت بورد بقى أعرض.',
  nudge: 'حرّكهم يمين',
  hide: 'اقفل',
  blocked: 'مش اتحركوا: {0} كان هينزل فوق {1}.',
};
const MSA = {
  one: 'عنصر واحد أصبح تحت بطاقة لوحة أوسع.',
  many: '{0} عناصر أصبحت تحت بطاقة لوحة أوسع.',
  nudge: 'حرّكها يمينًا',
  hide: 'إخفاء',
  blocked: 'لم تتحرك: {0} كانت ستهبط فوق {1}.',
};

export const BoardOverlapNotice: React.FC<{ overlaps: WidthOverlap[]; blocked?: NudgeBlocked[]; lang?: string; onNudge: () => void }> = ({ overlaps, blocked = [], lang, onNudge }) => {
  // Hidden stays quiet for the overlaps it hid. A different set (a later project load, or a nudge that left something behind)
  // is a new warning, so it shows again.
  const signature = `${overlaps.map((o) => `${o.itemKind}:${o.itemId}:${o.dx}`).join('|')}#${blocked.map((b) => `${b.itemKind}:${b.itemId}:${b.hits.join('+')}`).join('|')}`;
  const [hiddenFor, setHiddenFor] = useState<string | null>(null);
  if (!overlaps.length || hiddenFor === signature) return null;
  const ar = isAr(lang);
  const set = lang === 'MSA' ? MSA : ar ? AR : EN;
  const n = overlaps.length;
  const count = ar ? `\u2068${n}\u2069` : String(n);
  const message = (n === 1 ? set.one : set.many).replace('{0}', count);
  const detail = overlaps.map((o) => `${o.itemId} -> ${o.boardId}`).join(', ');
  // The nudge only moves what has somewhere to go; the rest are named so the user knows what to move by hand.
  const movable = n - blocked.length;
  const blockedLine = blocked.length
    ? set.blocked.replace('{0}', ar ? `\u2068${blocked.map((b) => b.itemId).join(', ')}\u2069` : blocked.map((b) => b.itemId).join(', '))
        .replace('{1}', ar ? `\u2068${[...new Set(blocked.flatMap((b) => b.hits))].join(', ')}\u2069` : [...new Set(blocked.flatMap((b) => b.hits))].join(', '))
    : null;
  return (
    <div
      role="status"
      data-testid="board-width-overlap"
      style={{
        position: 'absolute',
        left: 8,
        bottom: 8,
        zIndex: 21,
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        flexWrap: 'wrap',
        maxWidth: 'min(460px, calc(100% - 16px))',
        padding: '6px 8px',
        borderRadius: 9,
        border: '1px solid #f59e0b',
        background: 'color-mix(in srgb, var(--bg-panel) 96%, transparent)',
        boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
        fontSize: 11.5,
        lineHeight: 1.35,
        color: 'var(--text)',
        pointerEvents: 'auto',
      }}
      title={ar ? isolateLatin(detail) : detail}
    >
      <AlertTriangle size={13} color="#f59e0b" aria-hidden />
      <span style={{ flex: '1 1 160px', minWidth: 120 }}>
        {message}
        {blockedLine && (
          <span data-testid="board-width-overlap-blocked" style={{ display: 'block', color: 'var(--text-muted)' }}>{blockedLine}</span>
        )}
      </span>
      {movable > 0 && (
        <button className="btn btn-sm btn-primary" style={{ minHeight: 28, padding: '4px 9px' }} onClick={onNudge}>
          <ArrowRight size={12} /> {set.nudge}
        </button>
      )}
      <button className="btn btn-sm" style={{ minHeight: 28, width: 28, padding: 0 }} onClick={() => setHiddenFor(signature)} title={set.hide} aria-label={set.hide}>
        <X size={13} />
      </button>
    </div>
  );
};
