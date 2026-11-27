/**
 * The UI languages. 'AR' is Egyptian Arabic (the original Arabic set), 'MSA' is Modern Standard
 * Arabic (fusha). Both Arabic variants read right to left.
 */
export type UiLang = 'EN' | 'AR' | 'MSA' | 'ES' | 'FR' | 'DE';

const ALL: readonly UiLang[] = ['EN', 'AR', 'MSA', 'ES', 'FR', 'DE'];

/** Reads a saved or unknown value; anything we do not know is English. */
export const parseUiLang = (v: string | null | undefined): UiLang => (ALL as readonly string[]).includes(v ?? '') ? (v as UiLang) : 'EN';

/** True for both Arabic variants (right to left, Arabic text). */
export const isAr = (lang: string | null | undefined): boolean => lang === 'AR' || lang === 'MSA';

/** Value for <html lang>. */
export const htmlLangOf = (lang: string | null | undefined): string => (lang === 'AR' ? 'ar-EG' : lang === 'MSA' ? 'ar' : (lang ?? 'en').toLowerCase());
