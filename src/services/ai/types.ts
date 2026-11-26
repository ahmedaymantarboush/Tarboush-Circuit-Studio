/** Structured protocol between the studio and the model. Flat on purpose: Gemini's response schema has no unions. */

export type FileEditKind =
  | 'replace'
  | 'insert_after'
  | 'insert_before'
  | 'delete'
  | 'append'
  | 'prepend'
  | 'replace_lines'
  | 'splice';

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
  /**
   * WHERE the change starts, in the file contents the model was sent: `line` is 1-based, `column` is the 0-based
   * character index inside that line. Required for `splice`; for find-based edits it disambiguates repeated text.
   */
  line?: number;
  column?: number;
  /** splice: number of characters removed at (line, column) before `text` is inserted. */
  deleteLength?: number;
}

/** What one applied edit actually did, resolved to exact positions in the file as it was before this edit ran. */
export interface EditDetail {
  kind: FileEditKind;
  line: number;
  column: number;
  /** characters removed starting there */
  removed: string;
  /** characters inserted there */
  inserted: string;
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

/** Typed key/value pair (structured replacement for JSON-in-a-string). Exactly one value field is set. */
export interface PropEntry {
  key: string;
  number?: number;
  string?: string;
  boolean?: boolean;
}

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
  /** Component properties as typed entries. */
  props?: PropEntry[];
  /** @deprecated JSON text form; still accepted from older replies / the web-session fallback. */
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
  specs?: Array<{ key: string; value: string }>;
  defaultProps?: PropEntry[];
  /** @deprecated JSON text forms, still accepted. */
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

export type AiProviderId = 'gemini' | 'openai-compat' | 'web-session';

export interface AiSettings {
  /** Which backend answers. Default: gemini. */
  provider?: AiProviderId;
  /** openai-compat: e.g. http://127.0.0.1:11434/v1 (Ollama) or http://127.0.0.1:1234/v1 (LM Studio). */
  baseUrl?: string;
  /** Browser only. On desktop the key lives in the OS keychain and this stays empty. */
  apiKey: string;
  model: string;
  extraInstructions: string;
  temperature: number;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
  /** Display-only text in the UI language, when it differs from `text`. Never sent to the model. */
  display?: string;
  /** Assistant turns: files the model asked to read this turn. */
  filesRead?: string[];
  /** Assistant turns: proposed (not yet applied) operations. */
  operations?: AiOperation[];
  /** Assistant turns: hash of each file as the model read it (see applyOperations). */
  baseHashes?: Record<string, string>;
  /** Set once the user has applied or discarded the proposal. */
  resolution?: 'applied' | 'discarded';
  /** What happened when it was applied, including skipped changes and why. */
  note?: string;
  /** Indexes of proposed operations the user unchecked. */
  deselected?: number[];
  error?: boolean;
}
