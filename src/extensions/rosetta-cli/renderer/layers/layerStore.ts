/**
 * Which Rosetta layer dialog is open, and whether a layer is being
 * generated. The entries of the project run menu only write here;
 * `RosettaLayerOverlays` renders the dialogs and runs the CLI.
 */
export type RosettaLayer = 'raw' | 'staging' | 'incremental';

interface LayerState {
  openLayer: RosettaLayer | null;
  isRunning: boolean;
}

const initialState: LayerState = { openLayer: null, isRunning: false };

let state = initialState;
const listeners = new Set<() => void>();

const setState = (patch: Partial<LayerState>) => {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
};

export const layerStore = {
  getState: () => state,
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  open: (layer: RosettaLayer) => setState({ openLayer: layer }),
  close: () => setState({ openLayer: null }),
  setRunning: (isRunning: boolean) => setState({ isRunning }),
  reset: () => setState(initialState),
};
