/**
 * What the ER diagram remembers between openings, in localStorage:
 * - the view choices, per connection or DuckLake instance
 * - the last schema, per connection or DuckLake instance
 * - zoom, dragged tables and hidden tables, per connection and schema
 * If storage is unavailable or full the diagram still works; it just
 * doesn't remember.
 */
import type { Viewport, XYPosition } from 'reactflow';
import { DEFAULT_ER_VIEW_OPTIONS, type ErViewOptions } from './erDiagramView';

const PREFIX = 'dbt-studio:er-diagram';

export type ErSavedLayout = {
  viewport?: Viewport;
  /** Where the user dragged tables; the same at every detail level. */
  positions: Record<string, XYPosition>;
  hiddenTableIds: string[];
};

const readJson = <T>(key: string): T | null => {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
};

const writeJson = (key: string, value: unknown) => {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage is off or full: nothing is remembered this time.
  }
};

/** The layout's key for one schema of one connection or instance. */
export const erLayoutKey = (storageKey: string, schema: string) =>
  JSON.stringify([storageKey, schema]);

/** Without a storage key, one setting shared by such diagrams. */
const viewOptionsKey = (storageKey?: string) =>
  storageKey
    ? `${PREFIX}:view-options:${storageKey}`
    : `${PREFIX}:view-options`;

export const loadErViewOptions = (storageKey?: string): ErViewOptions => ({
  ...DEFAULT_ER_VIEW_OPTIONS,
  ...readJson<Partial<ErViewOptions>>(viewOptionsKey(storageKey)),
});

export const saveErViewOptions = (
  options: ErViewOptions,
  storageKey?: string,
) => writeJson(viewOptionsKey(storageKey), options);

export const loadErLastSchema = (storageKey: string) =>
  readJson<string>(`${PREFIX}:last-schema:${storageKey}`);

export const saveErLastSchema = (storageKey: string, schema: string) =>
  writeJson(`${PREFIX}:last-schema:${storageKey}`, schema);

export const loadErLayout = (layoutKey: string) =>
  readJson<ErSavedLayout>(`${PREFIX}:layout:${layoutKey}`);

export const saveErLayout = (layoutKey: string, layout: ErSavedLayout) =>
  writeJson(`${PREFIX}:layout:${layoutKey}`, layout);
