import { useEffect, useRef } from 'react';

/**
 * Scrolls a cell of the open notebook into view, for a notebook that was
 * opened at a cell (from a card of the chat). The request may come before
 * the notebook has loaded: nothing happens until `isPresent` says the cell
 * is among its cells. Cells carry their id as `data-cell-id`.
 */
export const useRevealCell = (
  cellId: string | undefined,
  /** Whether the notebook has a cell with this id on screen. */
  isPresent: boolean,
  /** Called once the cell was scrolled to: the request is done. */
  onRevealed?: (cellId: string) => void,
): void => {
  const onRevealedRef = useRef(onRevealed);
  onRevealedRef.current = onRevealed;

  useEffect(() => {
    if (!cellId || !isPresent) return undefined;
    // After the paint: the cell is in the document by then.
    const frame = requestAnimationFrame(() => {
      document
        .querySelector(`[data-cell-id="${CSS.escape(cellId)}"]`)
        ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      onRevealedRef.current?.(cellId);
    });
    return () => cancelAnimationFrame(frame);
  }, [cellId, isPresent]);
};
