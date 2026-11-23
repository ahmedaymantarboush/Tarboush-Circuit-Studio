import { COMPONENT_CATEGORIES } from '../../catalog/componentCatalog';
import { MCU_CATALOG } from '../../catalog/mcuCatalog';
import { BEHAVIORS, PACKAGE_STYLES, PIN_TYPES } from './changes';

/**
 * Gemini structured output. Two shapes of the same protocol:
 *  - STRICT: `operations` is a union (anyOf) with one branch per operation type. Required fields are enforced by the
 *    model's decoder itself (write_file CANNOT be emitted without `path` and `content`), and enumerations (behavior, pin
 *    type, board kind, ...) are closed sets. Free-form maps are real structures (`props: [{key, number|string|boolean}]`),
 *    not JSON text inside a string.
 *  - FLAT: one object with every field optional. Used as a fallback for models that reject anyOf.
 */

const str = { type: 'STRING' } as const;
const num = { type: 'NUMBER' } as const;
const bool = { type: 'BOOLEAN' } as const;
const strEnum = (values: readonly string[]) => ({ type: 'STRING', enum: [...values] });

const EDIT_KINDS = ['replace', 'insert_after', 'insert_before', 'delete', 'append', 'prepend', 'replace_lines', 'splice'];
const LANGUAGE_MODES = ['espidf', 'arduino', 'micropython', 'stm32hal', 'avrc', 'hex'];

/** A typed key/value pair. Exactly one of number / string / boolean is set. */
const propEntry = {
  type: 'OBJECT',
  properties: { key: str, number: num, string: str, boolean: bool },
  required: ['key'],
};
const specEntry = { type: 'OBJECT', properties: { key: str, value: str }, required: ['key', 'value'] };
const props = { type: 'ARRAY', items: propEntry };

const edit = {
  type: 'OBJECT',
  properties: {
    kind: strEnum(EDIT_KINDS),
    line: num, column: num, find: str, text: str, deleteLength: num, replaceAll: bool, startLine: num, endLine: num,
  },
  required: ['kind'],
};

const pin = {
  type: 'OBJECT',
  properties: {
    id: str, label: str, side: strEnum(['left', 'right', 'top', 'bottom']), offset: num,
    type: strEnum(PIN_TYPES),
  },
  required: ['id'],
};

const OP_TYPES = [
  'create_file', 'write_file', 'edit_file', 'delete_file', 'move_file', 'copy_file',
  'add_component', 'update_component', 'remove_component', 'add_wire', 'remove_wire',
  'add_board', 'update_board', 'remove_board',
  'create_component_definition', 'update_component_definition', 'delete_component_definition',
] as const;

const definitionFields = () => ({
  name: str, partNumber: str, category: strEnum(COMPONENT_CATEGORIES), description: str,
  packageStyle: strEnum(PACKAGE_STYLES), behavior: strEnum(BEHAVIORS), bodyColor: str, width: num, height: num,
  datasheetUrl: str, specs: { type: 'ARRAY', items: specEntry }, defaultProps: props, i2cAddress: num,
  typicalCurrentMa: num, logicExpression: str, pins: { type: 'ARRAY', items: pin },
});

const boardKinds = () => MCU_CATALOG.map((b) => b.kind);

const variant = (type: (typeof OP_TYPES)[number], fields: Record<string, unknown>, required: string[] = []) => ({
  type: 'OBJECT',
  properties: { type: { type: 'STRING', enum: [type] }, reason: str, ...fields },
  required: ['type', ...required],
});

function strictOperations() {
  return {
    type: 'ARRAY',
    items: {
      anyOf: [
        variant('create_file', { path: str, content: str }, ['path', 'content']),
        variant('write_file', { path: str, content: str }, ['path', 'content']),
        variant('edit_file', { path: str, edits: { type: 'ARRAY', items: edit } }, ['path', 'edits']),
        variant('delete_file', { path: str }, ['path']),
        variant('move_file', { from: str, to: str }, ['from', 'to']),
        variant('copy_file', { from: str, to: str }, ['from', 'to']),
        variant('add_component', { kind: str, id: str, x: num, y: num, rotation: num, label: str, props }, ['kind']),
        variant('update_component', { id: str, x: num, y: num, rotation: num, label: str, props }, ['id']),
        variant('remove_component', { id: str }, ['id']),
        variant('add_wire', { fromNode: str, fromPin: str, toNode: str, toPin: str }, ['fromNode', 'fromPin', 'toNode', 'toPin']),
        variant('remove_wire', { id: str, fromNode: str, fromPin: str, toNode: str, toPin: str }),
        variant('add_board', { boardKind: strEnum(boardKinds()), id: str, x: num, y: num, languageMode: strEnum(LANGUAGE_MODES), serialBaudRate: num, label: str }, ['boardKind']),
        variant('update_board', { id: str, x: num, y: num, languageMode: strEnum(LANGUAGE_MODES), serialBaudRate: num, label: str }, ['id']),
        variant('remove_board', { id: str }, ['id']),
        variant('create_component_definition', { kind: str, ...definitionFields() }, ['kind', 'name', 'behavior', 'pins']),
        variant('update_component_definition', { kind: str, ...definitionFields() }, ['kind']),
        variant('delete_component_definition', { kind: str }, ['kind']),
      ],
    },
  };
}

function flatOperations() {
  return {
    type: 'ARRAY',
    items: {
      type: 'OBJECT',
      properties: {
        type: strEnum(OP_TYPES),
        reason: str, path: str, content: str, from: str, to: str, edits: { type: 'ARRAY', items: edit },
        id: str, kind: str, x: num, y: num, rotation: num, label: str, props,
        fromNode: str, fromPin: str, toNode: str, toPin: str,
        boardKind: strEnum(boardKinds()), languageMode: strEnum(LANGUAGE_MODES), serialBaudRate: num,
        ...definitionFields(),
      },
      required: ['type'],
    },
  };
}

const root = (operations: unknown) => ({
  type: 'OBJECT',
  properties: { message: str, requestFiles: { type: 'ARRAY', items: str }, operations },
  required: ['message'],
});

export const STRICT_RESPONSE_SCHEMA = root(strictOperations());
export const FLAT_RESPONSE_SCHEMA = root(flatOperations());
