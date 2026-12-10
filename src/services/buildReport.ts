/**
 * Honest build report. There is no compiler in the browser build, so this checks what can really be checked
 * (firmware present, entry points exist, netlist stats, electrical faults) and says so. It never prints toolchain
 * names that were not run or a flash size it did not measure.
 */
export interface BuildReportBoard {
  id: string;
  name: string;
  family: string;
  languageMode: string;
  flashKb: number;
  ramKb: number;
  files: Array<{ name: string; content: string }>;
  firmwareBinary?: { fileName: string; totalBytes: number; format: string };
}

export interface BuildReportInput {
  projectName: string;
  boards: BuildReportBoard[];
  components: number;
  wires: number;
  faults: Array<{ severity: 'critical' | 'warning' | 'info'; title: string }>;
  now: Date;
}

export interface BuildReport {
  lines: string[];
  errors: number;
  warnings: number;
  ok: boolean;
  summary: string;
}

const ENTRY: Record<string, { re: RegExp; msg: string }[]> = {
  arduino: [
    { re: /\bvoid\s+setup\s*\(/, msg: 'setup() is missing' },
    { re: /\bvoid\s+loop\s*\(/, msg: 'loop() is missing' },
  ],
  espidf: [{ re: /\bapp_main\s*\(/, msg: 'app_main() is missing' }],
  stm32hal: [{ re: /\bmain\s*\(/, msg: 'main() is missing' }],
};

export function buildReport(input: BuildReportInput): BuildReport {
  const lines: string[] = [];
  let errors = 0;
  const warnings = input.faults.filter((f) => f.severity === 'critical' || f.severity === 'warning').length;
  lines.push(`[${input.now.toLocaleTimeString()}] Check started (${input.projectName})`);
  lines.push('No compiler is run here. Source sketches are executed by the built-in interpreter (behavioural model, not compiled machine code).');

  for (const b of input.boards) {
    lines.push(`Board [${b.id}]: ${b.name}, mode: ${b.languageMode}`);
    if (b.languageMode === 'hex') {
      if (!b.firmwareBinary) {
        errors++;
        lines.push('  error: no firmware loaded. Upload a .hex/.bin/.uf2 file for this board.');
      } else {
        const total = b.flashKb * 1024;
        // No percentage against a capacity of zero: Math.max(1, total) used to turn 0 KB into a plausible-looking share.
        const pct = total > 0 ? ` (${((b.firmwareBinary.totalBytes / total) * 100).toFixed(1)}%)` : ' (no flash capacity to fill)';
        lines.push(`  Loaded ${b.firmwareBinary.fileName} (${b.firmwareBinary.format}): ${b.firmwareBinary.totalBytes} / ${total} bytes${pct}`);
      }
      continue;
    }
    const src = b.files.map((f) => f.content).join('\n');
    if (!src.trim()) {
      errors++;
      lines.push('  error: the source is empty.');
      continue;
    }
    for (const rule of ENTRY[b.languageMode] ?? []) {
      if (!rule.re.test(src)) {
        errors++;
        lines.push(`  error: ${rule.msg}.`);
      }
    }
  }

  lines.push(`Netlist: ${input.components} components, ${input.wires} wires.`);
  if (input.boards.length === 0) lines.push('Analog-only project: netlist solved by the built-in solver.');
  for (const f of input.faults) {
    if (f.severity === 'critical' || f.severity === 'warning') lines.push(`  electrical ${f.severity}: ${f.title}`);
  }
  const summary =
    errors === 0
      ? `Source/netlist check passed. Electrical warnings: ${warnings}. Nothing was compiled.`
      : `Check failed: ${errors} error(s).`;
  lines.push(summary);
  return { lines, errors, warnings, ok: errors === 0, summary };
}
