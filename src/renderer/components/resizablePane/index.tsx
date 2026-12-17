import React from 'react';
import { Box } from '@mui/material';

interface ResizablePaneProps {
  /** Where the width is remembered on this computer. */
  storageKey: string;
  /** The edge that is dragged: the one next to the main area. */
  edge: 'left' | 'right';
  defaultWidth: number;
  minWidth: number;
  /** A CSS length, so it can follow the size of the window. */
  maxWidth: string;
  children: React.ReactNode;
}

/**
 * A column whose width is changed by dragging its edge. It lies in front of
 * the main area, which its shadow falls on.
 */
export const ResizablePane: React.FC<ResizablePaneProps> = ({
  storageKey,
  edge,
  defaultWidth,
  minWidth,
  maxWidth,
  children,
}) => {
  const paneRef = React.useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = React.useState<number>(() => {
    try {
      return Number(localStorage.getItem(storageKey)) || defaultWidth;
    } catch {
      return defaultWidth;
    }
  });
  // Where the drag began, and how wide the pane was then.
  const dragRef = React.useRef<{ x: number; width: number } | null>(null);
  const [isDragging, setIsDragging] = React.useState(false);

  const shownWidth = () => paneRef.current?.offsetWidth ?? width;

  const endDrag = () => {
    if (!dragRef.current) return;
    dragRef.current = null;
    setIsDragging(false);
    try {
      localStorage.setItem(storageKey, String(shownWidth()));
    } catch {
      // Still holds until the window is closed.
    }
  };

  return (
    <Box
      ref={paneRef}
      style={{ width, minWidth, maxWidth }}
      sx={{
        position: 'relative',
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        flexShrink: 0,
        minHeight: 0,
        // Above what is sticky in the main area.
        zIndex: 3,
        boxShadow: (theme) =>
          theme.palette.mode === 'dark'
            ? '0 0 16px rgba(0, 0, 0, 0.45)'
            : '0 0 16px rgba(0, 0, 0, 0.14)',
      }}
    >
      {children}
      <Box
        role="separator"
        aria-orientation="vertical"
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          // Follows the mouse also outside of this thin strip.
          event.currentTarget.setPointerCapture(event.pointerId);
          dragRef.current = { x: event.clientX, width: shownWidth() };
          setIsDragging(true);
        }}
        // Dragging does not select the text it passes.
        onMouseDown={(event) => event.preventDefault()}
        onPointerMove={(event) => {
          const start = dragRef.current;
          if (!start) return;
          const moved = event.clientX - start.x;
          setWidth(
            Math.max(
              minWidth,
              start.width + (edge === 'right' ? moved : -moved),
            ),
          );
        }}
        onPointerUp={endDrag}
        onLostPointerCapture={endDrag}
        sx={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          [edge]: -3,
          width: 6,
          zIndex: 2,
          cursor: 'col-resize',
          touchAction: 'none',
          // The line in the middle of the strip, on the border of the pane.
          '&::after': {
            content: '""',
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: 2,
            width: 2,
            bgcolor: 'primary.main',
            opacity: isDragging ? 1 : 0,
            transition: 'opacity 0.12s ease',
          },
          '&:hover::after': { opacity: 1 },
        }}
      />
    </Box>
  );
};
