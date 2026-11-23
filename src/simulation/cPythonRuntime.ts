import type {
  BoardDefinition,
  CpuDebugSnapshot,
  LanguageMode,
  ProtocolEvent,
  TcsBoard,
} from '../types/circuit';
import type { McuPinDriveState } from './spiceSolver';
import type { BoardMonitor, MemoryRegion, Monitorable, RegisterEntry } from './monitor';

export interface PeripheralBusCallbacks {
  onSerialOut: (text: string) => void;
  onProtocolEvent: (ev: Omit<ProtocolEvent, 'id' | 'timeMs'>) => void;
  readPinVoltage: (pinIdOrGpio: string | number) => number;
  readDistanceCm?: () => number;
  readDht?: () => { tempC: number; humidity: number };
  readNfcUid?: () => string | null;
  onLcdCommand?: (cmd: { type: 'init' | 'clear' | 'cursor' | 'print'; x?: number; y?: number; text?: string }) => void;
  onOledCommand?: (cmd: { type: 'clear' | 'text' | 'rect' | 'pixel' | 'display'; x?: number; y?: number; w?: number; h?: number; text?: string; size?: number }) => void;
  onNeoPixelUpdate?: (pixels: Array<[number, number, number]>) => void;
  onServoAngle?: (gpio: number, angle: number) => void;
  onShiftOut?: (value: number) => void;
  onBuzzerFreq?: (freqHz: number) => void;
}

interface Token {
  type: 'id' | 'num' | 'str' | 'op' | 'punct' | 'eof';
  value: string;
  line: number;
}

type ExprNode =
  | { kind: 'num'; value: number }
  | { kind: 'str'; value: string }
  | { kind: 'id'; name: string }
  | { kind: 'arr'; elements: ExprNode[] }
  | { kind: 'unary'; op: string; arg: ExprNode }
  | { kind: 'postfix'; op: '++' | '--'; arg: ExprNode }
  | { kind: 'bin'; op: string; left: ExprNode; right: ExprNode }
  | { kind: 'assign'; op: string; target: ExprNode; value: ExprNode }
  | { kind: 'call'; callee: ExprNode; args: ExprNode[] }
  | { kind: 'member'; obj: ExprNode; prop: string }
  | { kind: 'index'; obj: ExprNode; idx: ExprNode }
  | { kind: 'ternary'; cond: ExprNode; t: ExprNode; f: ExprNode };

type StmtNode =
  | { kind: 'block'; body: StmtNode[]; line: number }
  | { kind: 'var'; name: string; init?: ExprNode; line: number }
  | { kind: 'expr'; expr: ExprNode; line: number }
  | { kind: 'if'; cond: ExprNode; thenBranch: StmtNode; elseBranch?: StmtNode; line: number }
  | { kind: 'while'; cond: ExprNode; body: StmtNode; line: number }
  | { kind: 'doWhile'; body: StmtNode; cond: ExprNode; line: number }
  | { kind: 'for'; init?: StmtNode; cond?: ExprNode; post?: ExprNode; body: StmtNode; line: number }
  | { kind: 'return'; value?: ExprNode; line: number }
  | { kind: 'break'; line: number }
  | { kind: 'continue'; line: number }
  | { kind: 'fn'; name: string; params: string[]; body: StmtNode[]; line: number };

interface TaskFrame {
  stmts: StmtNode[];
  ip: number;
  scope: Map<string, any>;
  loopKind?: 'while' | 'for' | 'doWhile';
  cond?: ExprNode;
  post?: ExprNode;
  loopPhase?: 'cond' | 'body' | 'post';
}

interface CooperativeTask {
  name: string;
  stack: TaskFrame[];
  sleepUntilMs: number;
  finished: boolean;
  returnValue?: any;
}

class ReturnSignal {
  constructor(public value: any) {}
}
class BreakSignal {}
class ContinueSignal {}
class YieldSleepSignal {
  constructor(public durationMs: number) {}
}

const C_TYPE_KEYWORDS = new Set([
  'void', 'int', 'char', 'float', 'double', 'long', 'short', 'bool', 'boolean', 'byte',
  'uint8_t', 'uint16_t', 'uint32_t', 'int8_t', 'int16_t', 'int32_t', 'size_t',
  'unsigned', 'signed', 'const', 'static', 'volatile', 'extern', 'struct', 'auto',
  'String', 'ledc_timer_config_t', 'ledc_channel_config_t', 'i2c_config_t',
  'gpio_config_t', 'esp_err_t', 'BaseType_t', 'TaskHandle_t', 'QueueHandle_t',
  'Servo', 'LiquidCrystal_I2C', 'LiquidCrystal', 'Adafruit_SSD1306',
  'Adafruit_NeoPixel', 'DHT', 'Adafruit_PN532', 'MPU6050', 'Adafruit_BME280',
]);

function preprocessCCode(raw: string): { code: string; defines: Map<string, string> } {
  const defines = new Map<string, string>();
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const outLines: string[] = [];

  for (let line of lines) {
    // Strip // comments while keeping string literals intact
    let inStr = false;
    let quoteChar = '';
    let stripped = '';
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inStr) {
        stripped += ch;
        if (ch === '\\' && i + 1 < line.length) {
          stripped += line[++i];
        } else if (ch === quoteChar) {
          inStr = false;
        }
      } else {
        if (ch === '"' || ch === "'") {
          inStr = true;
          quoteChar = ch;
          stripped += ch;
        } else if (ch === '/' && line[i + 1] === '/') {
          break;
        } else {
          stripped += ch;
        }
      }
    }
    line = stripped;

    const trimmed = line.trim();
    if (trimmed.startsWith('#define ')) {
      const rest = trimmed.slice(8).trim();
      const fnMatch = /^([A-Za-z_]\w*)\(([^)]*)\)\s+(.+)$/.exec(rest);
      if (fnMatch) {
        // Function-like macro skipped from defines map, handled natively or inline
        outLines.push('');
        continue;
      }
      const valMatch = /^([A-Za-z_]\w*)\s+(.+)$/.exec(rest);
      if (valMatch) {
        defines.set(valMatch[1], valMatch[2].trim());
      } else if (/^[A-Za-z_]\w*$/.test(rest)) {
        defines.set(rest, '1');
      }
      outLines.push('');
      continue;
    }
    if (trimmed.startsWith('#include') || trimmed.startsWith('#pragma') || trimmed.startsWith('#ifdef') || trimmed.startsWith('#ifndef') || trimmed.startsWith('#endif')) {
      outLines.push('');
      continue;
    }
    outLines.push(line);
  }

  let code = outLines.join('\n').replace(/\/\*[\s\S]*?\*\//g, (m) => '\n'.repeat(m.split('\n').length - 1));

  // Apply simple object-like #define substitutions iteratively
  for (let pass = 0; pass < 3; pass++) {
    for (const [k, v] of defines.entries()) {
      const re = new RegExp(`\\b${k}\\b`, 'g');
      code = code.replace(re, v);
    }
  }
  return { code, defines };
}

function tokenizeC(code: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let line = 1;
  const twoCharOps = ['==', '!=', '<=', '>=', '&&', '||', '++', '--', '+=', '-=', '*=', '/=', '%=', '|=', '&=', '^=', '<<', '>>', '->'];

  while (i < code.length) {
    const ch = code[i];
    if (ch === '\n') {
      line++;
      i++;
      continue;
    }
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const q = ch;
      i++;
      let s = '';
      while (i < code.length && code[i] !== q) {
        if (code[i] === '\\' && i + 1 < code.length) {
          const esc = code[++i];
          if (esc === 'n') s += '\n';
          else if (esc === 'r') s += '\r';
          else if (esc === 't') s += '\t';
          else s += esc;
        } else {
          if (code[i] === '\n') line++;
          s += code[i];
        }
        i++;
      }
      i++; // closing quote
      tokens.push({ type: 'str', value: s, line });
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(code[i + 1] ?? ''))) {
      let num = '';
      if (ch === '0' && (code[i + 1] === 'x' || code[i + 1] === 'X')) {
        num = '0x';
        i += 2;
        while (i < code.length && /[0-9a-fA-F]/.test(code[i])) num += code[i++];
      } else if (ch === '0' && (code[i + 1] === 'b' || code[i + 1] === 'B')) {
        num = '0b';
        i += 2;
        while (i < code.length && /[01]/.test(code[i])) num += code[i++];
      } else {
        while (i < code.length && /[0-9.]/.test(code[i])) num += code[i++];
      }
      while (i < code.length && /[uUlLfF]/.test(code[i])) i++; // strip C suffixes
      tokens.push({ type: 'num', value: num, line });
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let id = '';
      while (i < code.length && /[A-Za-z0-9_]/.test(code[i])) id += code[i++];
      tokens.push({ type: 'id', value: id, line });
      continue;
    }
    const two = code.slice(i, i + 2);
    if (twoCharOps.includes(two)) {
      tokens.push({ type: 'op', value: two, line });
      i += 2;
      continue;
    }
    if ('+-*/%&|^~!<>=?:.'.includes(ch)) {
      tokens.push({ type: 'op', value: ch, line });
      i++;
      continue;
    }
    if ('(){}[],;'.includes(ch)) {
      tokens.push({ type: 'punct', value: ch, line });
      i++;
      continue;
    }
    i++;
  }
  tokens.push({ type: 'eof', value: '', line });
  return tokens;
}

class CParser {
  private pos = 0;
  constructor(private tokens: Token[]) {}

  private peek(offset = 0): Token {
    return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)];
  }
  private next(): Token {
    return this.tokens[Math.min(this.pos++, this.tokens.length - 1)];
  }
  private match(val: string): boolean {
    if (this.peek().value === val) {
      this.pos++;
      return true;
    }
    return false;
  }

  private isTypeStart(): boolean {
    const t = this.peek();
    if (t.type !== 'id') return false;
    if (C_TYPE_KEYWORDS.has(t.value)) return true;
    // Heuristic: type_t name ...
    if (t.value.endsWith('_t') && this.peek(1).type === 'id') return true;
    return false;
  }

  private skipTypeQualifiers(): void {
    while (
      this.peek().type === 'id' &&
      (C_TYPE_KEYWORDS.has(this.peek().value) || this.peek().value.endsWith('_t'))
    ) {
      this.next();
    }
    while (this.peek().value === '*' || this.peek().value === '&') this.next();
  }

  parseProgram(): StmtNode[] {
    const stmts: StmtNode[] = [];
    while (this.peek().type !== 'eof') {
      const s = this.parseTopOrStmt();
      if (s) stmts.push(s);
    }
    return stmts;
  }

  private parseTopOrStmt(): StmtNode | null {
    const line = this.peek().line;
    if (this.peek().value === ';') {
      this.next();
      return null;
    }

    // Look ahead for function declaration/definition: <type...> <name>(...) { ... }
    if (this.isTypeStart()) {
      const save = this.pos;
      this.skipTypeQualifiers();
      if (this.peek().type === 'id' && this.peek(1).value === '(') {
        const fnName = this.next().value;
        this.next(); // '('
        const params: string[] = [];
        while (this.peek().value !== ')' && this.peek().type !== 'eof') {
          if (this.peek().value === 'void' && this.peek(1).value === ')') {
            this.next();
            break;
          }
          this.skipTypeQualifiers();
          if (this.peek().type === 'id') {
            params.push(this.next().value);
          }
          if (this.peek().value === '[') {
            while (this.peek().value !== ']' && this.peek().type !== 'eof') this.next();
            this.match(']');
          }
          if (!this.match(',')) break;
        }
        this.match(')');
        if (this.peek().value === '{') {
          const block = this.parseBlock();
          return { kind: 'fn', name: fnName, params, body: block.body, line };
        }
        // Forward prototype; skip ';'
        this.match(';');
        return null;
      }
      this.pos = save;
    }
    return this.parseStmt();
  }

  private parseBlock(): { kind: 'block'; body: StmtNode[]; line: number } {
    const line = this.peek().line;
    this.match('{');
    const body: StmtNode[] = [];
    while (this.peek().value !== '}' && this.peek().type !== 'eof') {
      const s = this.parseStmt();
      if (s) body.push(s);
    }
    this.match('}');
    return { kind: 'block', body, line };
  }

  private parseStmt(): StmtNode | null {
    const t = this.peek();
    const line = t.line;
    if (t.value === ';') {
      this.next();
      return null;
    }
    if (t.value === '{') return this.parseBlock();
    if (t.value === 'if') {
      this.next();
      this.match('(');
      const cond = this.parseExpr();
      this.match(')');
      const thenBranch = this.parseStmt() ?? { kind: 'block', body: [], line };
      let elseBranch: StmtNode | undefined;
      if (this.match('else')) {
        elseBranch = this.parseStmt() ?? { kind: 'block', body: [], line };
      }
      return { kind: 'if', cond, thenBranch, elseBranch, line };
    }
    if (t.value === 'while') {
      this.next();
      this.match('(');
      const cond = this.parseExpr();
      this.match(')');
      const body = this.parseStmt() ?? { kind: 'block', body: [], line };
      return { kind: 'while', cond, body, line };
    }
    if (t.value === 'do') {
      this.next();
      const body = this.parseStmt() ?? { kind: 'block', body: [], line };
      this.match('while');
      this.match('(');
      const cond = this.parseExpr();
      this.match(')');
      this.match(';');
      return { kind: 'doWhile', body, cond, line };
    }
    if (t.value === 'for') {
      this.next();
      this.match('(');
      let init: StmtNode | undefined;
      if (this.peek().value !== ';') {
        if (this.isTypeStart()) {
          init = this.parseVarDecl(false) ?? undefined;
        } else {
          init = { kind: 'expr', expr: this.parseExpr(), line };
          this.match(';');
        }
      } else {
        this.next();
      }
      const cond = this.peek().value !== ';' ? this.parseExpr() : undefined;
      this.match(';');
      const post = this.peek().value !== ')' ? this.parseExpr() : undefined;
      this.match(')');
      const body = this.parseStmt() ?? { kind: 'block', body: [], line };
      return { kind: 'for', init, cond, post, body, line };
    }
    if (t.value === 'return') {
      this.next();
      const value = this.peek().value !== ';' ? this.parseExpr() : undefined;
      this.match(';');
      return { kind: 'return', value, line };
    }
    if (t.value === 'break') {
      this.next();
      this.match(';');
      return { kind: 'break', line };
    }
    if (t.value === 'continue') {
      this.next();
      this.match(';');
      return { kind: 'continue', line };
    }
    if (this.isTypeStart()) {
      return this.parseVarDecl(true);
    }
    const expr = this.parseExpr();
    this.match(';');
    return { kind: 'expr', expr, line };
  }

  private parseVarDecl(consumeMultiple: boolean): StmtNode | null {
    const line = this.peek().line;
    const typeFirst = this.peek().value;
    this.skipTypeQualifiers();
    if (this.peek().type !== 'id') {
      while (this.peek().value !== ';' && this.peek().type !== 'eof') this.next();
      this.match(';');
      return null;
    }
    const name = this.next().value;
    // Skip C array size `[16]`
    if (this.peek().value === '[') {
      while (this.peek().value !== ']' && this.peek().type !== 'eof') this.next();
      this.match(']');
    }
    let init: ExprNode | undefined;
    if (this.match('=')) {
      if (this.peek().value === '{') {
        init = this.parseStructOrArrayInit();
      } else {
        init = this.parseExpr();
      }
    } else if (this.peek().value === '(') {
      // C++ constructor e.g. LiquidCrystal_I2C lcd(0x27, 16, 2);
      this.next();
      const args: ExprNode[] = [];
      while (this.peek().value !== ')' && this.peek().type !== 'eof') {
        args.push(this.parseExpr());
        if (!this.match(',')) break;
      }
      this.match(')');
      init = { kind: 'call', callee: { kind: 'id', name: typeFirst }, args };
    }

    if (consumeMultiple) {
      while (this.match(',')) {
        if (this.peek().type === 'id') this.next();
        if (this.match('=')) this.parseExpr();
      }
    }
    this.match(';');
    return { kind: 'var', name, init, line };
  }

  private parseStructOrArrayInit(): ExprNode {
    this.match('{');
    const elements: ExprNode[] = [];
    const objFields: Array<[string, ExprNode]> = [];
    let isStruct = false;

    while (this.peek().value !== '}' && this.peek().type !== 'eof') {
      if (this.peek().value === '.') {
        isStruct = true;
        this.next(); // '.'
        const field = this.next().value;
        this.match('=');
        const val = this.peek().value === '{' ? this.parseStructOrArrayInit() : this.parseExpr();
        objFields.push([field, val]);
      } else {
        const val = this.peek().value === '{' ? this.parseStructOrArrayInit() : this.parseExpr();
        elements.push(val);
      }
      if (!this.match(',')) break;
    }
    this.match('}');
    if (isStruct) {
      return {
        kind: 'call',
        callee: { kind: 'id', name: '__struct' },
        args: objFields.flatMap(([k, v]) => [{ kind: 'str', value: k }, v]),
      };
    }
    return { kind: 'arr', elements };
  }

  private parseExpr(): ExprNode {
    return this.parseAssign();
  }

  private parseAssign(): ExprNode {
    const left = this.parseTernary();
    const op = this.peek().value;
    if (['=', '+=', '-=', '*=', '/=', '%=', '|=', '&=', '^='].includes(op)) {
      this.next();
      const right = this.parseAssign();
      return { kind: 'assign', op, target: left, value: right };
    }
    return left;
  }

  private parseTernary(): ExprNode {
    const cond = this.parseOr();
    if (this.match('?')) {
      const t = this.parseExpr();
      this.match(':');
      const f = this.parseTernary();
      return { kind: 'ternary', cond, t, f };
    }
    return cond;
  }

  private parseOr(): ExprNode {
    let left = this.parseAnd();
    while (this.match('||')) {
      left = { kind: 'bin', op: '||', left, right: this.parseAnd() };
    }
    return left;
  }

  private parseAnd(): ExprNode {
    let left = this.parseBitOr();
    while (this.match('&&')) {
      left = { kind: 'bin', op: '&&', left, right: this.parseBitOr() };
    }
    return left;
  }

  private parseBitOr(): ExprNode {
    let left = this.parseBitXor();
    while (this.match('|')) {
      left = { kind: 'bin', op: '|', left, right: this.parseBitXor() };
    }
    return left;
  }

  private parseBitXor(): ExprNode {
    let left = this.parseBitAnd();
    while (this.match('^')) {
      left = { kind: 'bin', op: '^', left, right: this.parseBitAnd() };
    }
    return left;
  }

  private parseBitAnd(): ExprNode {
    let left = this.parseEq();
    while (this.match('&')) {
      left = { kind: 'bin', op: '&', left, right: this.parseEq() };
    }
    return left;
  }

  private parseEq(): ExprNode {
    let left = this.parseRel();
    while (this.peek().value === '==' || this.peek().value === '!=') {
      const op = this.next().value;
      left = { kind: 'bin', op, left, right: this.parseRel() };
    }
    return left;
  }

  private parseRel(): ExprNode {
    let left = this.parseShift();
    while (['<', '<=', '>', '>='].includes(this.peek().value)) {
      const op = this.next().value;
      left = { kind: 'bin', op, left, right: this.parseShift() };
    }
    return left;
  }

  private parseShift(): ExprNode {
    let left = this.parseAdd();
    while (this.peek().value === '<<' || this.peek().value === '>>') {
      const op = this.next().value;
      left = { kind: 'bin', op, left, right: this.parseAdd() };
    }
    return left;
  }

  private parseAdd(): ExprNode {
    let left = this.parseMul();
    while (this.peek().value === '+' || this.peek().value === '-') {
      const op = this.next().value;
      left = { kind: 'bin', op, left, right: this.parseMul() };
    }
    return left;
  }

  private parseMul(): ExprNode {
    let left = this.parseUnary();
    while (['*', '/', '%'].includes(this.peek().value)) {
      const op = this.next().value;
      left = { kind: 'bin', op, left, right: this.parseUnary() };
    }
    return left;
  }

  private parseUnary(): ExprNode {
    const v = this.peek().value;
    if (['!', '-', '+', '~', '++', '--', '*', '&'].includes(v)) {
      this.next();
      return { kind: 'unary', op: v, arg: this.parseUnary() };
    }
    // Handle C cast `(int)x`
    if (v === '(' && C_TYPE_KEYWORDS.has(this.peek(1).value) && this.peek(2).value === ')') {
      this.next();
      this.next();
      this.next();
      return this.parseUnary();
    }
    return this.parsePostfix();
  }

  private parsePostfix(): ExprNode {
    let expr = this.parsePrimary();
    while (true) {
      if (this.match('(')) {
        const args: ExprNode[] = [];
        while (this.peek().value !== ')' && this.peek().type !== 'eof') {
          args.push(this.parseExpr());
          if (!this.match(',')) break;
        }
        this.match(')');
        expr = { kind: 'call', callee: expr, args };
      } else if (this.match('.') || this.match('->')) {
        const prop = this.next().value;
        expr = { kind: 'member', obj: expr, prop };
      } else if (this.match('[')) {
        const idx = this.parseExpr();
        this.match(']');
        expr = { kind: 'index', obj: expr, idx };
      } else if (this.peek().value === '++' || this.peek().value === '--') {
        const op = this.next().value as '++' | '--';
        expr = { kind: 'postfix', op, arg: expr };
      } else {
        break;
      }
    }
    return expr;
  }

  private parsePrimary(): ExprNode {
    const t = this.next();
    if (t.type === 'num') {
      let val = 0;
      if (t.value.startsWith('0x') || t.value.startsWith('0X')) val = parseInt(t.value.slice(2), 16);
      else if (t.value.startsWith('0b') || t.value.startsWith('0B')) val = parseInt(t.value.slice(2), 2);
      else val = parseFloat(t.value);
      return { kind: 'num', value: Number.isFinite(val) ? val : 0 };
    }
    if (t.type === 'str') {
      return { kind: 'str', value: t.value };
    }
    if (t.value === '(') {
      const e = this.parseExpr();
      this.match(')');
      return e;
    }
    return { kind: 'id', name: t.value };
  }
}

/**
 * Translate MicroPython subset cleanly into C-like AST or execute statements directly.
 * Converts indented Python into braced statements so the unified cooperative task scheduler runs both!
 */
function transpileMicroPythonToCLike(src: string): string {
  const lines = src.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  const indentStack = [0];

  for (let rawLine of lines) {
    // Remove # comments
    const hashIdx = rawLine.indexOf('#');
    if (hashIdx >= 0) {
      // simple check outside quotes
      const before = rawLine.slice(0, hashIdx);
      const qCount = (before.match(/["']/g) ?? []).length;
      if (qCount % 2 === 0) rawLine = before;
    }
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('import ') || trimmed.startsWith('from ')) continue;

    const indent = rawLine.search(/\S/);
    while (indentStack.length > 1 && indent < indentStack[indentStack.length - 1]) {
      indentStack.pop();
      out.push('}');
    }

    let line = trimmed
      .replace(/\bTrue\b/g, '1')
      .replace(/\bFalse\b/g, '0')
      .replace(/\bNone\b/g, '0')
      .replace(/\band\b/g, '&&')
      .replace(/\bor\b/g, '||')
      .replace(/\bnot\s+/g, '!');

    if (line.startsWith('def ')) {
      const m = /^def\s+([A-Za-z_]\w*)\(([^)]*)\)\s*:$/.exec(line);
      if (m) {
        const params = m[2]
          .split(',')
          .map((p) => p.trim())
          .filter(Boolean)
          .map((p) => `int ${p}`)
          .join(', ');
        out.push(`void ${m[1]}(${params}) {`);
        indentStack.push(indent + 4);
        continue;
      }
    }
    if (line.startsWith('while ') && line.endsWith(':')) {
      out.push(`while (${line.slice(6, -1)}) {`);
      indentStack.push(indent + 4);
      continue;
    }
    if (line.startsWith('if ') && line.endsWith(':')) {
      out.push(`if (${line.slice(3, -1)}) {`);
      indentStack.push(indent + 4);
      continue;
    }
    if (line.startsWith('elif ') && line.endsWith(':')) {
      out.push(`else if (${line.slice(5, -1)}) {`);
      indentStack.push(indent + 4);
      continue;
    }
    if (line === 'else:') {
      out.push(`else {`);
      indentStack.push(indent + 4);
      continue;
    }
    if (line.startsWith('for ') && line.includes(' in range(') && line.endsWith(':')) {
      const m = /^for\s+([A-Za-z_]\w*)\s+in\s+range\(([^)]+)\)\s*:$/.exec(line);
      if (m) {
        const args = m[2].split(',').map((s) => s.trim());
        const start = args.length > 1 ? args[0] : '0';
        const end = args.length > 1 ? args[1] : args[0];
        out.push(`for (int ${m[1]} = ${start}; ${m[1]} < ${end}; ${m[1]}++) {`);
        indentStack.push(indent + 4);
        continue;
      }
    }
    out.push(line + ';');
  }
  while (indentStack.length > 1) {
    indentStack.pop();
    out.push('}');
  }
  return `void app_main(void) {\n${out.join('\n')}\n}\n`;
}

export class SourceFirmwareRuntime implements Partial<Monitorable> {
  private userGlobals = new Set<string>();
  private functions = new Map<string, { params: string[]; body: StmtNode[] }>();
  private globalScope = new Map<string, any>();
  private tasks: CooperativeTask[] = [];
  private pinDrives: Record<string, McuPinDriveState> = {};
  private simTimeMs = 0;
  private cycleCount = 0;
  private currentLine = 1;
  private setupCalled = false;
  private arduinoMode = false;
  private ledcChannels = new Map<number, { gpio: number; duty: number; resolutionBits: number }>();
  private neoPixels: Array<[number, number, number]> = Array.from({ length: 16 }, () => [0, 0, 0]);
  private avrPorts: Record<'A' | 'B' | 'C' | 'D', { ddr: number; port: number }> = {
    A: { ddr: 0, port: 0 },
    B: { ddr: 0, port: 0 },
    C: { ddr: 0, port: 0 },
    D: { ddr: 0, port: 0 },
  };
  private stmOdr: Record<string, number> = { A: 0, B: 0, C: 0, D: 0 };

  constructor(
    private board: TcsBoard,
    private boardDef: BoardDefinition,
    private code: string,
    private languageMode: LanguageMode,
    private callbacks: PeripheralBusCallbacks
  ) {
    this.compileAndBoot();
  }

  private compileAndBoot(): void {
    const raw =
      this.languageMode === 'micropython' ? transpileMicroPythonToCLike(this.code) : this.code;
    const { code } = preprocessCCode(raw);
    const tokens = tokenizeC(code);
    const parser = new CParser(tokens);
    const topLevel = parser.parseProgram();

    this.initBuiltInConstants();

    // Evaluate top-level declarations & collect functions
    for (const stmt of topLevel) {
      if (stmt.kind === 'fn') {
        this.functions.set(stmt.name, { params: stmt.params, body: stmt.body });
      } else if (stmt.kind === 'var') {
        const val = stmt.init ? this.evalExpr(stmt.init, this.globalScope) : 0;
        this.globalScope.set(stmt.name, val);
        this.userGlobals.add(stmt.name);
      }
    }

    // Emit ESP-IDF boot banner if running ESP-IDF on any ESP board
    if (this.languageMode === 'espidf') {
      const cfg = this.board.sdkConfig;
      const target = cfg?.target ?? this.boardDef.shortName.toLowerCase();
      const mhz = cfg?.cpuFreqMhz ?? this.boardDef.clockMhz;
      const flashMb = cfg?.flashSizeMb ?? Math.max(2, Math.round(this.boardDef.flashKb / 1024));
      this.callbacks.onSerialOut(
        `ESP-ROM:${target}-20210327\r\n` +
          `I (0) cpu_start: Pro cpu up @ ${mhz} MHz (${flashMb}MB Flash)\r\n` +
          `I (12) cpu_start: Calling app_main()\r\n`
      );
    }

    if (this.functions.has('app_main')) {
      const fn = this.functions.get('app_main')!;
      this.tasks.push({
        name: 'app_main',
        stack: [{ stmts: fn.body, ip: 0, scope: new Map() }],
        sleepUntilMs: 0,
        finished: false,
      });
    } else if (this.functions.has('setup') || this.functions.has('loop')) {
      this.arduinoMode = true;
      if (this.functions.has('setup')) {
        const fn = this.functions.get('setup')!;
        this.tasks.push({
          name: 'arduino_setup',
          stack: [{ stmts: fn.body, ip: 0, scope: new Map() }],
          sleepUntilMs: 0,
          finished: false,
        });
      } else {
        this.setupCalled = true;
        if (this.functions.has('loop')) {
          const fn = this.functions.get('loop')!;
          this.tasks.push({
            name: 'arduino_loop',
            stack: [{ stmts: fn.body, ip: 0, scope: new Map() }],
            sleepUntilMs: 0,
            finished: false,
          });
        }
      }
    } else if (this.functions.has('main')) {
      const fn = this.functions.get('main')!;
      this.tasks.push({
        name: 'main',
        stack: [{ stmts: fn.body, ip: 0, scope: new Map() }],
        sleepUntilMs: 0,
        finished: false,
      });
    }
  }

  private initBuiltInConstants(): void {
    const g = this.globalScope;
    const constants: Record<string, any> = {
      HIGH: 1,
      LOW: 0,
      OUTPUT: 1,
      INPUT: 0,
      INPUT_PULLUP: 2,
      GPIO_MODE_DISABLE: 0,
      GPIO_MODE_INPUT: 0,
      GPIO_MODE_OUTPUT: 1,
      GPIO_MODE_INPUT_OUTPUT: 1,
      GPIO_PULLUP_ONLY: 2,
      GPIO_PULLDOWN_ONLY: 0,
      GPIO_FLOATING: 0,
      GPIO_PIN_SET: 1,
      GPIO_PIN_RESET: 0,
      LEDC_LOW_SPEED_MODE: 0,
      LEDC_HIGH_SPEED_MODE: 0,
      LEDC_TIMER_0: 0,
      LEDC_TIMER_8_BIT: 8,
      LEDC_TIMER_10_BIT: 10,
      LEDC_TIMER_12_BIT: 12,
      LEDC_CHANNEL_0: 0,
      LEDC_CHANNEL_1: 1,
      LEDC_CHANNEL_2: 2,
      LEDC_CHANNEL_3: 3,
      I2C_NUM_0: 0,
      I2C_NUM_1: 1,
      I2C_MODE_MASTER: 1,
      ADC1_CHANNEL_0: 0,
      ADC1_CHANNEL_1: 1,
      ADC1_CHANNEL_2: 2,
      ADC1_CHANNEL_3: 3,
      ADC_CHANNEL_0: 0,
      ADC_CHANNEL_1: 1,
      ADC_UNIT_1: 1,
      LED_BUILTIN: this.boardDef.builtInLedGpio ?? 13,
      A0: 14,
      A1: 15,
      A2: 16,
      A3: 17,
      A4: 18,
      A5: 19,
      NULL: 0,
      true: 1,
      false: 0,
      GPIOA: { __stmPort: 'A', ODR: 0 },
      GPIOB: { __stmPort: 'B', ODR: 0 },
      GPIOC: { __stmPort: 'C', ODR: 0 },
      GPIOD: { __stmPort: 'D', ODR: 0 },
      huart1: { __uart: 1 },
      huart2: { __uart: 2 },
      Serial: { __serial: 1 },
      Serial1: { __serial: 1 },
      Wire: { __wire: 1 },
      SPI: { __spi: 1 },
      GPIO: { __rpiGpio: 1, OUT: 1, IN: 0, BCM: 11, BOARD: 10, HIGH: 1, LOW: 0 },
      machine: { __machine: 1 },
      time: { __time: 1 },
    };
    for (const [k, v] of Object.entries(constants)) g.set(k, v);
    for (let pin = 0; pin <= 48; pin++) {
      g.set(`GPIO_NUM_${pin}`, pin);
      g.set(`D${pin}`, pin);
      g.set(`GPIO_${pin}`, pin);
      if (pin < 16) g.set(`GPIO_PIN_${pin}`, 1 << pin);
    }
    for (const p of ['A', 'B', 'C', 'D'] as const) {
      g.set(`DDR${p}`, 0);
      g.set(`PORT${p}`, 0);
      g.set(`PIN${p}`, 0);
    }
  }

  public getPinDrives(): Record<string, McuPinDriveState> {
    return this.pinDrives;
  }

  private describe(v: unknown): string {
    if (v === undefined) return 'undefined';
    if (typeof v === 'number') return Number.isInteger(v) ? `${v} (0x${(v >>> 0).toString(16)})` : String(v);
    if (typeof v === 'string') return JSON.stringify(v.length > 60 ? v.slice(0, 60) + '…' : v);
    try {
      const t = JSON.stringify(v);
      return t.length > 80 ? t.slice(0, 80) + '…' : t;
    } catch {
      return String(v);
    }
  }

  /** Source-level runtime: there is no machine memory, so we expose what exists — variables, tasks, GPIO. */
  public getMonitor(): BoardMonitor {
    const variables: BoardMonitor['variables'] = [];
    for (const name of this.userGlobals) variables.push({ scope: 'global', name, value: this.describe(this.globalScope.get(name)) });
    for (const t of this.tasks) {
      const frame = t.stack[t.stack.length - 1];
      for (const f of t.stack) for (const [name, value] of f.scope) {
        if (typeof value === 'function') continue;
        variables.push({ scope: `local · ${t.name}`, name, value: this.describe(value) });
      }
      void frame;
    }
    const gpio: RegisterEntry[] = Object.entries(this.pinDrives).map(([k, d]) => ({
      name: k.split(':').pop() ?? k,
      value: d.pwmDuty > 0 && d.pwmDuty < 1 ? Math.round(d.pwmDuty * 255) : d.digitalHigh ? 1 : 0,
      bits: 8,
      note: `${d.mode}${d.mode === 'pwm' ? ` ${Math.round(d.pwmDuty * 100)}%` : ''}`,
    }));
    const ports: RegisterEntry[] = (['A', 'B', 'C', 'D'] as const).flatMap((p) => [
      { name: `DDR${p}`, value: this.avrPorts[p].ddr, bits: 8 as const },
      { name: `PORT${p}`, value: this.avrPorts[p].port, bits: 8 as const },
    ]);
    const cfg = this.board.sdkConfig;
    const regions: MemoryRegion[] = [];
    const flashKb = cfg ? cfg.flashSizeMb * 1024 : this.boardDef.flashKb;
    if (this.boardDef.family.startsWith('esp')) {
      // Default ESP-IDF partition table (layout only — no emulated contents).
      regions.push(
        { id: 'p-nvs', label: 'nvs (partition)', base: 0x9000, size: 0x6000, readable: false },
        { id: 'p-phy', label: 'phy_init (partition)', base: 0xf000, size: 0x1000, readable: false },
        { id: 'p-app', label: 'factory app (partition)', base: 0x10000, size: 0x100000, readable: false },
      );
    }
    return {
      engine: `${this.languageMode.toUpperCase()} source-level runtime`,
      level: 'interpreted',
      summary: [
        ['Mode', 'Interpreted source — no machine memory/registers. Flash a .hex/.bin for cycle-level state.'],
        ['Uptime', `${Math.round(this.simTimeMs)} ms`],
        ['Executed steps', String(this.cycleCount)],
        ['Current line', String(this.currentLine)],
        ['Flash / RAM', `${flashKb} KB / ${this.boardDef.ramKb} KB (device spec)`],
      ],
      groups: [
        { id: 'gpio', title: 'GPIO state', entries: gpio },
        ...(this.boardDef.family === 'avr8' ? [{ id: 'ports', title: 'AVR port registers (as written by the sketch)', entries: ports }] : []),
        ...(this.ledcChannels.size
          ? [{ id: 'ledc', title: 'LEDC PWM channels', entries: [...this.ledcChannels].map(([ch, v]) => ({ name: `CH${ch}`, value: v.duty, bits: 16, note: `GPIO${v.gpio} · ${v.resolutionBits}-bit` })) }]
          : []),
      ],
      regions,
      variables,
      tasks: this.tasks.map((t) => ({
        name: t.name,
        state: t.finished ? 'finished' : t.sleepUntilMs > this.simTimeMs ? `sleeping ${Math.round(t.sleepUntilMs - this.simTimeMs)} ms` : 'ready',
      })),
    };
  }

  public readMemory(): Uint8Array {
    return new Uint8Array(0);
  }

  public getDebugSnapshot(): CpuDebugSnapshot {
    const active = this.tasks.find((t) => !t.finished);
    return {
      boardId: this.board.id,
      engine: `${this.languageMode.toUpperCase()} Cooperative Kernel`,
      pc: this.currentLine,
      sp: 0x3ffb0000 - this.tasks.length * 1024,
      cycles: this.cycleCount,
      halted: this.tasks.every((t) => t.finished),
      activeLine: this.currentLine,
      currentTask: active?.name ?? 'idle',
      registers: {
        TIME_MS: Math.round(this.simTimeMs),
        TASKS_ACTIVE: this.tasks.filter((t) => !t.finished).length,
        GPIO_OUT_CNT: Object.values(this.pinDrives).filter((p) => p.digitalHigh).length,
      },
    };
  }

  private setGpioState(gpio: number | string, state: McuPinDriveState): void {
    const gNum = typeof gpio === 'number' ? gpio : parseInt(String(gpio).replace(/\D/g, ''), 10);
    // Store under GPIO{n} AND matching pin IDs from board definition
    if (!Number.isNaN(gNum)) {
      this.pinDrives[`${this.board.id}:GPIO${gNum}`] = state;
      for (const p of this.boardDef.pins) {
        if (p.gpioNumber === gNum || p.id === `GPIO${gNum}` || p.id === `D${gNum}` || p.id === `GP${gNum}`) {
          this.pinDrives[`${this.board.id}:${p.id}`] = state;
        }
      }
    } else {
      this.pinDrives[`${this.board.id}:${gpio}`] = state;
    }
  }

  private readGpioDigital(gpio: number): number {
    for (const p of this.boardDef.pins) {
      if (p.gpioNumber === gpio) {
        const v = this.callbacks.readPinVoltage(p.id);
        return v >= 1.65 ? 1 : 0;
      }
    }
    return this.callbacks.readPinVoltage(gpio) >= 1.65 ? 1 : 0;
  }

  private readAnalogRaw(pinOrChan: number): number {
    let v = 0;
    const pMatch = this.boardDef.pins.find((p) => p.gpioNumber === pinOrChan || p.adcChannel === pinOrChan);
    if (pMatch) {
      v = this.callbacks.readPinVoltage(pMatch.id);
    } else {
      v = this.callbacks.readPinVoltage(pinOrChan);
    }
    const maxAdc = this.boardDef.family === 'avr8' ? 1023 : 4095;
    const norm = Math.max(0, Math.min(1, v / Math.max(1, this.boardDef.operatingVoltage)));
    return Math.round(norm * maxAdc);
  }

  /**
   * Advance the simulated firmware by `dtMs` milliseconds.
   */
  public step(dtMs: number): void {
    this.simTimeMs += dtMs;
    const maxOpsPerTick = 4500;

    // Sync AVR bare-metal DDRx/PORTx registers if modified directly in code
    for (const task of this.tasks) {
      if (task.finished) continue;
      if (this.simTimeMs < task.sleepUntilMs) continue;

      let ops = 0;
      try {
        while (!task.finished && ops < maxOpsPerTick) {
          ops++;
          this.cycleCount += 12;
          const done = this.stepTaskOnce(task);
          if (done) {
            if (this.arduinoMode && task.name === 'arduino_setup') {
              this.setupCalled = true;
              task.finished = true;
              if (this.functions.has('loop')) {
                const fn = this.functions.get('loop')!;
                this.tasks.push({
                  name: 'arduino_loop',
                  stack: [{ stmts: fn.body, ip: 0, scope: new Map() }],
                  sleepUntilMs: this.simTimeMs,
                  finished: false,
                });
              }
              break;
            } else if (this.arduinoMode && task.name === 'arduino_loop') {
              // Restart Arduino loop() on next frame
              const fn = this.functions.get('loop')!;
              task.stack = [{ stmts: fn.body, ip: 0, scope: new Map() }];
              task.sleepUntilMs = this.simTimeMs + 1;
              break;
            } else {
              task.finished = true;
            }
          }
        }
      } catch (sig) {
        if (sig instanceof YieldSleepSignal) {
          task.sleepUntilMs = this.simTimeMs + Math.max(1, sig.durationMs);
        } else if (sig instanceof ReturnSignal) {
          task.finished = true;
        }
      }
    }

    // Also update AVR / STM32 bare-metal port registers if mutated in globalScope
    this.syncBareMetalRegisters();
  }

  private syncBareMetalRegisters(): void {
    if (this.boardDef.family === 'avr8') {
      for (const portLetter of ['A', 'B', 'C', 'D'] as const) {
        const ddr = Number(this.globalScope.get(`DDR${portLetter}`) ?? 0);
        const port = Number(this.globalScope.get(`PORT${portLetter}`) ?? 0);
        if (
          ddr !== this.avrPorts[portLetter].ddr ||
          port !== this.avrPorts[portLetter].port
        ) {
          this.avrPorts[portLetter] = { ddr, port };
          for (const pin of this.boardDef.pins) {
            if (pin.avrPort === portLetter && pin.avrBit !== undefined) {
              const mask = 1 << pin.avrBit;
              const isOut = (ddr & mask) !== 0;
              const isHigh = (port & mask) !== 0;
              this.pinDrives[`${this.board.id}:${pin.id}`] = {
                mode: isOut ? 'output' : isHigh ? 'input_pullup' : 'input',
                digitalHigh: isOut && isHigh,
                pwmDuty: isOut && isHigh ? 1 : 0,
              };
            }
          }
        }
      }
    }
  }

  private stepTaskOnce(task: CooperativeTask): boolean {
    if (task.stack.length === 0) return true;
    const frame = task.stack[task.stack.length - 1];

    if (frame.loopKind) {
      if (frame.loopPhase === 'cond') {
        const ok = frame.cond ? Boolean(this.evalExpr(frame.cond, frame.scope)) : true;
        if (!ok) {
          task.stack.pop();
          return task.stack.length === 0;
        }
        frame.loopPhase = 'body';
        frame.ip = 0;
        return false;
      }
      if (frame.loopPhase === 'body') {
        if (frame.ip >= frame.stmts.length) {
          frame.loopPhase = frame.post ? 'post' : 'cond';
          return false;
        }
        const stmt = frame.stmts[frame.ip++];
        try {
          this.execStmt(stmt, frame.scope, task);
        } catch (sig) {
          if (sig instanceof BreakSignal) {
            task.stack.pop();
            return task.stack.length === 0;
          }
          if (sig instanceof ContinueSignal) {
            frame.loopPhase = frame.post ? 'post' : 'cond';
            return false;
          }
          throw sig;
        }
        return false;
      }
      if (frame.loopPhase === 'post') {
        if (frame.post) this.evalExpr(frame.post, frame.scope);
        frame.loopPhase = 'cond';
        return false;
      }
    }

    if (frame.ip >= frame.stmts.length) {
      task.stack.pop();
      return task.stack.length === 0;
    }
    const stmt = frame.stmts[frame.ip++];
    this.execStmt(stmt, frame.scope, task);
    return false;
  }

  private execStmt(stmt: StmtNode, scope: Map<string, any>, task: CooperativeTask): void {
    this.currentLine = stmt.line;
    switch (stmt.kind) {
      case 'block': {
        task.stack.push({ stmts: stmt.body, ip: 0, scope: new Map(scope) });
        return;
      }
      case 'var': {
        const val = stmt.init ? this.evalExpr(stmt.init, scope) : 0;
        scope.set(stmt.name, val);
        return;
      }
      case 'expr': {
        this.evalExpr(stmt.expr, scope);
        return;
      }
      case 'if': {
        if (this.evalExpr(stmt.cond, scope)) {
          const branch = stmt.thenBranch;
          if (branch.kind === 'block') {
            task.stack.push({ stmts: branch.body, ip: 0, scope: new Map(scope) });
          } else {
            this.execStmt(branch, scope, task);
          }
        } else if (stmt.elseBranch) {
          const branch = stmt.elseBranch;
          if (branch.kind === 'block') {
            task.stack.push({ stmts: branch.body, ip: 0, scope: new Map(scope) });
          } else {
            this.execStmt(branch, scope, task);
          }
        }
        return;
      }
      case 'while': {
        const stmts = stmt.body.kind === 'block' ? stmt.body.body : [stmt.body];
        task.stack.push({
          stmts,
          ip: 0,
          scope: new Map(scope),
          loopKind: 'while',
          cond: stmt.cond,
          loopPhase: 'cond',
        });
        return;
      }
      case 'doWhile': {
        const stmts = stmt.body.kind === 'block' ? stmt.body.body : [stmt.body];
        task.stack.push({
          stmts,
          ip: 0,
          scope: new Map(scope),
          loopKind: 'doWhile',
          cond: stmt.cond,
          loopPhase: 'body',
        });
        return;
      }
      case 'for': {
        const forScope = new Map(scope);
        if (stmt.init) {
          if (stmt.init.kind === 'var') {
            forScope.set(stmt.init.name, stmt.init.init ? this.evalExpr(stmt.init.init, forScope) : 0);
          } else if (stmt.init.kind === 'expr') {
            this.evalExpr(stmt.init.expr, forScope);
          }
        }
        const stmts = stmt.body.kind === 'block' ? stmt.body.body : [stmt.body];
        task.stack.push({
          stmts,
          ip: 0,
          scope: forScope,
          loopKind: 'for',
          cond: stmt.cond,
          post: stmt.post,
          loopPhase: 'cond',
        });
        return;
      }
      case 'return': {
        const v = stmt.value ? this.evalExpr(stmt.value, scope) : undefined;
        throw new ReturnSignal(v);
      }
      case 'break':
        throw new BreakSignal();
      case 'continue':
        throw new ContinueSignal();
      default:
        return;
    }
  }

  private lookupVar(name: string, scope: Map<string, any>): any {
    if (scope.has(name)) return scope.get(name);
    if (this.globalScope.has(name)) return this.globalScope.get(name);
    return 0;
  }

  private assignVar(name: string, val: any, scope: Map<string, any>): any {
    if (scope.has(name)) scope.set(name, val);
    else this.globalScope.set(name, val);
    return val;
  }

  private evalExpr(expr: ExprNode, scope: Map<string, any>): any {
    switch (expr.kind) {
      case 'num':
        return expr.value;
      case 'str':
        return expr.value;
      case 'id':
        return this.lookupVar(expr.name, scope);
      case 'arr':
        return expr.elements.map((e) => this.evalExpr(e, scope));
      case 'unary': {
        const v = this.evalExpr(expr.arg, scope);
        if (expr.op === '!') return v ? 0 : 1;
        if (expr.op === '-') return -Number(v);
        if (expr.op === '+') return +Number(v);
        if (expr.op === '~') return ~Number(v);
        if ((expr.op === '++' || expr.op === '--') && expr.arg.kind === 'id') {
          const next = Number(v) + (expr.op === '++' ? 1 : -1);
          return this.assignVar(expr.arg.name, next, scope);
        }
        return v;
      }
      case 'postfix': {
        if (expr.arg.kind === 'id') {
          const old = Number(this.lookupVar(expr.arg.name, scope));
          const next = old + (expr.op === '++' ? 1 : -1);
          this.assignVar(expr.arg.name, next, scope);
          return old;
        }
        return 0;
      }
      case 'bin': {
        if (expr.op === '&&') return this.evalExpr(expr.left, scope) && this.evalExpr(expr.right, scope) ? 1 : 0;
        if (expr.op === '||') return this.evalExpr(expr.left, scope) || this.evalExpr(expr.right, scope) ? 1 : 0;
        const l = this.evalExpr(expr.left, scope);
        const r = this.evalExpr(expr.right, scope);
        switch (expr.op) {
          case '+':
            return typeof l === 'string' || typeof r === 'string' ? String(l) + String(r) : Number(l) + Number(r);
          case '-': return Number(l) - Number(r);
          case '*': return Number(l) * Number(r);
          case '/': return Number(r) === 0 ? 0 : Number(l) / Number(r);
          case '%': return Number(r) === 0 ? 0 : Number(l) % Number(r);
          case '&': return Number(l) & Number(r);
          case '|': return Number(l) | Number(r);
          case '^': return Number(l) ^ Number(r);
          case '<<': return Number(l) << Number(r);
          case '>>': return Number(l) >> Number(r);
          case '==': return l == r ? 1 : 0;
          case '!=': return l != r ? 1 : 0;
          case '<': return l < r ? 1 : 0;
          case '<=': return l <= r ? 1 : 0;
          case '>': return l > r ? 1 : 0;
          case '>=': return l >= r ? 1 : 0;
          default: return 0;
        }
      }
      case 'assign': {
        const rVal = this.evalExpr(expr.value, scope);
        if (expr.target.kind === 'id') {
          const cur = this.lookupVar(expr.target.name, scope);
          const next = applyAssignOp(expr.op, cur, rVal);
          return this.assignVar(expr.target.name, next, scope);
        }
        if (expr.target.kind === 'member') {
          const obj = this.evalExpr(expr.target.obj, scope);
          if (obj && typeof obj === 'object') {
            obj[expr.target.prop] = applyAssignOp(expr.op, obj[expr.target.prop] ?? 0, rVal);
            return obj[expr.target.prop];
          }
        }
        if (expr.target.kind === 'index') {
          const arr = this.evalExpr(expr.target.obj, scope);
          const idx = Number(this.evalExpr(expr.target.idx, scope));
          if (Array.isArray(arr)) {
            arr[idx] = applyAssignOp(expr.op, arr[idx] ?? 0, rVal);
            return arr[idx];
          }
        }
        return rVal;
      }
      case 'ternary':
        return this.evalExpr(expr.cond, scope)
          ? this.evalExpr(expr.t, scope)
          : this.evalExpr(expr.f, scope);
      case 'member': {
        const obj = this.evalExpr(expr.obj, scope);
        if (obj && typeof obj === 'object') return obj[expr.prop] ?? 0;
        return 0;
      }
      case 'index': {
        const obj = this.evalExpr(expr.obj, scope);
        const idx = Number(this.evalExpr(expr.idx, scope));
        return obj?.[idx] ?? 0;
      }
      case 'call':
        return this.evalCall(expr.callee, expr.args, scope);
    }
  }

  private evalCall(callee: ExprNode, argNodes: ExprNode[], scope: Map<string, any>): any {
    const args = argNodes.map((a) => this.evalExpr(a, scope));

    if (callee.kind === 'id') {
      const fnName = callee.name;
      if (fnName === '__struct') {
        const obj: Record<string, any> = {};
        for (let i = 0; i + 1 < args.length; i += 2) {
          obj[String(args[i])] = args[i + 1];
        }
        return obj;
      }
      const res = this.invokeBuiltin(fnName, args);
      if (res !== undefined) return res;

      // User-defined synchronous call (for helper functions without yields)
      const userFn = this.functions.get(fnName);
      if (userFn) {
        const local = new Map<string, any>();
        userFn.params.forEach((p, idx) => local.set(p, args[idx] ?? 0));
        try {
          for (const st of userFn.body) {
            this.execSyncStmt(st, local);
          }
        } catch (sig) {
          if (sig instanceof ReturnSignal) return sig.value;
        }
        return 0;
      }
      return 0;
    }

    if (callee.kind === 'member') {
      const obj = this.evalExpr(callee.obj, scope);
      const method = callee.prop;
      return this.invokeMethod(obj, callee.obj, method, args, scope);
    }
    return 0;
  }

  private execSyncStmt(stmt: StmtNode, scope: Map<string, any>): void {
    switch (stmt.kind) {
      case 'block': {
        const child = new Map(scope);
        for (const s of stmt.body) this.execSyncStmt(s, child);
        return;
      }
      case 'var':
        scope.set(stmt.name, stmt.init ? this.evalExpr(stmt.init, scope) : 0);
        return;
      case 'expr':
        this.evalExpr(stmt.expr, scope);
        return;
      case 'if':
        if (this.evalExpr(stmt.cond, scope)) this.execSyncStmt(stmt.thenBranch, scope);
        else if (stmt.elseBranch) this.execSyncStmt(stmt.elseBranch, scope);
        return;
      case 'return':
        throw new ReturnSignal(stmt.value ? this.evalExpr(stmt.value, scope) : undefined);
      default:
        return;
    }
  }

  private invokeBuiltin(name: string, args: any[]): any {
    switch (name) {
      // ---- ESP-IDF API (available on all ESP MCUs) ----
      case 'gpio_reset_pin':
      case 'gpio_pad_select_gpio':
        return 0;
      case 'gpio_set_direction': {
        const gpio = Number(args[0]);
        const mode = Number(args[1]);
        this.setGpioState(gpio, {
          mode: mode === 1 ? 'output' : 'input',
          digitalHigh: false,
          pwmDuty: 0,
        });
        return 0;
      }
      case 'gpio_set_pull_mode': {
        const gpio = Number(args[0]);
        if (Number(args[1]) === 2) {
          this.setGpioState(gpio, { mode: 'input_pullup', digitalHigh: false, pwmDuty: 0 });
        }
        return 0;
      }
      case 'gpio_config': {
        const cfg = args[0];
        if (cfg && typeof cfg === 'object') {
          const mask = Number(cfg.pin_bit_mask ?? 0);
          const mode = Number(cfg.mode ?? 1);
          for (let g = 0; g < 32; g++) {
            if (mask & (1 << g)) {
              this.setGpioState(g, {
                mode: mode === 1 ? 'output' : 'input',
                digitalHigh: false,
                pwmDuty: 0,
              });
            }
          }
        }
        return 0;
      }
      case 'gpio_set_level': {
        const gpio = Number(args[0]);
        const lvl = Boolean(args[1]);
        this.setGpioState(gpio, { mode: 'output', digitalHigh: lvl, pwmDuty: lvl ? 1 : 0 });
        return 0;
      }
      case 'gpio_get_level':
        return this.readGpioDigital(Number(args[0]));
      case 'pdMS_TO_TICKS':
        return Number(args[0]);
      case 'vTaskDelay':
        throw new YieldSleepSignal(Math.max(1, Number(args[0] ?? 10)));
      case 'xTaskGetTickCount':
        return Math.round(this.simTimeMs);
      case 'esp_timer_get_time':
        return Math.round(this.simTimeMs * 1000);
      case 'esp_random':
        return Math.floor(Math.random() * 0xffffffff);
      case 'ets_delay_us':
        throw new YieldSleepSignal(Math.max(1, Number(args[0] ?? 10) / 1000));
      case 'xTaskCreate':
      case 'xTaskCreatePinnedToCore': {
        // Spawn parallel FreeRTOS task!
        const taskFnNode = args[0];
        const taskName = String(args[1] ?? 'freertos_task');
        // Note: first arg might be evaluated to 0 because functions live in this.functions;
        // find matching function in this.functions if possible
        void taskFnNode;
        for (const [fnName, fn] of this.functions.entries()) {
          if (fnName !== 'app_main' && (fnName === taskName || fnName.includes('task') || fnName.includes('blink'))) {
            if (!this.tasks.some((t) => t.name === fnName)) {
              this.tasks.push({
                name: fnName,
                stack: [{ stmts: fn.body, ip: 0, scope: new Map() }],
                sleepUntilMs: this.simTimeMs,
                finished: false,
              });
              break;
            }
          }
        }
        return 1;
      }
      case 'ESP_LOGI':
      case 'ESP_LOGW':
      case 'ESP_LOGE':
      case 'ESP_LOGD': {
        const level = name.slice(-1);
        const tag = String(args[0] ?? 'ESP');
        const fmt = String(args[1] ?? '');
        const msg = formatPrintf(fmt, args.slice(2));
        this.callbacks.onSerialOut(`${level} (${Math.round(this.simTimeMs)}) ${tag}: ${msg}\r\n`);
        return 0;
      }
      case 'printf': {
        const msg = formatPrintf(String(args[0] ?? ''), args.slice(1));
        this.callbacks.onSerialOut(msg);
        return msg.length;
      }
      case 'ledc_timer_config':
        return 0;
      case 'ledc_channel_config': {
        const ch = args[0];
        if (ch && typeof ch === 'object') {
          this.ledcChannels.set(Number(ch.channel ?? 0), {
            gpio: Number(ch.gpio_num ?? 2),
            duty: Number(ch.duty ?? 0),
            resolutionBits: 8,
          });
        }
        return 0;
      }
      case 'ledc_set_duty': {
        const channel = Number(args[1]);
        const duty = Number(args[2]);
        const entry = this.ledcChannels.get(channel);
        if (entry) entry.duty = duty;
        return 0;
      }
      case 'ledc_update_duty': {
        const channel = Number(args[1]);
        const entry = this.ledcChannels.get(channel);
        if (entry) {
          const norm = Math.max(0, Math.min(1, entry.duty / 255));
          this.setGpioState(entry.gpio, { mode: 'pwm', digitalHigh: norm >= 0.5, pwmDuty: norm });
          this.callbacks.onProtocolEvent({
            bus: 'PWM',
            boardId: this.board.id,
            summary: `LEDC CH${channel} GPIO${entry.gpio} -> ${Math.round(norm * 100)}%`,
            detail: `duty=${entry.duty}/255`,
          });
        }
        return 0;
      }
      case 'adc1_config_width':
      case 'adc1_config_channel_atten':
      case 'adc_oneshot_new_unit':
      case 'adc_oneshot_config_channel':
        return 0;
      case 'adc1_get_raw':
      case 'adc_oneshot_read':
        return this.readAnalogRaw(Number(args[0] ?? 0));
      case 'i2c_param_config':
      case 'i2c_driver_install':
        this.callbacks.onProtocolEvent({
          bus: 'I2C',
          boardId: this.board.id,
          summary: `I2C Master Init (${args[0] ?? 0})`,
          detail: '400 kHz Standard/Fast I2C configured',
        });
        return 0;
      case 'i2c_master_write_to_device':
        this.callbacks.onProtocolEvent({
          bus: 'I2C',
          boardId: this.board.id,
          summary: `I2C Write -> 0x${Number(args[1] ?? 0).toString(16)}`,
          detail: `${args[3] ?? 0} bytes`,
        });
        return 0;
      case 'nvs_flash_init':
      case 'esp_netif_init':
      case 'esp_event_loop_create_default':
        return 0;
      case 'esp_wifi_init':
      case 'esp_wifi_start':
      case 'esp_wifi_connect':
        this.callbacks.onProtocolEvent({
          bus: 'WiFi',
          boardId: this.board.id,
          summary: `ESP Wi-Fi: ${name}`,
          detail: 'Connected to VirtualAP-2.4GHz (192.168.4.12)',
        });
        return 0;

      // ---- Arduino & Shared C++ API ----
      case 'pinMode': {
        const pin = Number(args[0]);
        const mode = Number(args[1]);
        this.setGpioState(pin, {
          mode: mode === 1 ? 'output' : mode === 2 ? 'input_pullup' : 'input',
          digitalHigh: false,
          pwmDuty: 0,
        });
        return 0;
      }
      case 'digitalWrite': {
        const pin = Number(args[0]);
        const val = Boolean(args[1]);
        this.setGpioState(pin, { mode: 'output', digitalHigh: val, pwmDuty: val ? 1 : 0 });
        return 0;
      }
      case 'digitalRead':
        return this.readGpioDigital(Number(args[0]));
      case 'analogRead':
        return this.readAnalogRaw(Number(args[0]));
      case 'analogWrite': {
        const pin = Number(args[0]);
        const duty = Math.max(0, Math.min(1, Number(args[1]) / 255));
        this.setGpioState(pin, { mode: 'pwm', digitalHigh: duty >= 0.5, pwmDuty: duty });
        return 0;
      }
      case 'tone': {
        const pin = Number(args[0]);
        const freq = Number(args[1] ?? 1000);
        this.setGpioState(pin, { mode: 'pwm', digitalHigh: true, pwmDuty: 0.5 });
        this.callbacks.onBuzzerFreq?.(freq);
        return 0;
      }
      case 'noTone': {
        this.setGpioState(Number(args[0]), { mode: 'output', digitalHigh: false, pwmDuty: 0 });
        this.callbacks.onBuzzerFreq?.(0);
        return 0;
      }
      case 'pulseIn': {
        const cm = this.callbacks.readDistanceCm?.() ?? 42;
        return Math.round(cm * 58);
      }
      case 'shiftOut': {
        const val = Number(args[3] ?? 0) & 0xff;
        this.callbacks.onShiftOut?.(val);
        return 0;
      }
      case 'delay':
      case '_delay_ms':
      case 'HAL_Delay':
        throw new YieldSleepSignal(Math.max(1, Number(args[0] ?? 10)));
      case 'delayMicroseconds':
      case '_delay_us':
        throw new YieldSleepSignal(Math.max(1, Number(args[0] ?? 10) / 1000));
      case 'millis':
        return Math.round(this.simTimeMs);
      case 'micros':
        return Math.round(this.simTimeMs * 1000);
      case 'map': {
        const [x, inMin, inMax, outMin, outMax] = args.map(Number);
        if (inMax === inMin) return outMin;
        return ((x - inMin) * (outMax - outMin)) / (inMax - inMin) + outMin;
      }
      case 'constrain': {
        const [x, lo, hi] = args.map(Number);
        return Math.max(lo, Math.min(hi, x));
      }
      case '_BV':
      case 'bit':
        return 1 << Number(args[0]);

      // ---- STM32 HAL API ----
      case 'HAL_Init':
      case 'SystemClock_Config':
      case 'MX_GPIO_Init':
        return 0;
      case 'HAL_GPIO_WritePin': {
        const portObj = args[0];
        const pinMask = Number(args[1]);
        const state = Boolean(args[2]);
        const port = portObj?.__stmPort ?? 'C';
        for (let b = 0; b < 16; b++) {
          if (pinMask & (1 << b)) {
            if (state) this.stmOdr[port] |= 1 << b;
            else this.stmOdr[port] &= ~(1 << b);
            this.setGpioState(`${port}${b}` === 'C13' ? 45 : `${port}${b}`, {
              mode: 'output',
              digitalHigh: state,
              pwmDuty: state ? 1 : 0,
            });
            this.pinDrives[`${this.board.id}:P${port}${b}`] = {
              mode: 'output',
              digitalHigh: state,
              pwmDuty: state ? 1 : 0,
            };
          }
        }
        return 0;
      }
      case 'HAL_GPIO_TogglePin': {
        const portObj = args[0];
        const pinMask = Number(args[1]);
        const port = portObj?.__stmPort ?? 'C';
        for (let b = 0; b < 16; b++) {
          if (pinMask & (1 << b)) {
            this.stmOdr[port] ^= 1 << b;
            const high = (this.stmOdr[port] & (1 << b)) !== 0;
            this.pinDrives[`${this.board.id}:P${port}${b}`] = {
              mode: 'output',
              digitalHigh: high,
              pwmDuty: high ? 1 : 0,
            };
            if (port === 'C' && b === 13) {
              this.setGpioState(45, { mode: 'output', digitalHigh: high, pwmDuty: high ? 1 : 0 });
            }
          }
        }
        return 0;
      }
      case 'HAL_UART_Transmit': {
        const text = String(args[1] ?? '');
        this.callbacks.onSerialOut(text);
        this.callbacks.onProtocolEvent({
          bus: 'UART',
          boardId: this.board.id,
          summary: `HAL_UART_Transmit (${text.trim()})`,
          detail: `${text.length} bytes`,
        });
        return 0;
      }

      // ---- MicroPython builtins ----
      case 'print': {
        this.callbacks.onSerialOut(args.map((a) => String(a)).join(' ') + '\r\n');
        return 0;
      }
      case 'Pin': {
        const gpio = Number(args[0] ?? 2);
        const mode = Number(args[1] ?? 1);
        this.setGpioState(gpio, { mode: mode === 1 ? 'output' : 'input', digitalHigh: false, pwmDuty: 0 });
        return { __pyPin: gpio };
      }
      case 'PWM':
        return { __pyPwm: Number(args[0]?.__pyPin ?? args[0] ?? 2) };
      case 'ADC':
        return { __pyAdc: Number(args[0]?.__pyPin ?? args[0] ?? 0) };
      case 'NeoPixel':
        return { __neopixel: true, count: Number(args[1] ?? 8) };

      // ---- Arduino library constructors ----
      case 'Servo':
        return { __servo: true, pin: -1 };
      case 'LiquidCrystal_I2C':
      case 'LiquidCrystal':
        return { __lcd: true };
      case 'Adafruit_SSD1306':
        return { __oled: true };
      case 'Adafruit_NeoPixel':
        return { __neopixel: true, count: Number(args[0] ?? 8) };
      case 'DHT':
        return { __dht: true };
      case 'Adafruit_PN532':
        return { __pn532: true };
      case 'MPU6050':
        return { __mpu6050: true };
      case 'Adafruit_BME280':
        return { __bme280: true };
      default:
        return undefined;
    }
  }

  private invokeMethod(
    obj: any,
    _objNode: ExprNode,
    method: string,
    args: any[],
    _scope: Map<string, any>
  ): any {
    if (!obj || typeof obj !== 'object') return 0;

    // MicroPython time.sleep / machine.Pin
    if (obj.__time) {
      if (method === 'sleep') throw new YieldSleepSignal(Math.max(1, Number(args[0] ?? 0.5) * 1000));
      if (method === 'sleep_ms') throw new YieldSleepSignal(Math.max(1, Number(args[0] ?? 10)));
      if (method === 'ticks_ms') return Math.round(this.simTimeMs);
    }
    if (obj.__machine) {
      if (method === 'Pin') return this.invokeBuiltin('Pin', args);
      if (method === 'PWM') return this.invokeBuiltin('PWM', args);
      if (method === 'ADC') return this.invokeBuiltin('ADC', args);
    }
    if (obj.__pyPin !== undefined) {
      if (method === 'value') {
        if (args.length === 0) return this.readGpioDigital(obj.__pyPin);
        const hi = Boolean(args[0]);
        this.setGpioState(obj.__pyPin, { mode: 'output', digitalHigh: hi, pwmDuty: hi ? 1 : 0 });
        return 0;
      }
      if (method === 'on' || method === 'high') {
        this.setGpioState(obj.__pyPin, { mode: 'output', digitalHigh: true, pwmDuty: 1 });
      }
      if (method === 'off' || method === 'low') {
        this.setGpioState(obj.__pyPin, { mode: 'output', digitalHigh: false, pwmDuty: 0 });
      }
    }
    if (obj.__pyPwm !== undefined && (method === 'duty_u16' || method === 'duty')) {
      const denom = method === 'duty_u16' ? 65535 : 1023;
      const duty = Math.max(0, Math.min(1, Number(args[0] ?? 0) / denom));
      this.setGpioState(obj.__pyPwm, { mode: 'pwm', digitalHigh: duty >= 0.5, pwmDuty: duty });
    }
    if (obj.__pyAdc !== undefined && (method === 'read_u16' || method === 'read')) {
      return this.readAnalogRaw(obj.__pyAdc);
    }

    // Serial
    if (obj.__serial) {
      if (method === 'print') {
        this.callbacks.onSerialOut(String(args[0] ?? ''));
      } else if (method === 'println') {
        this.callbacks.onSerialOut(String(args[0] ?? '') + '\r\n');
      } else if (method === 'printf') {
        this.callbacks.onSerialOut(formatPrintf(String(args[0] ?? ''), args.slice(1)));
      }
      return 0;
    }

    // Wire (I2C)
    if (obj.__wire) {
      if (method === 'beginTransmission') {
        obj._txAddr = Number(args[0] ?? 0);
      } else if (method === 'endTransmission') {
        this.callbacks.onProtocolEvent({
          bus: 'I2C',
          boardId: this.board.id,
          summary: `Wire TX -> 0x${Number(obj._txAddr ?? 0).toString(16)}`,
          detail: 'ACK received',
        });
      }
      return 0;
    }

    // Servo
    if (obj.__servo) {
      if (method === 'attach') obj.pin = Number(args[0] ?? 9);
      if (method === 'write') {
        const angle = Math.max(0, Math.min(180, Number(args[0] ?? 90)));
        this.setGpioState(obj.pin, { mode: 'pwm', digitalHigh: true, pwmDuty: angle / 180 });
        this.callbacks.onServoAngle?.(obj.pin, angle);
      }
      return 0;
    }

    // LCD
    if (obj.__lcd) {
      if (method === 'init' || method === 'begin') this.callbacks.onLcdCommand?.({ type: 'init' });
      else if (method === 'clear') this.callbacks.onLcdCommand?.({ type: 'clear' });
      else if (method === 'setCursor') this.callbacks.onLcdCommand?.({ type: 'cursor', x: Number(args[0]), y: Number(args[1]) });
      else if (method === 'print') this.callbacks.onLcdCommand?.({ type: 'print', text: String(args[0] ?? '') });
      return 0;
    }

    // OLED SSD1306
    if (obj.__oled) {
      if (method === 'clearDisplay') this.callbacks.onOledCommand?.({ type: 'clear' });
      else if (method === 'setCursor') this.callbacks.onOledCommand?.({ type: 'cursor' as any, x: Number(args[0]), y: Number(args[1]) });
      else if (method === 'print' || method === 'println') {
        this.callbacks.onOledCommand?.({ type: 'text', text: String(args[0] ?? '') + (method === 'println' ? '\n' : '') });
      } else if (method === 'display') this.callbacks.onOledCommand?.({ type: 'display' });
      return 0;
    }

    // NeoPixel
    if (obj.__neopixel) {
      if (method === 'setPixelColor') {
        const idx = Number(args[0] ?? 0);
        if (idx >= 0 && idx < this.neoPixels.length) {
          this.neoPixels[idx] = [Number(args[1] ?? 0), Number(args[2] ?? 0), Number(args[3] ?? 0)];
        }
      } else if (method === 'Color') {
        return [Number(args[0] ?? 0), Number(args[1] ?? 0), Number(args[2] ?? 0)];
      } else if (method === 'show') {
        this.callbacks.onNeoPixelUpdate?.([...this.neoPixels]);
      } else if (method === 'clear') {
        this.neoPixels.fill([0, 0, 0]);
      }
      return 0;
    }

    // DHT / PN532
    if (obj.__dht) {
      const dht = this.callbacks.readDht?.() ?? { tempC: 24.5, humidity: 52 };
      if (method === 'readTemperature') return dht.tempC;
      if (method === 'readHumidity') return dht.humidity;
    }
    if (obj.__pn532) {
      if (method === 'getFirmwareVersion') return 0x32010607;
      if (method === 'readPassiveTargetID') {
        const uid = this.callbacks.readNfcUid?.();
        if (uid) {
          this.callbacks.onProtocolEvent({
            bus: 'NFC',
            boardId: this.board.id,
            summary: `PN532 Tag Read UID: ${uid}`,
            detail: 'ISO14443A 106kbps',
          });
          return 1;
        }
        return 0;
      }
    }
    return 0;
  }
}

function applyAssignOp(op: string, cur: any, val: any): any {
  switch (op) {
    case '=': return val;
    case '+=': return typeof cur === 'string' ? cur + String(val) : Number(cur) + Number(val);
    case '-=': return Number(cur) - Number(val);
    case '*=': return Number(cur) * Number(val);
    case '/=': return Number(val) === 0 ? cur : Number(cur) / Number(val);
    case '%=': return Number(val) === 0 ? cur : Number(cur) % Number(val);
    case '|=': return Number(cur) | Number(val);
    case '&=': return Number(cur) & Number(val);
    case '^=': return Number(cur) ^ Number(val);
    default: return val;
  }
}

function formatPrintf(fmt: string, args: any[]): string {
  let idx = 0;
  return fmt
    .replace(/%[+-]?[0-9.]*[dixXufcs]/g, (spec) => {
      const val = args[idx++];
      if (val === undefined) return spec;
      if (spec.endsWith('x')) return Number(val).toString(16);
      if (spec.endsWith('X')) return Number(val).toString(16).toUpperCase();
      if (spec.endsWith('f')) return Number(val).toFixed(2);
      if (spec.endsWith('d') || spec.endsWith('i') || spec.endsWith('u')) return String(Math.trunc(Number(val)));
      return String(val);
    })
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r');
}
