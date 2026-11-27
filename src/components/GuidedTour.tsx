import React, { useEffect, useState } from 'react';
import { TOUR_AR as TOUR_EG, TOUR_MSA } from '../services/tourStrings';
import { isAr } from '../services/uiLang';

const TOUR_KEY = 'tcs-guided-tour-seen-v1';

export function hasSeenTour(): boolean {
  try {
    return localStorage.getItem(TOUR_KEY) === '1';
  } catch {
    return false;
  }
}

export function markTourSeen(): void {
  try {
    localStorage.setItem(TOUR_KEY, '1');
  } catch {
    /* private mode: the tour may show again, which is fine */
  }
}

/** Auto-start only on a first visit. */
export function shouldAutoStartTour(): boolean {
  return !hasSeenTour();
}

interface TourStep {
  title: string;
  body: string;
}

export const TOUR_STEPS: TourStep[] = [
  {
    title: 'Welcome to Tarboush Circuit Studio',
    body: 'This is a virtual electronics lab. You build a circuit, write or load code, press Run, and watch it work. Nothing can burn out and nothing is lost if you make a mistake.',
  },
  {
    title: 'Start from an example',
    body: 'Not sure where to begin? Open "Examples" in the top menu, pick a circuit such as a blinking LED, and press Simulate. You can change anything in it.',
  },
  {
    title: 'Add parts',
    body: 'Press "Add part" to put a resistor, LED, button or sensor on the board. Drag a part to move it. Tap a part to rotate it or delete it.',
  },
  {
    title: 'Connect with wires',
    body: 'Tap one pin, then tap a second pin to draw a wire between them. Tap a wire to change its colour or delete it. Zoom with two fingers or the + and - buttons.',
  },
  {
    title: 'Run it',
    body: 'Press "Run". LEDs light up, the screen and serial output update, and voltages show on the wires. Press "Stop" to pause. "Check circuit" looks for common wiring mistakes first.',
  },
  {
    title: 'Made a mistake?',
    body: 'Use "Undo" and "Redo" next to the Run button. Press "Save" to keep your work in this browser. You can open this tour again any time from Help.',
  },
];

interface Props {
  open: boolean;
  onClose: () => void;
  /** UI language code; AR shows the Arabic text and flips the card right-to-left. */
  lang?: string;
}

export const GuidedTour: React.FC<Props> = ({ open, onClose, lang }) => {
  const ar = isAr(lang);
  const TOUR_AR = lang === 'MSA' ? TOUR_MSA : TOUR_EG;
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (open) setStep(0);
  }, [open]);

  const finish = () => {
    markTourSeen();
    onClose();
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        markTourSeen();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  const total = TOUR_STEPS.length;
  const s = ar ? TOUR_AR.steps[step] : TOUR_STEPS[step];
  const last = step === total - 1;

  return (
    <div className="modal-backdrop" style={{ alignItems: 'flex-end', justifyContent: 'center', zIndex: 200 }}>
      <div
        role="dialog"
        dir={ar ? 'rtl' : undefined}
        aria-modal="true"
        aria-labelledby="tour-title"
        className="modal-card"
        style={{ maxWidth: 440, height: 'auto', maxHeight: '80dvh', margin: 12, borderRadius: 14 }}
      >
        <div className="modal-body" style={{ padding: 18 }}>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>
            {ar ? TOUR_AR.step.replace('{0}', String(step + 1)).replace('{1}', String(total)) : `Step ${step + 1} of ${total}`}
          </div>
          <h2 id="tour-title" style={{ fontSize: 17, margin: '0 0 8px' }}>{s.title}</h2>
          <p style={{ fontSize: 14, lineHeight: 1.5, margin: 0, color: 'var(--text-main)' }}>{s.body}</p>
        </div>
        <div style={{ display: 'flex', gap: 8, padding: '10px 14px 14px', justifyContent: 'space-between', alignItems: 'center' }}>
          <button className="btn" onClick={finish}>{ar ? TOUR_AR.skip : 'Skip tour'}</button>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn" disabled={step === 0} onClick={() => setStep((n) => Math.max(0, n - 1))}>{ar ? TOUR_AR.back : 'Back'}</button>
            {last ? (
              <button className="btn btn-primary" onClick={finish}>{ar ? TOUR_AR.done : 'Done'}</button>
            ) : (
              <button className="btn btn-primary" onClick={() => setStep((n) => Math.min(total - 1, n + 1))}>{ar ? TOUR_AR.next : 'Next'}</button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
