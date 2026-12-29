import React from 'react';
import type {
  TransferAvailability,
  TransferRun,
} from '../shared/transferTypes';

/**
 * What the Transfer screen shows, kept outside the screen: a transfer goes
 * on in the main process while the user is on another screen, and what was
 * picked for a new one should still be there on the way back.
 */
export interface TransferDraft {
  sourceId: string | null;
  targetId: string | null;
  /** The schema of the source to read. Null: the source's default one. */
  schema: string | null;
  /** Names of the picked source tables. Null: every table of the schema. */
  tables: string[] | null;
}

interface TransferState {
  availability: TransferAvailability | null;
  draft: TransferDraft;
  /** The run the screen shows. Null: the form for a new transfer. */
  selectedRunId: string | null;
  /** Newest first. */
  runs: TransferRun[];
  /** Log lines per run, as far as this window has them. */
  logs: Record<string, string[]>;
}

/** A run's log in the window is for reading along: the full one is on disk. */
const MAX_LOG_LINES = 5000;

const emptyDraft: TransferDraft = {
  sourceId: null,
  targetId: null,
  schema: null,
  tables: null,
};

const initialState: TransferState = {
  availability: null,
  draft: emptyDraft,
  selectedRunId: null,
  runs: [],
  logs: {},
};

let state = initialState;
const listeners = new Set<() => void>();

const setState = (patch: Partial<TransferState>) => {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
};

const capped = (lines: string[]) =>
  lines.length > MAX_LOG_LINES
    ? lines.slice(lines.length - MAX_LOG_LINES)
    : lines;

export const transferStore = {
  getState: () => state,
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  setAvailability: (availability: TransferAvailability | null) =>
    setState({ availability }),
  setDraft: (patch: Partial<TransferDraft>) =>
    setState({ draft: { ...state.draft, ...patch } }),
  resetDraft: () => setState({ draft: emptyDraft }),
  select: (runId: string | null) => setState({ selectedRunId: runId }),
  setRuns: (runs: TransferRun[]) =>
    setState({
      runs,
      // A run that was deleted elsewhere is no longer shown.
      selectedRunId: runs.some((run) => run.id === state.selectedRunId)
        ? state.selectedRunId
        : null,
    }),
  /** A run that changed, or a new one: put where it belongs in the list. */
  applyRun: (run: TransferRun) => {
    const known = state.runs.some((candidate) => candidate.id === run.id);
    setState({
      runs: known
        ? state.runs.map((candidate) =>
            candidate.id === run.id ? run : candidate,
          )
        : [run, ...state.runs],
    });
  },
  removeRun: (runId: string) => {
    const logs = { ...state.logs };
    delete logs[runId];
    setState({
      runs: state.runs.filter((run) => run.id !== runId),
      selectedRunId: state.selectedRunId === runId ? null : state.selectedRunId,
      logs,
    });
  },
  setLog: (runId: string, lines: string[]) =>
    setState({ logs: { ...state.logs, [runId]: capped(lines) } }),
  appendLog: (runId: string, lines: string[]) =>
    setState({
      logs: {
        ...state.logs,
        [runId]: capped([...(state.logs[runId] ?? []), ...lines]),
      },
    }),
  reset: () => setState(initialState),
};

/** A part of the store's state, re-read when the store changes. */
export const useTransferState = <T>(select: (current: TransferState) => T): T =>
  React.useSyncExternalStore(transferStore.subscribe, () =>
    select(transferStore.getState()),
  );
