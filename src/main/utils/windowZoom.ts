import type { Input } from 'electron';

// Zooming a window with the keyboard: Cmd/Ctrl with +, - and 0, in the same
// steps as Electron's own zoom menu roles.

export type ZoomAction = 'in' | 'out' | 'reset';

const ZOOM_STEP = 0.5; // Same step as Electron's zoomIn / zoomOut roles.

/** The zoom shortcut a key press is, if any (Cmd on macOS, Ctrl elsewhere). */
export const zoomActionFor = (
  input: Pick<Input, 'type' | 'key' | 'meta' | 'control' | 'alt'>,
  platform: string = process.platform,
): ZoomAction | null => {
  if (input.type !== 'keyDown' || input.alt) return null;
  const modifier = platform === 'darwin' ? input.meta : input.control;
  if (!modifier) return null;
  if (input.key === '=' || input.key === '+') return 'in';
  if (input.key === '-' || input.key === '_') return 'out';
  if (input.key === '0') return 'reset';
  return null;
};

export const nextZoomLevel = (current: number, action: ZoomAction): number => {
  if (action === 'reset') return 0;
  return current + (action === 'in' ? ZOOM_STEP : -ZOOM_STEP);
};
