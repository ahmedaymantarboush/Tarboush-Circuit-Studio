/**
 * A pin picker list: every pin of every board and part on the canvas as a plain list of buttons. Pin dots on the canvas are 18px
 * (12px on a breadboard, 6 screen px at 50% zoom), below the 24 by 24 CSS px target of WCAG 2.2 SC 2.5.8 and too close together
 * for the spacing exception. This list does the same job with targets that meet it: one 28px row per pin, reachable with Tab and
 * Enter, readable by a screen reader, and usable with a finger. Choosing a pin goes through the same wiring path as clicking its
 * dot, so the first pick starts a wire and the second finishes it.
 */
import React, { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type { PinDef } from '../types/circuit';
import { isAr } from '../services/uiLang';
import { PIN_PANEL_Z } from '../canvas/overlayZ';

/** The panel's usual top offset inside the canvas, and the clearance it must leave above the floating bar. */
export const PIN_PANEL_TOP = 56;
export const PIN_PANEL_GAP = 12;
/** Smallest panel worth showing: title, hint, filter and a row or two. Below this the panel scrolls as one column. */
export const PIN_PANEL_MIN = 96;
/** At or above this the filter stays put and only the list scrolls. */
export const PIN_PANEL_COMFORT = 180;

/**
 * Where the panel goes and how tall it may be, from the canvas and the bar as they actually are. Normally the panel's bottom stays
 * PIN_PANEL_GAP above the bar's top edge, so the last row is never under the bar at any width or pointer type; the bar is measured,
 * not assumed, because it changes height with touch targets and with the number of rows it wraps to. On a canvas too short for the
 * usual offset the panel moves up to keep its floor, and on one too short for the floor it takes the whole canvas and paints over the
 * bar, scrolling inside, rather than shrinking to a box with no clickable row in it. The picker has its own close button, so covering
 * the bar while it is open costs nothing.
 */
export function pinPanelBox(containerTop: number, containerBottom: number, barTop: number): { top: number; maxHeight: number } {
  const height = Math.floor(containerBottom - containerTop);
  if (!(height > 0)) return { top: 0, maxHeight: 0 };
  const room = barTop - containerTop - PIN_PANEL_GAP;
  if (room >= PIN_PANEL_MIN) {
    const top = Math.max(0, Math.min(PIN_PANEL_TOP, room - PIN_PANEL_MIN));
    return { top, maxHeight: Math.max(0, Math.floor(room - top)) };
  }
  return { top: 0, maxHeight: height };
}

/** The height alone, for callers that do not place the panel. */
export function pinPanelMaxHeight(containerTop: number, containerBottom: number, barTop: number): number {
  return pinPanelBox(containerTop, containerBottom, barTop).maxHeight;
}

/** The button label for the canvas bar, from the same table as the panel. */
export const pinPickerLabel = (lang?: string): string => (lang === 'MSA' ? MSA : isAr(lang) ? AR : EN).title;
export const pinPickerHint = (lang?: string): string => (lang === 'MSA' ? MSA : isAr(lang) ? AR : EN).hint;

export type PinPickerNode = { id: string; label: string; pins: PinDef[] };

const EN = {
  title: 'Pins',
  hint: 'Every pin as a list, for when the dots are too small to hit.',
  filter: 'Filter pins',
  none: 'No pin matches.',
  close: 'Close',
  from: 'Wiring from {0}',
  empty: 'Nothing on the canvas has a pin yet.',
};
const AR = {
  title: 'الأرجل',
  hint: 'كل رجل في قائمة، عشان النقط بتبقى صغيرة على الضغط.',
  filter: 'دوّر على رجل',
  none: 'مفيش رجل بالاسم ده.',
  close: 'اقفل',
  from: 'بتوصل من {0}',
  empty: 'مفيش حاجة على اللوحة ليها أرجل لسه.',
};
const MSA = {
  title: 'الأطراف',
  hint: 'كل طرف في قائمة، لأن النقاط تصير صغيرة على النقر.',
  filter: 'تصفية الأطراف',
  none: 'لا يوجد طرف بهذا الاسم.',
  close: 'إغلاق',
  from: 'التوصيل من {0}',
  empty: 'لا يوجد عنصر على اللوحة له أطراف بعد.',
};

export const PinPickerPanel: React.FC<{
  nodes: PinPickerNode[];
  lang?: string;
  wiringFrom?: { nodeId: string; pinId: string } | null;
  voltages?: Record<string, number>;
  onPick: (nodeId: string, pin: PinDef) => void;
  onClose: () => void;
  /** The measured box from pinPanelBox; null before the canvas has a layout to measure. */
  box?: { top: number; maxHeight: number } | null;
}> = ({ nodes, lang, wiringFrom, voltages, onPick, onClose, box }) => {
  const [q, setQ] = useState('');
  const ar = isAr(lang);
  const set = lang === 'MSA' ? MSA : ar ? AR : EN;
  // A pin id or label is one Latin token (A4/SDA, D13/SCK, 3.3V): keep the whole string in one left-to-right isolate so the bidi
  // algorithm cannot reorder the parts of it inside right-to-left text.
  const txt = (s: string) => (ar ? `\u2066${s}\u2069` : s);
  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return nodes
      .map((n) => ({
        ...n,
        pins: needle
          ? n.pins.filter((p) => `${n.id} ${n.label} ${p.id} ${p.label}`.toLowerCase().includes(needle))
          : n.pins,
      }))
      .filter((n) => n.pins.length > 0);
  }, [nodes, q]);
  const total = nodes.reduce((a, n) => a + n.pins.length, 0);
  const tight = box !== null && box !== undefined && box.maxHeight < PIN_PANEL_COMFORT;

  return (
    <div
      role="dialog"
      aria-label={set.title}
      data-testid="pin-picker"
      className="pin-picker-panel"
      dir={ar ? 'rtl' : 'ltr'}
      style={{
        position: 'absolute',
        top: box ? box.top : PIN_PANEL_TOP,
        right: 8,
        zIndex: PIN_PANEL_Z,
        width: 290,
        maxWidth: 'calc(100% - 16px)',
        maxHeight: box ? box.maxHeight : undefined,
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        padding: 8,
        // Short of room for the usual layout, the panel scrolls as one column so no row can be painted over the bar.
        overflowY: tight ? 'auto' : 'hidden',
        borderRadius: 10,
        border: '1px solid var(--border-bright)',
        background: 'color-mix(in srgb, var(--bg-panel) 97%, transparent)',
        boxShadow: '0 10px 28px rgba(0,0,0,0.5)',
        pointerEvents: 'auto',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
        <b style={{ fontSize: 12.5, flex: 1 }}>{set.title}</b>
        <button className="btn btn-sm" style={{ minHeight: 28, minWidth: 28 }} onClick={onClose} title={set.close} aria-label={set.close}>
          <X size={13} />
        </button>
      </div>
      <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.35, flexShrink: 0 }}>{set.hint}</div>
      {wiringFrom && (
        <div className="chip chip-amber" style={{ fontSize: 11, padding: '4px 8px', flexShrink: 0 }}>
          {set.from.replace('{0}', txt(`${wiringFrom.nodeId}:${wiringFrom.pinId}`))}
        </div>
      )}
      <input
        className="input"
        style={{ minHeight: 28, fontSize: 12, flexShrink: 0 }}
        placeholder={set.filter}
        aria-label={set.filter}
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <div style={{ overflowY: tight ? 'visible' : 'auto', display: 'flex', flexDirection: 'column', gap: 8, flexShrink: tight ? 0 : 1 }}>
        {total === 0 && <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{set.empty}</div>}
        {total > 0 && groups.length === 0 && <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{set.none}</div>}
        {groups.map((n) => (
          <div key={n.id} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 700 }} title={n.id}>{txt(n.label || n.id)}</div>
            {n.pins.map((p) => {
              const active = wiringFrom?.nodeId === n.id && wiringFrom?.pinId === p.id;
              const v = voltages?.[`${n.id}:${p.id}`];
              return (
                <button
                  key={p.id}
                  type="button"
                  data-pin={`${n.id}:${p.id}`}
                  aria-pressed={active}
                  onClick={() => onPick(n.id, p)}
                  style={{
                    minHeight: 28,
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '4px 8px',
                    fontSize: 11.5,
                    textAlign: 'start',
                    borderRadius: 6,
                    border: `1px solid ${active ? '#f59e0b' : 'var(--border)'}`,
                    background: active ? 'color-mix(in srgb, #f59e0b 18%, transparent)' : 'var(--bg-deep)',
                    color: 'var(--text)',
                    cursor: 'pointer',
                  }}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{txt(p.label)}</span>
                  <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    {txt(p.id)}
                    {v === undefined ? '' : ` · ${v.toFixed(2)}V`}
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
};
