import React, { useEffect, useState } from 'react';
import { isAr } from '../services/uiLang';

export type EmuLevel = 'emulated' | 'experimental' | 'interpreted' | 'modeled';
const CLS: Record<EmuLevel, string> = { emulated: 'chip chip-green', interpreted: 'chip chip-amber', experimental: 'chip chip-red', modeled: 'chip chip-amber' };

/** What the simulator is really doing for a board, in words an ordinary user can read. */
export const EMU_TEXT: Record<'EN' | 'AR', Record<EmuLevel, { label: string; tip: string }>> = {
  EN: {
    emulated: { label: 'Real chip', tip: "The chip's real machine code is run, instruction by instruction. What you see is what the real chip would do (timing is simulated, not measured on hardware)." },
    interpreted: { label: 'Simplified', tip: 'Your source code is read by a simple interpreter. It is not the real machine, so timing, memory and low-level details can differ from a real board.' },
    modeled: { label: 'Generic model', tip: 'Machine code runs on an emulator built from public specifications. It is a generic model: timing is simulated, not cycle-exact and not measured on hardware, and some peripherals are missing. This engine has not been checked on a real desktop (Windows, macOS or the packaged app) yet.' },
    experimental: { label: 'Limited', tip: 'Only a few machine instructions work here. Most real firmware will not run correctly.' },
  },
  AR: {
    emulated: { label: 'الشريحة الحقيقية', tip: 'بيشغّل كود الشريحة الحقيقي تعليمة تعليمة. اللي بتشوفه هو اللي الشريحة الحقيقية هتعمله (التوقيت محاكاة مش مقاس على جهاز حقيقي).' },
    interpreted: { label: 'مبسّط', tip: 'الكود بتاعك بيتقرا بمفسّر بسيط. ده مش الجهاز الحقيقي، فالتوقيت والذاكرة والتفاصيل الدقيقة ممكن تفرق عن لوحة حقيقية.' },
    modeled: { label: 'نموذج عام', tip: 'كود الشريحة بيشتغل على محاكي مبني من مواصفات عامة. ده نموذج عام: التوقيت بيتحاكى مش دقيق لكل دورة ومش مقاس على جهاز حقيقي، وبعض الأجزاء الطرفية مش موجودة. المحرك ده لسه متجربش على جهاز حقيقي (ويندوز أو ماك أو التطبيق المتحزم).' },
    experimental: { label: 'محدود', tip: 'تعليمات قليلة بس هي اللي شغالة هنا. أغلب البرامج الحقيقية مش هتشتغل صح.' },
  },
};

export const EMU_MSA: Record<EmuLevel, { label: string; tip: string }> = {
  emulated: { label: 'الشريحة الحقيقية', tip: 'يشغّل كود الشريحة الحقيقي تعليمة تعليمة. ما تراه هو ما ستفعله الشريحة الحقيقية (التوقيت محاكى وليس مقيسًا على جهاز حقيقي).' },
  interpreted: { label: 'مبسّط', tip: 'تتم قراءة الكود الخاص بك بمفسّر بسيط. هذا ليس الجهاز الحقيقي، لذلك قد يختلف التوقيت والذاكرة والتفاصيل الدقيقة عن لوحة حقيقية.' },
  modeled: { label: 'نموذج عام', tip: 'يعمل كود الشريحة على محاكٍ مبني من مواصفات عامة. هذا نموذج عام: التوقيت محاكى وليس دقيقًا لكل دورة وليس مقيسًا على جهاز حقيقي، وبعض الأجزاء الطرفية غير موجودة. لم يُجرَّب هذا المحرك على جهاز حقيقي بعد (ويندوز أو ماك أو التطبيق المُجمَّع).' },
  experimental: { label: 'محدود', tip: 'تعمل هنا تعليمات قليلة فقط. معظم البرامج الحقيقية لن تعمل بشكل صحيح.' },
};

export type EngineKind = 'esp32sim' | 'interpreter' | 'generic-hex' | 'stopped';
export const ENGINE_TEXT: Record<'EN' | 'AR', Record<EngineKind, string>> = {
  EN: { esp32sim: 'esp32sim engine (generic model)', interpreter: 'Source interpreter', 'generic-hex': 'Limited built-in executor', stopped: 'Stopped: no chip ROM' },
  AR: { esp32sim: 'محرك esp32sim (نموذج عام)', interpreter: 'مفسّر الكود', 'generic-hex': 'منفّذ داخلي محدود', stopped: 'متوقف: مفيش ROM للشريحة' },
};

export const ENGINE_TEXT_MSA: Record<EngineKind, string> = { esp32sim: 'محرك esp32sim (نموذج عام)', interpreter: 'مفسّر الكود', 'generic-hex': 'منفّذ داخلي محدود', stopped: 'متوقف: لا توجد ROM للشريحة' };

export const ENGINE_TIP_MSA: Record<EngineKind, string> = {
  esp32sim: 'يشغّل البرنامج الثابت الخاص بك على نموذج ESP32 عام. التوقيت محاكى وليس مقيسًا على لوحة حقيقية.',
  interpreter: 'يقرأ الكود الخاص بك بمفسّر بسيط. هذه ليست الشريحة الحقيقية، لذلك قد تختلف التفاصيل عن لوحة حقيقية.',
  'generic-hex': 'منفّذ داخلي صغير يشغّل تعليمات قليلة فقط. معظم البرامج الحقيقية لن تعمل بشكل صحيح.',
  stopped: 'اللوحة متوقفة: ذاكرة ROM المعتمدة للشريحة غير متوفرة، والبرنامج الثابت لا يعمل.',
};

/** Tooltip of the engine chip: what the engine is, in plain words. The engine's own name follows in brackets. */
export const ENGINE_TIP: Record<'EN' | 'AR', Record<EngineKind, string>> = {
  EN: {
    esp32sim: 'Runs your firmware on a generic ESP32 model. Timing is simulated, not measured on a real board.',
    interpreter: 'Reads your source code with a simple interpreter. It is not the real chip, so details can differ from a real board.',
    'generic-hex': 'A small built-in executor that runs only a few instructions. Most real firmware will not run correctly.',
    stopped: 'The board is stopped: the verified chip ROM is unavailable, so the firmware image does not run.',
  },
  AR: {
    esp32sim: 'بيشغّل الفيرمور بتاعك على نموذج ESP32 عام. التوقيت بيتحاكى مش مقاس على لوحة حقيقية.',
    interpreter: 'بيقرا الكود بتاعك بمفسّر بسيط. ده مش الشريحة الحقيقية، فالتفاصيل ممكن تفرق عن لوحة حقيقية.',
    'generic-hex': 'منفّذ داخلي صغير بيشغّل تعليمات قليلة بس. أغلب البرامج الحقيقية مش هتشتغل صح.',
    stopped: 'اللوحة متوقفة: الـROM المعتمدة بتاعت الشريحة مش متوفرة، فالفيرمور مش بيشتغل.',
  },
};
const engineTip = (lang: string | undefined, e: { kind: EngineKind; name: string }) => {
  if (!isAr(lang)) return `${ENGINE_TIP.EN[e.kind]} (${e.name})`;
  return `${(lang === 'MSA' ? ENGINE_TIP_MSA : ENGINE_TIP.AR)[e.kind]} (\u2066${e.name}\u2069)`; // keep the English name left-to-right
};

interface Props { getLevel: () => EmuLevel | null | undefined; lang?: string; getEngine?: () => { kind: EngineKind; name: string } | null | undefined }

/** Always-visible label of how the active board is simulated. Re-reads every second because a reset replaces the engine. */
export const EmulationBadge: React.FC<Props> = ({ getLevel, lang, getEngine }) => {
  const [level, setLevel] = useState<EmuLevel | null>(() => getLevel() ?? null);
  const [engine, setEngine] = useState<{ kind: EngineKind; name: string } | null>(() => getEngine?.() ?? null);
  useEffect(() => {
    const read = () => {
      setLevel(getLevel() ?? null);
      const e = getEngine?.() ?? null;
      setEngine((prev) => (prev?.kind === e?.kind && prev?.name === e?.name ? prev : e));
    };
    read();
    const id = window.setInterval(read, 1000);
    return () => window.clearInterval(id);
  }, [getLevel, getEngine]);
  if (!level && !engine) return null;
  const x = level ? (lang === 'MSA' ? EMU_MSA : EMU_TEXT[isAr(lang) ? 'AR' : 'EN'])[level] : null;
  const chip = !level || !x ? null : <span role="status" data-emulation={level} className={CLS[level]} title={x.tip} style={{ whiteSpace: 'nowrap' }}>{x.label}</span>;
  if (!engine) return chip;
  return (
    <>
      {chip}
      <span data-engine={engine.kind} className="chip" title={engineTip(lang, engine)} style={{ whiteSpace: 'nowrap' }}>{(lang === 'MSA' ? ENGINE_TEXT_MSA : ENGINE_TEXT[isAr(lang) ? 'AR' : 'EN'])[engine.kind]}</span>
    </>
  );
};
