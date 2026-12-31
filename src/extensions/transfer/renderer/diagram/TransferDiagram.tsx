import React from 'react';
import ReactFlow, {
  Background,
  Controls,
  ReactFlowProvider,
  useReactFlow,
  useStoreApi,
  type Edge,
  type Node,
} from 'reactflow';
import 'reactflow/dist/style.css';
import { Box, useTheme } from '@mui/material';
import type { TransferRunEndpoint } from '../../shared/transferTypes';
import { TransferEdge, type TransferEdgeData } from './TransferEdge';
import {
  TransferEndpointNode,
  TransferTableNode,
  type TransferEndpointNodeData,
  type TransferTableNodeData,
} from './TransferTableNode';
import {
  activeIndexOf,
  CONTENT_WIDTH,
  HEADER_GAP,
  HEADER_HEIGHT,
  rowCenter,
  rowY,
  SOURCE_HEADER_ID,
  sourceNodeId,
  TARGET_HEADER_ID,
  TARGET_X,
  targetNodeId,
  type TransferTableView,
} from './transferDiagramModel';

const nodeTypes = {
  transferTable: TransferTableNode,
  transferEndpoint: TransferEndpointNode,
};
const edgeTypes = { transfer: TransferEdge };

/** As many rows as are shown when the diagram opens; more are a scroll away. */
const ROWS_IN_VIEW = 4;
/**
 * With more tables than this the view can go along with the one being
 * copied: fewer are in view anyway.
 */
export const FOLLOWS_FROM = 7;

/** A table to bring into view. `at` tells two requests for the same table apart. */
export interface DiagramFocus {
  index: number;
  at: number;
}

interface DiagramProps {
  source: TransferRunEndpoint;
  target: TransferRunEndpoint;
  tables: TransferTableView[];
  focus: DiagramFocus | null;
  /** Whether the view goes along with the table that is being copied. */
  follows: boolean;
}

const Diagram: React.FC<DiagramProps> = ({
  source,
  target,
  tables,
  focus,
  follows,
}) => {
  const theme = useTheme();
  const { setCenter, getZoom, viewportInitialized } = useReactFlow();
  const store = useStoreApi();
  const isLong = tables.length >= FOLLOWS_FROM;
  const activeIndex = activeIndexOf(tables);

  // The table the diagram opens on, when there is one to show: the one
  // asked for from the list, or the one being copied. Without one it opens
  // on the first rows.
  const followedIndex = follows && isLong ? activeIndex : -1;
  const [opensOn] = React.useState(() => focus?.index ?? followedIndex);
  // Whether the view has its size yet: fitting the first rows gives it one.
  const isPlaced = React.useRef(opensOn < 0);

  const moveTo = React.useCallback(
    (index: number) => {
      // Before the canvas is there, moving the view does nothing.
      if (!viewportInitialized) return;
      const { x, y } = rowCenter(index);
      if (isPlaced.current) {
        setCenter(x, y, { zoom: getZoom(), duration: 400 });
        return;
      }
      // Both columns side by side, as large as the width allows.
      const { width } = store.getState();
      const zoom = width > 0 ? Math.min(1, (width * 0.94) / CONTENT_WIDTH) : 1;
      setCenter(x, y, { zoom });
      isPlaced.current = true;
    },
    [setCenter, getZoom, store, viewportInitialized],
  );
  const focusIndex = focus?.index ?? null;

  const nodes = React.useMemo((): Node[] => {
    const header = (
      id: string,
      x: number,
      data: TransferEndpointNodeData,
    ): Node<TransferEndpointNodeData> => ({
      id,
      type: 'transferEndpoint',
      position: { x, y: -(HEADER_HEIGHT + HEADER_GAP) },
      data,
      draggable: false,
      selectable: false,
    });
    const table = (
      id: string,
      x: number,
      index: number,
      data: TransferTableNodeData,
    ): Node<TransferTableNodeData> => ({
      id,
      type: 'transferTable',
      position: { x, y: rowY(index) },
      data,
      draggable: false,
      selectable: false,
    });
    return [
      header(SOURCE_HEADER_ID, 0, { side: 'source', ...source }),
      header(TARGET_HEADER_ID, TARGET_X, { side: 'target', ...target }),
      ...tables.flatMap((view, index) => [
        table(sourceNodeId(index), 0, index, {
          side: 'source',
          table: view,
          isFocused: index === focusIndex,
        }),
        table(targetNodeId(index), TARGET_X, index, {
          side: 'target',
          table: view,
          isFocused: index === focusIndex,
        }),
      ]),
    ];
  }, [source, target, tables, focusIndex]);

  const edges = React.useMemo(
    (): Edge<TransferEdgeData>[] =>
      tables.map((view, index) => ({
        id: `line-${index}`,
        source: sourceNodeId(index),
        target: targetNodeId(index),
        type: 'transfer',
        // The moving dashes the Pipeline uses for a step that is running.
        animated: view.status === 'counting' || view.status === 'copying',
        focusable: false,
        data: { table: view },
      })),
    [tables],
  );

  // A long transfer: the view goes along with the table that is being copied.
  React.useEffect(() => {
    if (followedIndex >= 0) moveTo(followedIndex);
  }, [followedIndex, moveTo]);

  // A table asked for from the list. Last, so that it is the one in view
  // when the diagram opens on it.
  React.useEffect(() => {
    if (focus) moveTo(focus.index);
  }, [focus, moveTo]);

  // Opens on the first rows at a readable size, not on all of them at once.
  const fitViewOptions = React.useMemo(
    () => ({
      padding: 0.06,
      maxZoom: 1,
      nodes: [
        { id: SOURCE_HEADER_ID },
        { id: TARGET_HEADER_ID },
        ...tables
          .slice(0, ROWS_IN_VIEW)
          .flatMap((_, index) => [
            { id: sourceNodeId(index) },
            { id: targetNodeId(index) },
          ]),
      ],
    }),
    // Only how the diagram opens: later changes of the tables do not move it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  return (
    <Box
      sx={{
        height: '100%',
        width: '100%',
        // Motion is switched off where the system asks for less of it.
        '@media (prefers-reduced-motion: reduce)': {
          '& .transfer-motion': { display: 'none' },
          '& .react-flow__edge.animated path': { animation: 'none' },
        },
      }}
      data-testid="transfer-diagram"
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        nodesDraggable={false}
        nodesConnectable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        elementsSelectable={false}
        // Only what is in view is drawn: a transfer can have hundreds of tables.
        onlyRenderVisibleElements
        // The wheel moves along the tables; zooming is on the buttons and the pinch.
        panOnScroll
        zoomOnScroll={false}
        minZoom={0.1}
        maxZoom={1.5}
        // Not when it opens on a table: fitting would move the view off it.
        fitView={opensOn < 0}
        fitViewOptions={fitViewOptions}
        proOptions={{ hideAttribution: true }}
      >
        <Controls showInteractive={false} fitViewOptions={fitViewOptions} />
        <Background color={theme.palette.text.disabled} gap={16} />
      </ReactFlow>
    </Box>
  );
};

/**
 * A transfer as a picture: the tables of the source on the left, the
 * tables they land in on the right, and a line for each that says how far
 * it is.
 */
export const TransferDiagram: React.FC<DiagramProps> = ({
  source,
  target,
  tables,
  focus,
  follows,
}) => (
  <ReactFlowProvider>
    <Diagram
      source={source}
      target={target}
      tables={tables}
      focus={focus}
      follows={follows}
    />
  </ReactFlowProvider>
);
