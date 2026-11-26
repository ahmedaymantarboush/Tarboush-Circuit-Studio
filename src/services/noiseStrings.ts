// Plain words for the noise setting. English is the source; Arabic is everyday wording.
export const NEN = {
  title: 'Realistic noise', close: 'Close',
  switchLabel: 'Add realistic noise to readings',
  what: 'Real sensors and wires are never perfectly steady. With noise on, readings wobble a little, like in real life. With it off, readings are perfectly clean.',
  seed: 'Noise pattern number', seedHelp: 'The same number gives the same wobble every run, so you can repeat a test.',
  notConnected: 'Saved with your project. The simulator does not use it yet, so nothing changes for now.',
  on: 'On', off: 'Off',
} as const;
export type NKey = keyof typeof NEN;
export const NAR: Record<NKey, string> = {
  title: 'ضوضاء واقعية', close: 'إغلاق',
  switchLabel: 'ضيف ضوضاء واقعية على القراءات',
  what: 'الحساسات والأسلاك الحقيقية عمرها ما بتبقى ثابتة تمام. لما الضوضاء تكون شغالة، القراءات بتتأرجح شوية زي الحقيقة. ولما تكون مقفولة، القراءات بتبقى نضيفة تمام.',
  seed: 'رقم نمط الضوضاء', seedHelp: 'نفس الرقم بيدّي نفس التأرجح كل مرة، فتقدر تعيد نفس التجربة.',
  notConnected: 'بتتحفظ مع مشروعك. المحاكي لسه مش بيستخدمها، فمفيش حاجة بتتغيّر دلوقتي.',
  on: 'شغّال', off: 'مقفول',
};
export function makeNT(lang: string | undefined) {
  const table: Record<NKey, string> = lang === 'AR' ? NAR : (NEN as Record<NKey, string>);
  return (k: NKey) => table[k];
}
