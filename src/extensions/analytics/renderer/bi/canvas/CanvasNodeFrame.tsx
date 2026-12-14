/**
 * Wraps a nested element on the canvas with its own hover controls (a move
 * handle, a tag label, Edit and Delete) and, while an element is dragged, with
 * drop zones: a blue line above or below a child of a section, or a blue border
 * around a section to put the element inside it. A column in a row also gets a
 * handle on its right edge to change its span. Renders its children unchanged
 * outside the canvas. The top-level block has its own controls and drop line,
 * so it only passes the section details down.
 */
import React, { useRef, useState } from 'react';
import { Box, Chip, IconButton, Stack, Tooltip } from '@mui/material';
import { DeleteOutline, DragIndicator, Edit } from '@mui/icons-material';
import type { ComponentNode, RawProp } from '../engine';
import { getComponentSpec } from '../engine';
import { CanvasSectionContext, SECTION_TAGS } from './CanvasEditContext';
import { useCanvasDrop } from './useCanvasDrop';

/** The span a Col declares (1 to 12, default 12). */
function spanOf(props: RawProp[]): number {
  const prop = props.find((p) => p.name === 'span');
  if (!prop) return 12;
  const { value } = prop;
  let n = Number.NaN;
  if (value.kind === 'expr') n = Number(value.source);
  else if (value.kind === 'string') n = Number(value.value);
  return Number.isFinite(n) ? Math.max(1, Math.min(12, Math.round(n))) : 12;
}

const dropLine = (side: 'top' | 'bottom') => (
  <Box
    data-testid="canvas-drop-line"
    sx={{
      position: 'absolute',
      left: 0,
      right: 0,
      [side]: -5,
      height: 3,
      borderRadius: 2,
      bgcolor: 'primary.main',
      pointerEvents: 'none',
      zIndex: 2,
    }}
  />
);

export const CanvasNodeFrame: React.FC<{
  node: ComponentNode;
  children: React.ReactElement;
}> = ({ node, children }) => {
  const { edit, line, section, sectionValue, zone, handlers } =
    useCanvasDrop(node);
  const dragging = edit?.dragging ?? false;
  const [resizeSpan, setResizeSpan] = useState<number | null>(null);
  const resizeRef = useRef<{
    start: number;
    span: number;
    colLeft: number;
    rowWidth: number;
  } | null>(null);

  if (!edit) return children;

  const isSection = SECTION_TAGS.has(node.tag);

  if (line === edit.rootLine) {
    if (!isSection) {
      return (
        <CanvasSectionContext.Provider value={sectionValue}>
          {children}
        </CanvasSectionContext.Provider>
      );
    }
    return (
      <CanvasSectionContext.Provider value={sectionValue}>
        <Box
          onDragOver={handlers.onDragOver}
          onDragLeave={handlers.onDragLeave}
          onDrop={handlers.onDrop}
          sx={{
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
  }

  const canEdit = Boolean(getComponentSpec(node.tag));
  const canResize =
    node.tag === 'Col' && section?.parentTag === 'Row' && !dragging;

  // Dragging the right edge of a column sets its span from the pointer's
  // position across the row's twelve grid columns.
  const onResizeDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const cell = e.currentTarget.closest('.canvas-node-frame')?.parentElement;
    const row = cell?.parentElement;
    if (!cell || !row) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const span = spanOf(node.props);
    resizeRef.current = {
      start: span,
      span,
      colLeft: cell.getBoundingClientRect().left,
      rowWidth: row.getBoundingClientRect().width,
    };
    setResizeSpan(span);
  };

  const onResizeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = resizeRef.current;
    if (!r) return;
    const span = Math.max(
      1,
      Math.min(12, Math.round((e.clientX - r.colLeft) / (r.rowWidth / 12))),
    );
    if (span !== r.span) {
      r.span = span;
      setResizeSpan(span);
    }
  };

  const onResizeUp = () => {
    const r = resizeRef.current;
    resizeRef.current = null;
    setResizeSpan(null);
    if (r && edit && r.span !== r.start) edit.resizeColumn(line, r.span);
  };

  return (
    <CanvasSectionContext.Provider value={sectionValue}>
      <Box
        className="canvas-node-frame"
        onDragOver={handlers.onDragOver}
        onDragLeave={handlers.onDragLeave}
        onDrop={handlers.onDrop}
        sx={{
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
          flex: 1,
          minWidth: 0,
          minHeight: isSection && node.children.length === 0 ? 48 : undefined,
          // Keep space above children in sections so the hover toolbar stays reachable.
          ...(isSection ? { pt: 3.5, px: 0.5, pb: 0.5 } : {}),
          borderRadius: 1,
          border: 1,
          borderColor: zone === 'inside' ? 'primary.main' : 'transparent',
          transition: 'border-color 0.15s',
          opacity: edit.movingLine === line ? 0.5 : 1,
          // The innermost frame under the pointer owns the controls.
          ...(dragging
            ? {}
            : {
                '&:hover:not(:has(.canvas-node-frame:hover)), &:focus-within': {
                  borderColor: 'divider',
                },
                '&:hover:not(:has(.canvas-node-frame:hover)) > .canvas-node-tools, &:focus-within > .canvas-node-tools':
                  { opacity: 1 },
                '&:hover > .canvas-col-resize': { opacity: 1 },
              }),
        }}
      >
        <Stack
          className="canvas-node-tools"
          direction="row"
          alignItems="center"
          spacing={0.25}
          sx={{
            position: 'absolute',
            top: 2,
            right: 2,
            zIndex: 1,
            px: 0.5,
            py: 0.25,
            border: 1,
            borderColor: 'divider',
            borderRadius: 1,
            bgcolor: 'background.paper',
            opacity: 0,
            transition: 'opacity 0.15s',
          }}
        >
          <Box
            draggable
            role="button"
            aria-label={`Move ${node.tag}`}
            onDragStart={(e) => {
              e.stopPropagation();
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', node.tag);
              edit.startMove(line, node.tag);
            }}
            onDragEnd={(e) => {
              e.stopPropagation();
              edit.endMove();
            }}
            sx={{ cursor: 'grab', display: 'flex', color: 'text.secondary' }}
          >
            <DragIndicator sx={{ fontSize: 14 }} />
          </Box>
          <Chip
            size="small"
            variant="outlined"
            label={node.tag}
            sx={{ height: 18, fontSize: '0.65rem' }}
          />
          {canEdit && (
            <Tooltip title="Edit">
              <IconButton
                size="small"
                aria-label={`Edit ${node.tag}`}
                onClick={() => edit.onEdit(line, node.tag, node.props)}
              >
                <Edit sx={{ fontSize: 14 }} />
              </IconButton>
            </Tooltip>
          )}
          <Tooltip title="Delete">
            <IconButton
              size="small"
              color="error"
              aria-label={`Delete ${node.tag}`}
              onClick={() => edit.onRemove(line, node.tag)}
            >
              <DeleteOutline sx={{ fontSize: 14 }} />
            </IconButton>
          </Tooltip>
        </Stack>
        {zone === 'before' && dropLine('top')}
        {children}
        {zone === 'after' && dropLine('bottom')}
        {canResize && (
          <Box
            className="canvas-col-resize"
            role="separator"
            aria-label="Resize column"
            aria-orientation="vertical"
            onPointerDown={onResizeDown}
            onPointerMove={onResizeMove}
            onPointerUp={onResizeUp}
            onPointerCancel={onResizeUp}
            sx={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              right: -6,
              width: 12,
              cursor: 'col-resize',
              touchAction: 'none',
              zIndex: 3,
              opacity: 0,
              transition: 'opacity 0.15s',
              '&:hover': { bgcolor: 'primary.main', opacity: 0.35 },
              borderRadius: 1,
            }}
          >
            {resizeSpan !== null && (
              <Chip
                size="small"
                label={`${resizeSpan}/12`}
                sx={{ position: 'absolute', top: 4, right: 14, height: 18 }}
              />
            )}
          </Box>
        )}
      </Box>
    </CanvasSectionContext.Provider>
  );
};
