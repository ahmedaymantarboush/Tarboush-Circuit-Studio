import React, { useEffect, useState } from 'react';

export type EmuLevel = 'emulated' | 'experimental' | 'interpreted';
const CLS: Record<EmuLevel, string> = { emulated: 'chip chip-green', interpreted: 'chip chip-amber', experimental: 'chip chip-red' };

/** What the simulator is really doing for a board, in words an ordinary user can read. */
export const EMU_TEXT: Record<'EN' | 'AR', Record<EmuLevel, { label: string; tip: string }>> = {
  EN: {
    emulated: { label: 'Real chip', tip: "The chip's real machine code is run, instruction by instruction. What you see is what the real chip would do (timing is simulated, not measured on hardware)." },
    interpreted: { label: 'Simplified', tip: 'Your source code is read by a simple interpreter. It is not the real machine, so timing, memory and low-level details can differ from a real board.' },
    experimental: { label: 'Limited', tip: 'Only a few machine instructions work here. Most real firmware will not run correctly.' },
  },
  AR: {
    emulated: { label: 'الشريحة الحقيقية', tip: 'بيشغّل كود الشريحة الحقيقي تعليمة تعليمة. اللي بتشوفه هو اللي الشريحة الحقيقية هتعمله (التوقيت محاكاة مش مقاس على جهاز حقيقي).' },
    interpreted: { label: 'مبسّط', tip: 'الكود بتاعك بيتقرا بمفسّر بسيط. ده مش الجهاز الحقيقي، فالتوقيت والذاكرة والتفاصيل الدقيقة ممكن تفرق عن لوحة حقيقية.' },
    experimental: { label: 'محدود', tip: 'تعليمات قليلة بس هي اللي شغالة هنا. أغلب البرامج الحقيقية مش هتشتغل صح.' },
  },
};

interface Props { getLevel: () => EmuLevel | null | undefined; lang?: string }

/** Always-visible label of how the active board is simulated. Re-reads every second because a reset replaces the engine. */
export const EmulationBadge: React.FC<Props> = ({ getLevel, lang }) => {
  const [level, setLevel] = useState<EmuLevel | null>(() => getLevel() ?? null);
  useEffect(() => {
    const read = () => setLevel(getLevel() ?? null);
    read();
    const id = window.setInterval(read, 1000);
    return () => window.clearInterval(id);
  }, [getLevel]);
  if (!level) return null;
  const x = EMU_TEXT[lang === 'AR' ? 'AR' : 'EN'][level];
  return <span role="status" data-emulation={level} className={CLS[level]} title={x.tip} style={{ whiteSpace: 'nowrap' }}>{x.label}</span>;
};
