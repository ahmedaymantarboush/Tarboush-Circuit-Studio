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
  [/\b(?:describe|it|test|suite)(?:\.\w+)*\.(?:skip|skipIf|runIf|todo)\b/, 'a raw describe/it/test skip, skipIf, runIf or todo'],
  [/\bx(?:it|describe|test)\s*\(/, 'xit/xdescribe/xtest'],
  [/\b(?:ctx|context|c|t|task)\.skip\s*\(/, 'a runtime ctx.skip() inside a test'],
  [/\.skip\s*\(/, 'a .skip() call'],
];
// An early return that makes a test pass without testing: `if (!<engine thing>) return;` as a statement in a test body.
const EARLY = /\bif\s*\(\s*!\s*(?:fs\.existsSync\s*\([^;{}]*\)|process\.env\.\w+|[A-Za-z_]\w*(?:Ready|Installed|Available)?)\s*\)\s*\{?\s*return\s*(?:undefined)?\s*;?\s*\}?/;
const ENGINE_WORD = /ESP32SIM|XTENSA|esp32sim|engine|toolchain|wasm|\bok\b|\bhave\w*|\bready\b|\binstalled\b|\bD\b|chrome|rom\b/i;

export function rawSkipProblems(name: string, src: string): string[] {
  if (SPELLERS.test(name)) return [];
  const body = code(src);
  const problems: string[] = [];
  const lines = body.split('\n');
  lines.forEach((l, k) => {
    for (const [re, what] of FORMS) if (re.test(l)) { problems.push(`line ${k + 1}: ${what}`); break; }
  });
  // early returns: look at the statement across a short window, since the return is often on the next line
  for (let k = 0; k < lines.length; k++) {
    const window = lines.slice(k, k + 2).join(' ');
    const m = EARLY.exec(window);
    if (m && lines[k].includes('if') && ENGINE_WORD.test(m[0])) { problems.push(`line ${k + 1}: an early return on a missing engine thing, which passes without testing`); }
  }
  return [...new Set(problems)];
}
