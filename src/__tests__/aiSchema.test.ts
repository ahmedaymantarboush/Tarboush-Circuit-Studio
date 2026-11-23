import { describe, expect, it, beforeEach } from 'vitest';
import type { TcsProject } from '../types/circuit';
import { STRICT_RESPONSE_SCHEMA, FLAT_RESPONSE_SCHEMA } from '../services/ai/schema';
import { applyOperations, entriesToObject } from '../services/ai/changes';
import { generate, resetSchemaMode, parseReply } from '../services/ai/gemini';
import { DEFAULT_AI_SETTINGS } from '../services/ai/settings';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';

const project = (): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 'T', activeBoardId: 'uno',
  boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
  fileGroups: { g: [{ name: 'main.ino', content: 'void setup(){}\n' }] }, components: [], wires: [],
});
const ops = (s: any) => s.properties.operations.items.anyOf as any[];
const variantOf = (type: string) => ops(STRICT_RESPONSE_SCHEMA).find((v) => v.properties.type.enum[0] === type);

describe('strict structured output', () => {
  it('has one branch per operation and the decoder-enforced required fields', () => {
    expect(ops(STRICT_RESPONSE_SCHEMA)).toHaveLength(17);
    expect(variantOf('write_file').required).toEqual(['type', 'path', 'content']);
    expect(variantOf('create_file').required).toEqual(['type', 'path', 'content']);
    expect(variantOf('edit_file').required).toEqual(['type', 'path', 'edits']);
    expect(variantOf('add_wire').required).toEqual(['type', 'fromNode', 'fromPin', 'toNode', 'toPin']);
    expect(variantOf('move_file').required).toEqual(['type', 'from', 'to']);
    // a file operation has no coordinate / board fields to fill with placeholders
    expect(Object.keys(variantOf('write_file').properties).sort()).toEqual(['content', 'path', 'reason', 'type']);
  });

  it('uses real structures and closed enums instead of strings holding JSON', () => {
    const add = variantOf('add_component').properties;
    expect(add.props.type).toBe('ARRAY');
    expect(add.props.items.properties).toMatchObject({ key: { type: 'STRING' }, number: { type: 'NUMBER' }, string: { type: 'STRING' }, boolean: { type: 'BOOLEAN' } });
    const def = variantOf('create_component_definition');
    expect(def.properties.behavior.enum).toContain('i2c-device');
    expect(def.properties.packageStyle.enum).toContain('pcb-module');
    expect(def.properties.category.enum).toContain('Sensors');
    expect(def.properties.pins.items.properties.type.enum).toContain('i2c_sda');
    expect(def.properties.pins.items.properties.side.enum).toEqual(['left', 'right', 'top', 'bottom']);
    expect(def.properties.specs.items.required).toEqual(['key', 'value']);
    expect(variantOf('add_board').properties.boardKind.enum).toContain('esp32-s3');
    expect(variantOf('add_board').properties.languageMode.enum).toContain('espidf');
    expect(JSON.stringify(STRICT_RESPONSE_SCHEMA)).not.toMatch(/propsJson|specsJson|defaultPropsJson/);
    expect(JSON.stringify(FLAT_RESPONSE_SCHEMA)).not.toMatch(/propsJson|specsJson|defaultPropsJson/);
  });

  it('every built-in behavior / style / category is allowed by the enums', () => {
    const def = variantOf('create_component_definition').properties;
    for (const c of COMPONENT_CATALOG) {
      expect(def.behavior.enum, c.kind).toContain(c.behavior);
      expect(def.packageStyle.enum, c.kind).toContain(c.packageStyle);
      expect(def.category.enum, c.kind).toContain(c.category);
    }
  });
});

describe('typed props are applied', () => {
  it('entries become real values on add / update component and on new part definitions', () => {
    expect(entriesToObject([{ key: 'r', number: 330 }, { key: 'c', string: '#fff' }, { key: 'on', boolean: false }, { key: 'x' }, { key: '' , number: 1 }]))
      .toEqual({ r: 330, c: '#fff', on: false });
    const { project: out, results } = applyOperations(project(), [
      { type: 'add_component', kind: 'resistor', id: 'r1', props: [{ key: 'resistance', number: 330 }] },
      { type: 'update_component', id: 'r1', props: [{ key: 'resistance', number: 470 }], label: 'R1' },
      { type: 'create_component_definition', kind: 'my-thermo', name: 'My Thermo', behavior: 'spi-device',
        pins: [{ id: 'VIN', type: 'vcc' }, { id: 'GND', type: 'gnd' }],
        specs: [{ key: 'Range', value: '-200..1350 C' }], defaultProps: [{ key: 'offset', number: 1.5 }] },
    ]);
    expect(results.map((r) => r.ok), JSON.stringify(results)).toEqual([true, true, true]);
    expect(out.components[0].props).toEqual({ resistance: 470 });
    expect(out.customComponents![0].specs).toEqual({ Range: '-200..1350 C' });
    expect(out.customComponents![0].defaultProps).toEqual({ offset: 1.5 });
  });

  it('the old JSON-text fields still work, and the structured form wins when both are present', () => {
    const { project: out } = applyOperations(project(), [
      { type: 'add_component', kind: 'resistor', id: 'r1', propsJson: '{"resistance":100,"tol":5}', props: [{ key: 'resistance', number: 220 }] },
    ]);
    expect(out.components[0].props).toEqual({ resistance: 220, tol: 5 });
  });

  it('parseReply strips null members inside nested entries', () => {
    const r = parseReply(JSON.stringify({ message: 'm', operations: [{ type: 'add_component', kind: 'resistor', props: [{ key: 'resistance', number: 330, string: null, boolean: null }] }] }));
    expect((r.operations![0] as any).props).toEqual([{ key: 'resistance', number: 330 }]);
  });
});

const ok = () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"message":"hi"}' }] }, finishReason: 'STOP' }] }), { status: 200 });
const bad = (msg: string) => new Response(JSON.stringify({ error: { message: msg } }), { status: 400 });
const bodyOf = (init: RequestInit) => JSON.parse(String(init.body));

describe('schema negotiation', () => {
  beforeEach(() => resetSchemaMode());
  const settings = { ...DEFAULT_AI_SETTINGS, apiKey: 'k' };

  it('sends the strict schema first', async () => {
    const seen: any[] = [];
    await generate(settings, 'sys', [{ role: 'user', parts: [{ text: 'x' }] }], (async (_u: string, init: RequestInit) => { seen.push(bodyOf(init)); return ok(); }) as unknown as typeof fetch);
    expect(seen).toHaveLength(1);
    expect(seen[0].generationConfig.responseMimeType).toBe('application/json');
    expect(seen[0].generationConfig.responseSchema.properties.operations.items.anyOf).toBeTruthy();
  });

  it('falls back to the flat schema once when the model rejects the union, and remembers it', async () => {
    const seen: any[] = [];
    let n = 0;
    const f = (async (_u: string, init: RequestInit) => {
      seen.push(bodyOf(init));
      return n++ === 0 ? bad('Invalid JSON payload received. Unknown name "anyOf" at generation_config.response_schema') : ok();
    }) as unknown as typeof fetch;
    const r = await generate(settings, 's', [{ role: 'user', parts: [{ text: 'x' }] }], f);
    expect(r.reply.message).toBe('hi');
    expect(seen).toHaveLength(2);
    expect(seen[1].generationConfig.responseSchema.properties.operations.items.anyOf).toBeUndefined();
    await generate(settings, 's', [{ role: 'user', parts: [{ text: 'x' }] }], (async (_u: string, init: RequestInit) => { seen.push(bodyOf(init)); return ok(); }) as unknown as typeof fetch);
    expect(seen).toHaveLength(3); // no second strict attempt
    expect(seen[2].generationConfig.responseSchema.properties.operations.items.anyOf).toBeUndefined();
  });

  it('a bad API key is not mistaken for a schema problem', async () => {
    let n = 0;
    const f = (async () => { n++; return bad('API key not valid. Please pass a valid API key.'); }) as unknown as typeof fetch;
    await expect(generate(settings, 's', [{ role: 'user', parts: [{ text: 'x' }] }], f)).rejects.toThrow(/check the key/);
    expect(n).toBe(1);
  });
});

describe('last-resort fallback', () => {
  beforeEach(() => resetSchemaMode());
  it('if even the flat schema is rejected it uses plain JSON mode with the contract in the prompt', async () => {
    const seen: any[] = [];
    const f = (async (_u: string, init: RequestInit) => {
      const b = bodyOf(init);
      seen.push(b);
      return b.generationConfig.responseSchema ? bad('The specified schema produces a constraint that has too many states for serving.') : ok();
    }) as unknown as typeof fetch;
    const r = await generate({ ...DEFAULT_AI_SETTINGS, apiKey: 'k' }, 'SYS', [{ role: 'user', parts: [{ text: 'x' }] }], f);
    expect(r.reply.message).toBe('hi');
    expect(seen).toHaveLength(3);
    expect(seen[2].generationConfig.responseSchema).toBeUndefined();
    expect(seen[2].generationConfig.responseMimeType).toBe('application/json');
    expect(seen[2].systemInstruction.parts[0].text).toContain('OUTPUT CONTRACT');
  });
});
