/** Structured protocol between the studio and the model. Flat on purpose: Gemini's response schema has no unions. */

export type FileEditKind =
  | 'replace'
  | 'insert_after'
  | 'insert_before'
  | 'delete'
  | 'append'
  | 'prepend'
  | 'replace_lines';

export interface FileEdit {
  kind: FileEditKind;
  /** replace / insert_* / delete: exact text to locate (must be unique unless replaceAll). */
  find?: string;
  /** replacement / inserted / appended / prepended text. */
  text?: string;
  replaceAll?: boolean;
  /** replace_lines: 1-based inclusive range; empty `text` removes the lines. */
  startLine?: number;
  endLine?: number;
}

export type AiOpType =
  | 'create_file'
  | 'write_file'
  | 'edit_file'
  | 'delete_file'
  | 'move_file'
  | 'copy_file'
  | 'add_component'
  | 'update_component'
  | 'remove_component'
  | 'add_wire'
  | 'remove_wire'
  | 'add_board'
  | 'update_board'
  | 'remove_board'
  | 'create_component_definition'
  | 'update_component_definition'
  | 'delete_component_definition';

export interface AiPin {
  id: string;
  label?: string;
  side?: 'left' | 'right' | 'top' | 'bottom';
  /** px along the side; omitted pins are laid out automatically. */
  offset?: number;
  type?: string;
}

export interface AiOperation {
  type: AiOpType;
  /** Why the model proposes this change (shown to the user). */
  reason?: string;

  // files — paths look like "<boardId>/<file name>"
  path?: string;
  content?: string;
  from?: string;
  to?: string;
  edits?: FileEdit[];

  // components / boards
  id?: string;
  kind?: string;
  x?: number;
  y?: number;
  rotation?: number;
  label?: string;
  /** JSON object text, e.g. {"resistance":330}. */
  propsJson?: string;

  // wires
  fromNode?: string;
  fromPin?: string;
  toNode?: string;
  toPin?: string;

  // component definitions (new custom parts) — "kind" is the new part's kind
  name?: string;
  partNumber?: string;
  category?: string;
  description?: string;
  packageStyle?: string;
  behavior?: string;
  bodyColor?: string;
  width?: number;
  height?: number;
  datasheetUrl?: string;
  pins?: AiPin[];
  specsJson?: string;
  defaultPropsJson?: string;
  i2cAddress?: number;
  typicalCurrentMa?: number;
  logicExpression?: string;

  // boards
  boardKind?: string;
  languageMode?: string;
  serialBaudRate?: number;
}

export interface AiReply {
  /** Markdown-free plain explanation for the user. */
  message: string;
  /** File paths whose full content the model wants before proposing edits. */
  requestFiles?: string[];
  operations?: AiOperation[];
}

export interface AiSettings {
  apiKey: string;
  model: string;
  extraInstructions: string;
  temperature: number;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
  /** Assistant turns: files the model asked to read this turn. */
  filesRead?: string[];
  /** Assistant turns: proposed (not yet applied) operations. */
  operations?: AiOperation[];
  /** Set once the user has applied or discarded the proposal. */
  resolution?: 'applied' | 'discarded';
  error?: boolean;
}
