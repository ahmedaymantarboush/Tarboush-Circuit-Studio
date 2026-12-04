// The rule behind engineRequired.test.ts: a test file skips only through the helper in engineRequired.ts, so under the gate
// (ESP32SIM_REQUIRED=1) an engine-dependent file cannot pass by not running. This reads source text, so it is a guard against
// the forms a person writes, not a proof about every program: a skip assembled at runtime from strings is not seen.
// Pure: it takes a name and a source and returns one line per problem.

/** The only files that may spell a raw skip: the helper (it is the implementation) and the guard test (its samples are text). */
const SPELLERS = /(^|\/)(helpers\/engineRequired\.ts|engineRequired\.test\.ts|helpers\/skipGuard\.ts)$/;

// Blank out comments and string/template contents so a word in prose or a sample string is not read as code. Keeps line numbers.
function code(src: string): string {
  let out = ''; let i = 0;
  while (i < src.length) {
    const c = src[i]; const n = src[i + 1];
    if (c === '/' && n === '/') { while (i < src.length && src[i] !== '\n') { out += ' '; i++; } continue; }
    if (c === '/' && n === '*') { while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) { out += src[i] === '\n' ? '\n' : ' '; i++; } out += '  '; i += 2; continue; }
    if (c === "'" || c === '"' || c === '`') {
      out += c; i++;
      while (i < src.length && src[i] !== c) { if (src[i] === '\\') { out += '  '; i += 2; continue; } out += src[i] === '\n' ? '\n' : ' '; i++; }
      out += c; i++; continue;
    }
    out += c; i++;
  }
  return out;
}

const FORMS: [RegExp, string][] = [
  [/\b(?:describe|it|test|suite)(?:\s*\.\s*\w+)*\s*\.\s*(?:skip|skipIf|runIf|todo|only)\b/, 'a raw describe/it/test skip, skipIf, runIf, todo or only'],
  [/\b(?:describe|it|test|suite)(?:\s*\.\s*\w+)*\s*\[\s*['"`]\s*(?:skip|skipIf|runIf|todo|only)\s*['"`]\s*\]/, 'bracket access to skip/only'],
  [/\{[^}]*\b(?:skip|skipIf|runIf|only|todo)\b[^}]*\}\s*=\s*(?:describe|it|test|suite)\b/, 'a skip/only destructured from describe/it/test'],
  [/\bx(?:it|describe|test)\s*\(/, 'xit/xdescribe/xtest'],
  [/\b(?:ctx|context|c|t|task)\s*\.\s*skip\s*\(/, 'a runtime ctx.skip() inside a test'],
  [/\.\s*skip\s*\(/, 'a .skip() call'],
];
// An early bare return after a condition: `if (...) return;`, `if (...) { warn(); return; }`, any condition, any spelling of it
// (!x, x === false, x === undefined, a neutral name). Only checked in files that read the engine, the toolchain or the install, where
// it makes a test pass without testing. It is a first layer: the runtime control in engineRequiredRuntime.test.ts is the proof.
export const EARLY_RETURN_PRAGMA = /early-return-ok: \S.{9,}/;
const ENGINE_FILE = /ESP32SIM_DIR|XTENSA_CACHE_DIR|desktop\/vendor\/esp32sim|engines\/esp32sim|esp32sim\.wasm|helpers\/engineRequired/;
const EARLY = /\bif\s*\([^;{}]*\)\s*(?:\{[^{}]*?)?\breturn\s*(?:undefined|void 0)?\s*;/;

export function rawSkipProblems(name: string, src: string): string[] {
  if (SPELLERS.test(name)) return [];
  const body = code(src);
  const problems: string[] = [];
  const lines = body.split('\n'); const raw = src.split('\n');
  lines.forEach((l, k) => {
    for (const [re, what] of FORMS) if (re.test(l)) { problems.push(`line ${k + 1}: ${what}`); break; }
  });
  // bracket access names the method in a string, which `code()` blanked: read it from the raw line
  raw.forEach((l, k) => { if (FORMS[1][0].test(l) && !/^\s*(\/\/|\*)/.test(l)) problems.push(`line ${k + 1}: ${FORMS[1][1]}`); });
  if (ENGINE_FILE.test(src)) {
    for (let k = 0; k < lines.length; k++) {
      if (!/\bif\s*\(/.test(lines[k])) continue;
      if (/early-return-ok: \S.{9,}/.test(raw.slice(k, k + 3).join(' '))) continue; // a stated reason; the guard test pins how many exist
      if (EARLY.test(lines.slice(k, k + 3).join(' '))) problems.push(`line ${k + 1}: an early return after a condition in a file that reads the engine, which passes without testing`);
    }
  }
  return [...new Set(problems)];
}

/**
 * describeAllowedSkip may appear in a test file only as a plain import ({ describeAllowedSkip } with no alias and nothing renamed in
 * that statement) and in the exact form describeAllowedSkip('<id>')( : no flag, no variable, no alias, no spread, no property access.
 * Strings and comments are blanked with the same scanner as the skip forms (a // inside a string does not hide the rest of the line).
 * That scanner does not know regex literals, so the raw source is cross-checked too: every mention on a line that is not a pure
 * comment line must be an import or the exact form. Text scan, first layer only. Returns the problems found.
 */
export function allowedSkipUseProblems(src: string): string[] {
  const problems: string[] = [];
  const IMPORT = /import\b[^;]*?\bfrom\s*(['"])[^'"\n]*\1;?|import\s*(['"])[^'"\n]*\2;?/g;
  const checkImports = (text: string) => {
    for (const m of text.matchAll(IMPORT)) {
      if (!/describeAllowedSkip/.test(m[0])) continue;
      if (!/^import\s*\{[^}]*\}\s*from\b/.test(m[0]) || /\bas\b/.test(m[0]) || /\btype\b/.test(m[0])) problems.push(`an import of describeAllowedSkip with an alias or another binding: ${m[0].replace(/\s+/g, ' ').slice(0, 80)}`);
    }
  };
  const blanked = code(src);
  checkImports(src);
  const noImports = blanked.replace(IMPORT, (m) => m.replace(/[^\n]/g, ' '));
  const all = (noImports.match(/describeAllowedSkip/g) ?? []).length;
  const exact = (noImports.match(/(?<![\w.$])describeAllowedSkip\((['"])\s+\1\)\(/g) ?? []).length;
  if (all !== exact) problems.push(`describeAllowedSkip is used ${all - exact} time(s) other than as describeAllowedSkip('<id>')(`);
  // raw cross-check (regex literals can fool the scanner above)
  const rawNoImports = src.replace(IMPORT, (m) => m.replace(/[^\n]/g, ' '));
  const rawLines = rawNoImports.split('\n').filter((l) => !/^\s*(\/\/|\/\*|\*)/.test(l));
  const rawAll = rawLines.join('\n').match(/describeAllowedSkip/g)?.length ?? 0;
  const rawExact = rawLines.join('\n').match(/(?<![\w.$])describeAllowedSkip\('[A-Za-z0-9_]+'\)\(/g)?.length ?? 0;
  if (rawAll !== rawExact) problems.push(`describeAllowedSkip appears ${rawAll - rawExact} time(s) in the raw source other than as describeAllowedSkip('<id>')( (regex literals can hide it from the scanner)`);
  return problems;
}
