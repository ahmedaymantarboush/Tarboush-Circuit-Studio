export declare function validateCitedLines(data: { entries?: Array<Record<string, unknown>> }, opts: {
  readLine: (file: string, n: number) => string | null;
  readLineAtSha: (sha: string, file: string, n: number) => string | null;
  lineCount: (file: string) => number | null;
  hasCommit: (sha: string) => boolean;
  hasFileAtSha: (sha: string, file: string) => boolean;
}): string[] & { unchecked?: string[]; notCompared?: string[]; bare?: string[]; notCounted?: string[] };
