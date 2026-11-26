import type { ComponentDefinition } from '../../types/circuit';
import { getPropertyFields } from '../../catalog/propertySchemas';

export interface PropCheck {
  errors: string[];
  warnings: string[];
}

/**
 * Checks model-supplied component properties against what the simulator reads (propertySchemas). Wrong type or
 * out-of-range values for a KNOWN property are errors (the repair loop sends them back to the model); keys the part
 * does not list are only warnings, because some parts read extra keys.
 */
export function validateProps(def: ComponentDefinition, props: Record<string, unknown>): PropCheck {
  const fields = new Map(getPropertyFields(def).map((f) => [f.key, f]));
  const errors: string[] = [];
  const warnings: string[] = [];
  for (const [key, value] of Object.entries(props)) {
    const f = fields.get(key);
    if (!f) {
      warnings.push(`"${key}" is not a listed property of ${def.name}; it was kept but may have no effect`);
      continue;
    }
    const unit = 'unit' in f && f.unit ? ` ${f.unit}` : '';
    if (f.kind === 'number' || f.kind === 'slider') {
      if (typeof value !== 'number' || !Number.isFinite(value)) errors.push(`"${key}" must be a number${unit ? ` (${f.unit})` : ''}, got ${JSON.stringify(value)}`);
      else if ((f.min !== undefined && value < f.min) || (f.max !== undefined && value > f.max))
        errors.push(`"${key}" must be a number between ${f.min} and ${f.max}${unit}, got ${value}`);
    } else if (f.kind === 'toggle') {
      if (typeof value !== 'boolean') errors.push(`"${key}" must be true or false, got ${JSON.stringify(value)}`);
    } else if (f.kind === 'color') {
      if (typeof value !== 'string' || !/^#[0-9a-fA-F]{3,8}$/.test(value)) errors.push(`"${key}" must be a hex colour like "#22c55e", got ${JSON.stringify(value)}`);
    } else if (f.kind === 'select') {
      if (typeof value !== 'string' || !(f.options ?? []).includes(value)) errors.push(`"${key}" must be one of ${(f.options ?? []).join(', ')}, got ${JSON.stringify(value)}`);
    }
  }
  return { errors, warnings };
}
