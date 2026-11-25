/**
 * Plain-language names for the editor toolbar. Technical names stay in tooltips and docs.
 * Rule: short (<= 22 chars), no jargon a first-time user would not know.
 */
export const PLAIN_LABELS = {
  check: 'Check code',
  checkCircuit: 'Check circuit',
  addPart: 'Add part',
  addBoard: 'Add board',
  loadFirmware: 'Load firmware',
  libraries: 'Libraries',
  espSettings: 'ESP settings',
  buildPart: 'Build a part',
  buildChip: 'Build a chip',
  datasheets: 'Datasheets',
  sendToBoard: 'Send to real board',
  aiHelp: 'AI help',
  undo: 'Undo',
  redo: 'Redo',
} as const;
