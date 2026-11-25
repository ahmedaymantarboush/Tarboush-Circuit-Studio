// Scaffold a new part: npm run new-part -- <name> [--behavioral]
// Creates src/parts/<kind>/part.ts (+ behavior.ts with --behavioral) and docs/validation/<kind>.md.
// The registry picks it up automatically. The card starts with TODOs so `npm run gate` fails until it is filled in.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const behavioral = args.includes('--behavioral');
const name = args.filter((a) => !a.startsWith('--')).join(' ').trim();
if (!name) { console.error('usage: npm run new-part -- <name> [--behavioral]'); process.exit(2); }

export const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const kind = slug(name);
if (!/^[a-z][a-z0-9-]*$/.test(kind)) { console.error(`"${name}" gives kind "${kind}"; it must start with a letter`); process.exit(2); }

const dir = path.join(root, 'src/parts', kind);
const card = path.join(root, 'docs/validation', `${kind}.md`);
if (fs.existsSync(dir) || fs.existsSync(card)) { console.error(`part "${kind}" already exists`); process.exit(1); }
fs.mkdirSync(dir, { recursive: true });

const partTs = `import { definePart } from '../sdk';

export default definePart({
  part: {
    kind: '${kind}',
    name: '${name.replace(/'/g, "\\'")}',
    partNumber: 'TODO',
    category: 'Misc',
    // vendor-model | generic-model | ideal | visual-only. Must match docs/validation/${kind}.md.
    accuracy: 'visual-only',
    geometry: {
      width: 80,
      height: 40,
      pins: [
        { id: 'A', label: 'A', type: 'passive', x: 0, y: 20, side: 'left' },
        { id: 'B', label: 'B', type: 'passive', x: 80, y: 20, side: 'right' },
      ],
    },
    variants: [{ id: 'default', label: 'Default' }],
    defaultVariant: 'default',
    source: { datasheetUrl: 'https://example.com/replace-with-datasheet.pdf' },
    views: { realistic: { id: 'axial' }, schematic: { id: 'ic-box' } },
  },
  // For anything but visual-only, add one of:
  // electrical: { type: 'spice', subckt: 'X', pinOrder: ['A', 'B'], netlist: '.subckt X A B\\nR1 A B 1k\\n.ends X\\n' },
  // electrical: { type: 'behavioral', bus: 'i2c', i2cAddress: 0x48 },   (needs behavior.ts)
});
`;
fs.writeFileSync(path.join(dir, 'part.ts'), partTs);
if (behavioral) {
  fs.writeFileSync(path.join(dir, 'behavior.ts'), `import { defineBehavior } from '../sdk';

export default defineBehavior({
  create(props) {
    return {
      step(ctx) {
        // Read pins with ctx.readPin(id), drive with ctx.drivePin(id, volts, ohms).
        void props; void ctx;
      },
    };
  },
});
`);
}
let tpl = fs.readFileSync(path.join(root, 'docs/validation/TEMPLATE.md'), 'utf8');
tpl = tpl.replace('# Validation card: <part name>', `# Validation card: ${name}`).replace('- Catalog kind: `<kind>`', `- Catalog kind: \`${kind}\``);
tpl = tpl.replace(/## Accuracy label\s+`[^`]+`/, '## Accuracy label\n\n`visual-only`');
fs.writeFileSync(card, tpl);
console.log(`created src/parts/${kind}/part.ts${behavioral ? ', behavior.ts' : ''} and docs/validation/${kind}.md`);
console.log('next: edit part.ts, fill the validation card, write a test, run npm run gate');
