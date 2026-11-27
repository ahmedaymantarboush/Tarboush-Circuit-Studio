// Modern Standard Arabic number agreement for counted nouns.
// A table string writes a counted noun as {0|one|two|few|many}: argument 0 picks the form.
//   1 -> one ("ملف واحد"), 2 -> two ("ملفان"), 3-10 -> "N few" ("3 ملفات"), 11+ and 0 -> "N many" ("11 ملفًا").
// The number is isolated so it keeps its place inside RTL text.
export const arForm = (n: number, one: string, two: string, few: string, many: string): string =>
  n === 1 ? one : n === 2 ? two : n >= 3 && n <= 10 ? `\u2068${n}\u2069 ${few}` : `\u2068${n}\u2069 ${many}`;

const PLURAL = /\{(\d)\|([^|{}]*)\|([^|{}]*)\|([^|{}]*)\|([^|{}]*)\}/g;
/** Fill every {i|one|two|few|many} in a table string from the argument list. */
export const fillPlural = (s: string, args: ReadonlyArray<string | number | undefined>): string =>
  s.replace(PLURAL, (_m, i, one, two, few, many) => {
    const n = Number(args[Number(i)]);
    return Number.isFinite(n) ? arForm(n, one, two, few, many) : String(args[Number(i)] ?? '');
  });
/** The same string with every plural placeholder reduced to {i}, for comparing placeholders between languages. */
export const plainPlaceholders = (s: string): string => s.replace(PLURAL, '{$1}');
