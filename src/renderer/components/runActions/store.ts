import React from 'react';

/** One entry of a run action's dropdown. */
export type RunActionOption = {
  id: string;
  label: string;
  /** Shown as the entry's tooltip. */
  subTitle?: string;
  icon?: React.ReactNode;
  dividerBefore?: boolean;
  /**
   * False for an entry that does something instead of being picked as what
   * the Run button runs ("Edit commands…"). Default true.
   */
  selectable?: boolean;
};

/**
 * What the Run button of the top bar does right now. The part of the UI
 * that owns something runnable (the project, the open SQL tab, the open
 * notebook, the open pipeline) registers one while it is on screen; the top
 * bar shows the one with the highest priority and nothing when there is
 * none.
 */
export type RunAction = {
  id: string;
  /**
   * The highest wins; among equals the one registered last. Screen-wide
   * actions use 0, the open file's action 100.
   */
  priority?: number;
  /** Text of the button: "Run", "Run All", "Run Pipeline", "Build", ... */
  label: string;
  run: () => void;
  /** Given, the button turns into Stop while `isRunning`. */
  stop?: () => void;
  isRunning?: boolean;
  disabled?: boolean;
  tooltip?: string;
  /** Given, the button gets a dropdown listing these. */
  options?: RunActionOption[];
  /** The option the button runs; marked in the dropdown. */
  selectedOptionId?: string;
  onSelectOption?: (optionId: string) => void;
};

type Entry = { action: RunAction; sequence: number };

const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
let sequence = 0;
let snapshot: RunAction | null = null;

const outranks = (entry: Entry, other: Entry): boolean => {
  const priority = entry.action.priority ?? 0;
  const otherPriority = other.action.priority ?? 0;
  return (
    priority > otherPriority ||
    (priority === otherPriority && entry.sequence > other.sequence)
  );
};

const publish = () => {
  const best = Array.from(entries.values()).reduce<Entry | null>(
    (winner, entry) => (!winner || outranks(entry, winner) ? entry : winner),
    null,
  );
  const next = best?.action ?? null;
  if (next === snapshot) return;
  snapshot = next;
  listeners.forEach((listener) => listener());
};

export const subscribeRunAction = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The action the top bar shows; null when nothing on screen can be run. */
export const getActiveRunAction = (): RunAction | null => snapshot;

/**
 * Registers an action until the returned function is called. An action with
 * an id that is already registered replaces it and keeps its place.
 */
export const registerRunAction = (action: RunAction): (() => void) => {
  const existing = entries.get(action.id);
  sequence += 1;
  const entry: Entry = { action, sequence: existing?.sequence ?? sequence };
  entries.set(action.id, entry);
  publish();
  return () => {
    if (entries.get(action.id) !== entry) return;
    entries.delete(action.id);
    publish();
  };
};

/** Everything the button draws; a change in it publishes the action again. */
const signatureOf = (action: RunAction): string =>
  JSON.stringify([
    action.priority ?? 0,
    action.label,
    Boolean(action.stop),
    Boolean(action.isRunning),
    Boolean(action.disabled),
    action.tooltip ?? '',
    action.selectedOptionId ?? '',
    (action.options ?? []).map((option) => [
      option.id,
      option.label,
      option.subTitle ?? '',
      Boolean(option.dividerBefore),
      option.selectable !== false,
    ]),
  ]);

/**
 * Registers `action` while the component is mounted; pass null while there
 * is nothing to run. The handlers may change on every render: the button
 * always calls the latest ones.
 */
export const useRunAction = (action: RunAction | null) => {
  const actionRef = React.useRef(action);
  actionRef.current = action;
  const id = action?.id;
  const signature = action ? signatureOf(action) : '';

  // Publishes on mount and whenever what the button draws changed. It has
  // no cleanup, so an update replaces the entry in one step and the button
  // never disappears in between.
  React.useEffect(() => {
    const { current } = actionRef;
    if (!current) return;
    const existing = entries.get(current.id);
    sequence += 1;
    entries.set(current.id, {
      sequence: existing?.sequence ?? sequence,
      action: {
        ...current,
        run: () => actionRef.current?.run(),
        stop: current.stop ? () => actionRef.current?.stop?.() : undefined,
        onSelectOption: (optionId) =>
          actionRef.current?.onSelectOption?.(optionId),
      },
    });
    publish();
  }, [id, signature]);

  // Takes the action out when it goes away or the component unmounts.
  React.useEffect(() => {
    if (!id) return undefined;
    return () => {
      entries.delete(id);
      publish();
    };
  }, [id]);
};

/** The action the top bar shows, for the component that draws it. */
export const useActiveRunAction = (): RunAction | null =>
  React.useSyncExternalStore(
    subscribeRunAction,
    getActiveRunAction,
    getActiveRunAction,
  );
