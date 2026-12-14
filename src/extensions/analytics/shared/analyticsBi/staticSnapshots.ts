/**
 * Pre-computed filter snapshots for static HTML site exports.
 *
 * Static exports have no database engine in the browser, so discrete-option
 * filters (single-select Dropdown, ButtonGroup, Checkbox) are pre-evaluated
 * at build time up to a combination cap and embedded as a lookup map.
 */
import type { InputState, InputValue } from './types';
import { staticOptions, type InputDefinition } from './inputs';

export const MAX_STATIC_FILTER_COMBINATIONS = 50;

export interface StaticQuerySnapshot {
  queryResults: Record<string, any[]>;
  queryStatuses: Record<string, 'success' | 'error'>;
  queryErrors: Record<string, string | null>;
}

const optionKey = (v: unknown): string =>
  typeof v === 'string' ? v : JSON.stringify(v);

/**
 * Extracts the discrete option values for an input, or null if the input is
 * continuous or multi-select (and therefore stays fixed to its default).
 */
export function discreteOptionsFor(
  def: InputDefinition,
  optionRows: Array<Record<string, unknown>> | undefined,
): InputValue[] | null {
  if (def.kind === 'checkbox') {
    return [{ value: false }, { value: true }];
  }
  if ((def.kind !== 'dropdown' && def.kind !== 'buttonGroup') || def.multiple) {
    return null;
  }

  const out: InputValue[] = staticOptions(def.component).map((o) => ({
    value: o.value,
    label: String(o.label ?? o.value),
  }));
  const seen = new Set(out.map((o) => optionKey(o.value)));

  if (optionRows && optionRows.length > 0) {
    const valueProp = def.component.props.find((p) => p.name === 'value');
    const labelProp = def.component.props.find((p) => p.name === 'label');
    const valueCol =
      valueProp?.value.kind === 'string'
        ? valueProp.value.value
        : Object.keys(optionRows[0])[0];
    const labelCol =
      labelProp?.value.kind === 'string' ? labelProp.value.value : valueCol;

    optionRows.forEach((row) => {
      const value = row[valueCol];
      if (value === undefined) return;
      const k = optionKey(value);
      if (seen.has(k)) return;
      seen.add(k);
      out.push({ value, label: String(row[labelCol] ?? value) });
    });
  }

  return out.length >= 2 ? out : null;
}

/** Deterministic lookup key for a set of interactive input values (and labels). */
export function snapshotKey(inputNames: string[], inputs: InputState): string {
  return JSON.stringify(
    inputNames.map((n) => [inputs[n]?.value ?? null, inputs[n]?.label ?? null]),
  );
}

export interface DiscreteCombination {
  key: string;
  values: Record<string, InputValue | undefined>;
}

/**
 * Builds the Cartesian product of discrete-option filters whose combined size
 * stays within `maxCombinations`. Inputs that would push the product over the
 * cap are skipped so smaller filters on the same page still work.
 */
export function buildDiscreteCombinations(
  defs: InputDefinition[],
  queryResults: Record<string, Array<Record<string, unknown>>>,
  maxCombinations?: number,
  initialInputs?: InputState,
): { interactiveInputs: string[]; combinations: DiscreteCombination[] } {
  const limit = maxCombinations ?? MAX_STATIC_FILTER_COMBINATIONS;
  const chosen: Array<{
    name: string;
    options: Array<InputValue | undefined>;
  }> = [];
  let product = 1;

  defs.forEach((def) => {
    const rows = def.optionsQuery ? queryResults[def.optionsQuery] : undefined;
    const options = discreteOptionsFor(def, rows);
    if (!options) return;
    const domain: Array<InputValue | undefined> = [...options];
    if (initialInputs) {
      const init = initialInputs[def.name];
      const initKey = JSON.stringify([
        init?.value ?? null,
        init?.label ?? null,
      ]);
      const hasInit = domain.some(
        (o) => JSON.stringify([o?.value ?? null, o?.label ?? null]) === initKey,
      );
      if (!hasInit) domain.unshift(init);
    }
    if (product * domain.length > limit) return;
    chosen.push({ name: def.name, options: domain });
    product *= domain.length;
  });

  if (chosen.length === 0) {
    return { interactiveInputs: [], combinations: [] };
  }

  const interactiveInputs = chosen.map((c) => c.name);
  let combos: Array<Record<string, InputValue | undefined>> = [{}];
  chosen.forEach(({ name, options }) => {
    const next: Array<Record<string, InputValue | undefined>> = [];
    combos.forEach((base) => {
      options.forEach((opt) => {
        next.push({ ...base, [name]: opt });
      });
    });
    combos = next;
  });

  return {
    interactiveInputs,
    combinations: combos.map((values) => {
      const state: InputState = {};
      Object.entries(values).forEach(([k, v]) => {
        if (v !== undefined) state[k] = v;
      });
      return {
        key: snapshotKey(interactiveInputs, state),
        values,
      };
    }),
  };
}
