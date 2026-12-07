export declare function validateCitedLines(data: { entries?: Array<Record<string, unknown>> }, opts: {
  readLine: (file: string, n: number) => string | null;
  readLineAtSha: (sha: string, file: string, n: number) => string | null;
  lineCount: (file: string) => number | null;
}): string[] & { unchecked?: string[]; notCompared?: string[] };
