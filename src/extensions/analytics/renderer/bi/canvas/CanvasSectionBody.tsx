/**
 * The body of a section that has no frame of its own, such as the content of a
 * Tab or an AccordionItem. Elements can be dropped into it, and it gives its
 * children the drop zones they need. Renders its children unchanged outside
 * the canvas.
 */
import React from 'react';
import { Box } from '@mui/material';
import type { ComponentNode } from '../engine';
import { CanvasSectionContext } from './CanvasEditContext';
import { useCanvasDrop } from './useCanvasDrop';

export const CanvasSectionBody: React.FC<{
  node: ComponentNode;
  children: React.ReactElement;
}> = ({ node, children }) => {
  const { edit, sectionValue, zone, handlers } = useCanvasDrop(node);
  if (!edit) return children;

  return (
    <CanvasSectionContext.Provider value={sectionValue}>
      <Box
        onDragOver={handlers.onDragOver}
        onDragLeave={handlers.onDragLeave}
        onDrop={handlers.onDrop}
        sx={{
          position: 'relative',
          minHeight: node.children.length === 0 ? 48 : undefined,
          borderRadius: 1,
          border: 1,
          borderColor: zone === 'inside' ? 'primary.main' : 'transparent',
          transition: 'border-color 0.15s',
        }}
      >
        {children}
      </Box>
    </CanvasSectionContext.Provider>
  );
};
