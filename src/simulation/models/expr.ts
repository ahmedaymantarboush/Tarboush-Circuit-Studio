/**
 * Tiny safe arithmetic evaluator for part files: numbers, identifiers (bound params),
 * + - * / ^, parentheses, and exp/sqrt/pow/abs/min/max/log. No code execution.
 * Used for SPICE brace expressions like {r25*exp(beta*(1/(tempC+273.15)-1/298.15))}.
 */

const FUNCS: Record<string, (...a: number[]) => number> = {
  exp: Math.exp, sqrt: Math.sqrt, abs: Math.abs, log: Math.log,
  pow: Math.pow, min: Math.min, max: Math.max,
};

type Tok = { t: 'num'; v: number } | { t: 'id'; v: string } | { t: 'op'; v: string };

function tokenize(src: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9.]/.test(c)) {
      let j = i;
      while (j < src.length && /[0-9.eE]/.test(src[j])) j++;
      if (/[eE]/.test(src.slice(i, j)) && /[+-]/.test(src[j] ?? '')) j++;
      while (j < src.length && /[0-9]/.test(src[j])) j++;
      const n = Number(src.slice(i, j));
      if (!Number.isFinite(n)) throw new Error(`bad number in "${src}"`);
      toks.push({ t: 'num', v: n }); i = j; continue;
    }
    if (/[a-zA-Z_]/.test(c)) {
      let j = i;
      while (j < src.length && /[a-zA-Z0-9_]/.test(src[j])) j++;
      toks.push({ t: 'id', v: src.slice(i, j) }); i = j; continue;
    }
    if ('+-*/^(),'.includes(c)) { toks.push({ t: 'op', v: c }); i++; continue; }
    throw new Error(`unexpected character "${c}" in expression "${src}"`);
  }
  return toks;
}

export function evalExpr(src: string, vars: Record<string, number>): number {
  const toks = tokenize(src);
  let pos = 0;
  const peek = () => toks[pos];
  const eat = () => toks[pos++];

  function parseExpr(): number {
    let v = parseTerm();
    while (peek()?.t === 'op' && (peek()!.v === '+' || peek()!.v === '-')) {
      const op = eat().v;
      const rhs = parseTerm();
      v = op === '+' ? v + rhs : v - rhs;
    }
    return v;
  }
  function parseTerm(): number {
    let v = parsePow();
    while (peek()?.t === 'op' && (peek()!.v === '*' || peek()!.v === '/')) {
      const op = eat().v;
      const rhs = parsePow();
      v = op === '*' ? v * rhs : v / rhs;
    }
    return v;
  }
  function parsePow(): number {
    const base = parseUnary();
    if (peek()?.t === 'op' && peek()!.v === '^') { eat(); return Math.pow(base, parsePow()); }
    return base;
  }
  function parseUnary(): number {
    if (peek()?.t === 'op' && peek()!.v === '-') { eat(); return -parseUnary(); }
    if (peek()?.t === 'op' && peek()!.v === '+') { eat(); return parseUnary(); }
    return parseAtom();
  }
  function parseAtom(): number {
    const tk = eat();
    if (!tk) throw new Error('unexpected end of expression');
    if (tk.t === 'num') return tk.v;
    if (tk.t === 'op' && tk.v === '(') {
      const v = parseExpr();
      const close = eat();
      if (!close || close.t !== 'op' || close.v !== ')') throw new Error('missing )');
      return v;
    }
    if (tk.t === 'id') {
      if (peek()?.t === 'op' && peek()!.v === '(') {
        eat();
        const args: number[] = [];
        if (!(peek()?.t === 'op' && peek()!.v === ')')) {
          for (;;) {
            args.push(parseExpr());
            if (peek()?.t === 'op' && peek()!.v === ',') { eat(); continue; }
            break;
          }
        }
        const close = eat();
        if (!close || close.t !== 'op' || close.v !== ')') throw new Error('missing )');
        const f = FUNCS[tk.v];
        if (!f) throw new Error(`unknown function "${tk.v}"`);
        return f(...args);
      }
      if (!Object.hasOwn(vars, tk.v)) throw new Error(`unknown parameter "${tk.v}"`);
      return vars[tk.v];
    }
    throw new Error(`unexpected token in expression`);
  }

  const v = parseExpr();
  if (pos !== toks.length) throw new Error('trailing tokens in expression');
  if (!Number.isFinite(v)) throw new Error('expression did not evaluate to a finite number');
  return v;
}

/** SPICE number suffixes: 10k, 4u7 style not supported; plain suffix form only. */
export function parseSpiceNumber(src: string): number {
  const m = /^([0-9]*\.?[0-9]+(?:[eE][+-]?[0-9]+)?)(meg|k|m|u|n|p)?$/i.exec(src.trim());
  if (!m) throw new Error(`bad SPICE number "${src}"`);
  const mult = { meg: 1e6, k: 1e3, m: 1e-3, u: 1e-6, n: 1e-9, p: 1e-12 }[(m[2] ?? '').toLowerCase()] ?? 1;
  return Number(m[1]) * mult;
}
