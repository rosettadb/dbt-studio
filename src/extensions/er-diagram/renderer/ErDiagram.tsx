import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import ReactFlow, {
  Background,
  ControlButton,
  Controls,
  Edge,
  MarkerType,
  MiniMap,
  Node,
  NodeChange,
  NodeDragHandler,
  NodePositionChange,
  OnSelectionChangeParams,
  Panel,
  ReactFlowProvider,
  Viewport,
  XYPosition,
  getNodesBounds,
  useEdgesState,
  useNodesState,
  useReactFlow,
} from 'reactflow';
import dagre from 'dagre';
import { toPng } from 'html-to-image';
import { toast } from 'react-toastify';
import 'reactflow/dist/style.css';
import { Box, Tooltip, useTheme } from '@mui/material';
import { RestartAlt } from '@mui/icons-material';
import type { ErGraph, ErRelationship, ErTable } from './buildErGraph';
import {
  ER_HEADER_HEIGHT,
  ER_NODE_WIDTH,
  ER_ROW_HEIGHT,
  ER_TABLE_SELF_TARGET_HANDLE_ID,
  ER_TABLE_SOURCE_HANDLE_ID,
  ER_TABLE_TARGET_HANDLE_ID,
  ER_TABLE_COLOR,
  ER_VIEW_COLOR,
  ErTableNode,
  type ErTableNodeData,
  erSelfTargetHandleId,
  erSourceHandleId,
  erTargetHandleId,
} from './ErTableNode';
import { ErDiagramToolbar } from './ErDiagramToolbar';
import {
  type ErViewOptions,
  columnsForDetailLevel,
  hiddenErElements,
  linkedErElements,
  relatedErElements,
} from './erDiagramView';
import {
  loadErLayout,
  loadErViewOptions,
  saveErLayout,
  saveErViewOptions,
} from './erDiagramStorage';

const nodeTypes = { erTable: ErTableNode };

const GAP = 60;

// Fitting never zooms in past 120%, so small schemas open at the same
// readable size as a mid-sized one instead of blown up.
const FIT_VIEW_OPTIONS = { maxZoom: 1.2 };

// The exported picture is drawn at full size, and shrunk only when a side
// would pass this many pixels (browsers can't make much larger images).
const EXPORT_MAX_SIDE = 8000;
const EXPORT_PADDING = 40;

// How long Find table takes to center on a table, in milliseconds.
const FIND_TABLE_DURATION = 400;
// The zoom buttons and Find table move the view in an animation, even one
// of no length, which ends a frame or so later; the view is saved this many
// milliseconds after it should have ended.
const VIEW_SETTLE_DELAY = 100;

// Lowercase, and every run of spaces or characters other than letters,
// digits, `_`, `.` and `-` becomes one `-`, which also drops the ones
// Windows doesn't allow in file names: "DBT connection g-main" →
// "dbt-connection-g-main".
const exportFileName = (name: string) =>
  `${name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_.]+/gu, '-')
    .replace(/^-+|-+$/g, '')}-er-diagram.png`;

const tableHeight = (table: ErTable) =>
  ER_HEADER_HEIGHT + table.columns.length * ER_ROW_HEIGHT + 2;

// A group of linked tables whose dagre picture is more than this many times
// taller than wide has its columns folded.
const FOLD_WHEN_TALLER_THAN = 2;
// Folded groups, and the groups placed in rows, aim for this width to height,
// about the shape of a screen.
const TARGET_WIDTH_TO_HEIGHT = 1.6;

type LinkedGroup = { tables: ErTable[]; relationships: ErRelationship[] };
type GroupLayout = {
  width: number;
  height: number;
  positions: Map<string, XYPosition>;
};

/** Tables joined by lines, directly or through other tables, are one group. */
const linkedTableGroups = (graph: ErGraph): LinkedGroup[] => {
  const parentOf = new Map<string, string>();
  const groupRoot = (id: string): string => {
    const parent = parentOf.get(id) ?? id;
    if (parent === id) return id;
    const root = groupRoot(parent);
    parentOf.set(id, root);
    return root;
  };
  graph.relationships.forEach((r) => {
    const childRoot = groupRoot(r.childTableId);
    const parentRoot = groupRoot(r.parentTableId);
    if (childRoot !== parentRoot) parentOf.set(childRoot, parentRoot);
  });

  const groups = new Map<string, LinkedGroup>();
  const groupOf = (id: string) => {
    const root = groupRoot(id);
    let group = groups.get(root);
    if (!group) {
      group = { tables: [], relationships: [] };
      groups.set(root, group);
    }
    return group;
  };
  const linkedIds = new Set<string>();
  graph.relationships.forEach((r) => {
    linkedIds.add(r.parentTableId);
    linkedIds.add(r.childTableId);
    groupOf(r.childTableId).relationships.push(r);
  });
  graph.tables
    .filter((table) => linkedIds.has(table.id))
    .forEach((table) => groupOf(table.id).tables.push(table));
  return [...groups.values()];
};

/**
 * dagre lays a group out left to right, the tables pointed at on the left.
 * When many tables point at a few, dagre's columns get very long and the
 * group is a tall strip; then each long column is folded into several side
 * by side, in dagre's order, so the group is about screen-shaped.
 */
const layoutLinkedGroup = (group: LinkedGroup): GroupLayout => {
  const dagreGraph = new dagre.graphlib.Graph();
  dagreGraph.setDefaultEdgeLabel(() => ({}));
  dagreGraph.setGraph({ rankdir: 'LR', nodesep: GAP, ranksep: GAP * 2 });
  group.tables.forEach((table) =>
    dagreGraph.setNode(table.id, {
      width: ER_NODE_WIDTH,
      height: tableHeight(table),
    }),
  );
  group.relationships.forEach((r) =>
    dagreGraph.setEdge(r.parentTableId, r.childTableId),
  );
  dagre.layout(dagreGraph);

  const positions = new Map<string, XYPosition>();
  const { width = 0, height = 0 } = dagreGraph.graph();
  if (height <= width * FOLD_WHEN_TALLER_THAN) {
    group.tables.forEach((table) => {
      const { x, y } = dagreGraph.node(table.id);
      positions.set(table.id, {
        x: x - ER_NODE_WIDTH / 2,
        y: y - tableHeight(table) / 2,
      });
    });
    return { width, height, positions };
  }

  // dagre's columns left to right, each one's tables top to bottom. Every
  // table of a column has the same middle, as they are all as wide.
  const columnsByMiddle = new Map<number, ErTable[]>();
  group.tables.forEach((table) => {
    const middle = Math.round(dagreGraph.node(table.id).x);
    const column = columnsByMiddle.get(middle) ?? [];
    column.push(table);
    columnsByMiddle.set(middle, column);
  });
  const columns = [...columnsByMiddle.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, column]) =>
      column.sort((a, b) => dagreGraph.node(a.id).y - dagreGraph.node(b.id).y),
    );

  // With every table stacked in one column, folding it at this height gives
  // about the target shape.
  const stackedHeight = group.tables.reduce(
    (sum, table) => sum + tableHeight(table) + GAP,
    0,
  );
  const foldHeight = Math.max(
    ...group.tables.map(tableHeight),
    Math.sqrt((stackedHeight * (ER_NODE_WIDTH + GAP)) / TARGET_WIDTH_TO_HEIGHT),
  );

  let left = 0;
  let groupHeight = 0;
  columns.forEach((column) => {
    let top = 0;
    column.forEach((table) => {
      if (top > 0 && top + tableHeight(table) > foldHeight) {
        left += ER_NODE_WIDTH + GAP;
        top = 0;
      }
      positions.set(table.id, { x: left, y: top });
      groupHeight = Math.max(groupHeight, top + tableHeight(table));
      top += tableHeight(table) + GAP;
    });
    left += ER_NODE_WIDTH + GAP * 2;
  });
  return { width: left - GAP * 2, height: groupHeight, positions };
};

/**
 * Each group of linked tables is laid out on its own, and the groups are
 * placed in rows like words on a page, the biggest first. Tables without
 * lines go in a grid underneath, so a schema with no relationships is not
 * one very tall column.
 */
const layoutTables = (graph: ErGraph): Node<ErTable>[] => {
  const positions = new Map<string, XYPosition>();
  let bottom = 0;

  const groupLayouts = linkedTableGroups(graph)
    .map(layoutLinkedGroup)
    .sort((a, b) => b.width * b.height - a.width * a.height);
  if (groupLayouts.length > 0) {
    const area = groupLayouts.reduce(
      (sum, group) => sum + (group.width + GAP * 2) * (group.height + GAP * 2),
      0,
    );
    const rowWidth = Math.max(
      ...groupLayouts.map((group) => group.width),
      Math.sqrt(area * TARGET_WIDTH_TO_HEIGHT),
    );
    let left = 0;
    let rowTop = 0;
    let rowHeight = 0;
    groupLayouts.forEach((group) => {
      if (left > 0 && left + group.width > rowWidth) {
        rowTop += rowHeight + GAP * 2;
        left = 0;
        rowHeight = 0;
      }
      group.positions.forEach((position, id) =>
        positions.set(id, { x: position.x + left, y: position.y + rowTop }),
      );
      left += group.width + GAP * 2;
      rowHeight = Math.max(rowHeight, group.height);
    });
    bottom = rowTop + rowHeight + GAP * 2;
  }

  const unlinked = graph.tables.filter((table) => !positions.has(table.id));
  const perRow = Math.max(1, Math.ceil(Math.sqrt(unlinked.length)));
  let rowTop = bottom;
  for (let start = 0; start < unlinked.length; start += perRow) {
    const row = unlinked.slice(start, start + perRow);
    const y = rowTop;
    row.forEach((table, index) =>
      positions.set(table.id, { x: index * (ER_NODE_WIDTH + GAP), y }),
    );
    rowTop += Math.max(...row.map(tableHeight)) + GAP;
  }

  return graph.tables.map((table) => ({
    id: table.id,
    type: 'erTable',
    data: table,
    position: positions.get(table.id) ?? { x: 0, y: 0 },
  }));
};

type Props = {
  graph: ErGraph;
  /** Table to highlight, e.g. the one whose page this is on. */
  focusTableId?: string;
  /** Start of the exported file's name, e.g. the schema: `<name>-er-diagram.png`. */
  exportName?: string;
  /**
   * Where zoom, dragged tables and hidden tables are remembered (see
   * `erLayoutKey`). Without it nothing is remembered.
   */
  layoutKey?: string;
  /**
   * The connection or DuckLake instance whose view choices (detail level,
   * guessed lines, views) are used and remembered.
   */
  viewOptionsKey?: string;
};

type CanvasProps = Omit<Props, 'viewOptionsKey'> & {
  options: ErViewOptions;
  onOptionsChange: (options: ErViewOptions) => void;
};

const ErDiagramCanvas: React.FC<CanvasProps> = ({
  graph,
  focusTableId,
  exportName,
  layoutKey,
  options,
  onOptionsChange,
}) => {
  const theme = useTheme();
  const { setCenter, getNodes, getViewport, fitView } = useReactFlow();
  const containerRef = useRef<HTMLDivElement>(null);
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);
  // What was remembered last time, read once. New tables get their
  // automatic place. Entries for tables missing from this load are kept
  // apart and saved back, so a load that lists fewer tables loses nothing.
  const [savedLayout] = useState(() => {
    const saved = layoutKey ? loadErLayout(layoutKey) : null;
    if (!saved) return null;
    const tableIds = new Set(graph.tables.map((table) => table.id));
    const positions = Object.entries(saved.positions ?? {});
    const hiddenIds = saved.hiddenTableIds ?? [];
    return {
      viewport: saved.viewport,
      positions: Object.fromEntries(
        positions.filter(([id]) => tableIds.has(id)),
      ),
      hiddenTableIds: hiddenIds.filter((id) => tableIds.has(id)),
      otherPositions: Object.fromEntries(
        positions.filter(([id]) => !tableIds.has(id)),
      ),
      otherHiddenTableIds: hiddenIds.filter((id) => !tableIds.has(id)),
    };
  });
  // Cleared by Reset layout, which starts the schema over.
  const otherTablesLayout = useRef({
    positions: savedLayout?.otherPositions ?? {},
    hiddenTableIds: savedLayout?.otherHiddenTableIds ?? [],
  });
  // Where the user dragged tables; the rest keep their automatic place.
  const [movedPositions, setMovedPositions] = useState<
    Record<string, XYPosition>
  >(() => savedLayout?.positions ?? {});
  // Tables the user hid one by one.
  const [hiddenTableIds, setHiddenTableIds] = useState<Set<string>>(
    () => new Set(savedLayout?.hiddenTableIds),
  );
  const [viewport, setViewport] = useState<Viewport | undefined>(
    savedLayout?.viewport,
  );
  // Set by Reset layout: fit the view once the tables are back in place.
  const [fitRequested, setFitRequested] = useState(false);

  // Saved when a drag or zoom ends or a table is hidden, never mid-move.
  // Not on opening, so a schema only looked at leaves nothing stored.
  const isFirstLayoutRun = useRef(true);
  useEffect(() => {
    if (isFirstLayoutRun.current) {
      isFirstLayoutRun.current = false;
      return;
    }
    if (!layoutKey) return;
    saveErLayout(layoutKey, {
      viewport,
      positions: { ...otherTablesLayout.current.positions, ...movedPositions },
      hiddenTableIds: [
        ...otherTablesLayout.current.hiddenTableIds,
        ...Array.from(hiddenTableIds),
      ],
    });
  }, [layoutKey, viewport, movedPositions, hiddenTableIds]);
  // The clicked table: it and its links stay bright, the rest fades.
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  // The clicked line: it and its two tables stay bright, the rest fades.
  // Only a table or a line is clicked, never both.
  const [selectedRelationshipId, setSelectedRelationshipId] = useState<
    string | null
  >(null);

  // The tables with only the rows the detail level shows.
  const shownGraph = useMemo(
    () => columnsForDetailLevel(graph, options.detailLevel),
    [graph, options.detailLevel],
  );
  // Laid out with all columns at every detail level, so Keys only and
  // Names only keep the same arrangement: boxes only get shorter in place,
  // which can't make them overlap. Laying out is the slow part, so it runs
  // only when the tables change.
  const autoLayout = useMemo(() => layoutTables(graph), [graph]);
  // Hidden, not removed, so switching something off moves no table.
  const hidden = useMemo(
    () => hiddenErElements(graph, options, hiddenTableIds),
    [graph, options, hiddenTableIds],
  );
  // A hidden table can't stay clicked.
  const shownSelectedId =
    selectedTableId && !hidden.tableIds.has(selectedTableId)
      ? selectedTableId
      : null;
  // Nor can a hidden line.
  const shownSelectedRelationshipId =
    selectedRelationshipId &&
    !hidden.relationshipIds.has(selectedRelationshipId)
      ? selectedRelationshipId
      : null;
  const related = useMemo(() => {
    if (shownSelectedId) {
      return relatedErElements(graph, shownSelectedId, hidden.relationshipIds);
    }
    if (shownSelectedRelationshipId) {
      return linkedErElements(graph, shownSelectedRelationshipId);
    }
    return null;
  }, [graph, shownSelectedId, shownSelectedRelationshipId, hidden]);

  const hideTable = useCallback((tableId: string) => {
    setHiddenTableIds((ids) => new Set(ids).add(tableId));
    // Or Show all would bring it back still clicked.
    setSelectedTableId((id) => (id === tableId ? null : id));
  }, []);

  const flowNodes = useMemo<Node<ErTableNodeData>[]>(() => {
    const selfLoopColumns = new Map<string, Set<string>>();
    graph.relationships.forEach((r) => {
      if (r.parentTableId !== r.childTableId) return;
      const columns = selfLoopColumns.get(r.childTableId) ?? new Set();
      columns.add(r.childColumn);
      selfLoopColumns.set(r.childTableId, columns);
    });
    const shownTables = new Map(
      shownGraph.tables.map((table) => [table.id, table]),
    );
    // The list starts at the clicked table and goes on round: lines come
    // before tables in the page, so Shift+Tab from it lands on its lines,
    // and Tab still goes on to the next table. React Flow raises the
    // clicked table anyway, so the order changes nothing that is drawn.
    const clickedIndex = autoLayout.findIndex(
      (node) => node.id === shownSelectedId,
    );
    const tablesInTabOrder =
      clickedIndex > 0
        ? [
            ...autoLayout.slice(clickedIndex),
            ...autoLayout.slice(0, clickedIndex),
          ]
        : autoLayout;
    return tablesInTabOrder.map((node) => ({
      ...node,
      position: movedPositions[node.id] ?? node.position,
      hidden: hidden.tableIds.has(node.id),
      // React Flow's own selection matches the clicked table, so Enter,
      // Space and Escape on a focused table work like a click.
      selected: node.id === shownSelectedId,
      data: {
        // The rows this detail level shows.
        ...(shownTables.get(node.id) ?? node.data),
        isFocus: node.id === focusTableId,
        selfLoopColumns: selfLoopColumns.get(node.id),
        isSelected: node.id === shownSelectedId,
        isLinkEnd:
          !!shownSelectedRelationshipId && !!related?.tableIds.has(node.id),
        isDimmed: !!related && !related.tableIds.has(node.id),
        onHide: hideTable,
      },
    }));
  }, [
    graph,
    shownGraph,
    autoLayout,
    movedPositions,
    hidden,
    focusTableId,
    shownSelectedId,
    shownSelectedRelationshipId,
    related,
    hideTable,
  ]);

  const flowEdges = useMemo<Edge[]>(() => {
    const realColor = theme.palette.primary.main;
    const guessedColor = theme.palette.text.secondary;
    // A line attaches to its column's row, or to the table's header when
    // the detail level hides that row.
    const shownColumns = new Map(
      shownGraph.tables.map((table) => [
        table.id,
        new Set(table.columns.map((column) => column.name)),
      ]),
    );
    const isShown = (tableId: string, column: string) =>
      !!shownColumns.get(tableId)?.has(column);
    const tableNames = new Map(
      graph.tables.map((table) => [table.id, table.name]),
    );
    return graph.relationships.map((r) => {
      const color = r.inferred ? guessedColor : realColor;
      const isRelated = !!related?.relationshipIds.has(r.id);
      // A table pointing at itself loops on its right side.
      const isSelfLoop = r.parentTableId === r.childTableId;
      let targetHandle: string;
      if (isShown(r.childTableId, r.childColumn)) {
        targetHandle = isSelfLoop
          ? erSelfTargetHandleId(r.childColumn)
          : erTargetHandleId(r.childColumn);
      } else {
        targetHandle = isSelfLoop
          ? ER_TABLE_SELF_TARGET_HANDLE_ID
          : ER_TABLE_TARGET_HANDLE_ID;
      }
      return {
        id: r.id,
        source: r.parentTableId,
        sourceHandle: isShown(r.parentTableId, r.parentColumn)
          ? erSourceHandleId(r.parentColumn)
          : ER_TABLE_SOURCE_HANDLE_ID,
        target: r.childTableId,
        targetHandle,
        hidden: hidden.relationshipIds.has(r.id),
        // React Flow's own selection matches the clicked line, so clicking
        // a table after it reports the line as no longer clicked.
        selected: r.id === shownSelectedRelationshipId,
        // Only the clicked table's lines, or the clicked line, take
        // keyboard focus, so Tab still goes table to table. Shift+Tab from
        // the clicked table reaches them (see flowNodes).
        focusable: isRelated,
        ariaLabel: `${tableNames.get(r.childTableId)}.${r.childColumn} → ${tableNames.get(r.parentTableId)}.${r.parentColumn}`,
        type: 'smoothstep',
        // The arrow points at the table that holds the key.
        markerStart: { type: MarkerType.ArrowClosed, color },
        style: {
          stroke: color,
          strokeWidth: isRelated ? 2.5 : 1.5,
          strokeDasharray: r.inferred ? '6 4' : undefined,
          opacity: related && !isRelated ? 0.15 : 1,
        },
        // The clicked table's lines, or the clicked line, say which columns
        // they join.
        label: isRelated ? `${r.childColumn} → ${r.parentColumn}` : undefined,
        labelStyle: { fontSize: 11, fill: theme.palette.text.primary },
        labelBgStyle: { fill: theme.palette.background.paper },
        labelBgPadding: [4, 2] as [number, number],
        zIndex: isRelated ? 1 : 0,
      };
    });
  }, [
    graph,
    shownGraph,
    hidden,
    shownSelectedRelationshipId,
    related,
    theme.palette.primary.main,
    theme.palette.text.secondary,
    theme.palette.text.primary,
    theme.palette.background.paper,
  ]);

  // Apart, so a theme change recolours the lines without touching tables.
  useEffect(() => {
    setNodes(flowNodes);
  }, [flowNodes, setNodes]);
  useEffect(() => {
    setEdges(flowEdges);
  }, [flowEdges, setEdges]);

  const resetLayout = useCallback(() => {
    otherTablesLayout.current = { positions: {}, hiddenTableIds: [] };
    setMovedPositions({});
    setHiddenTableIds(new Set());
    setSelectedTableId(null);
    setSelectedRelationshipId(null);
    setViewport(undefined);
    setFitRequested(true);
  }, []);
  useEffect(() => {
    // Wait until React Flow has the tables in their automatic place.
    if (!fitRequested || nodes !== flowNodes) return;
    setFitRequested(false);
    window.requestAnimationFrame(() =>
      fitView({ ...FIT_VIEW_OPTIONS, duration: 300 }),
    );
  }, [fitRequested, nodes, flowNodes, fitView]);

  // A table moved with the arrow keys is remembered like a dragged one.
  // React Flow reports it as a move that isn't a drag; a drag's moves come
  // with dragging set, and its end with no position.
  const handleNodesChange = useCallback(
    (changes: NodeChange[]) => {
      onNodesChange(changes);
      const keyboardMoves = changes.filter(
        (change): change is NodePositionChange & { position: XYPosition } =>
          change.type === 'position' && !change.dragging && !!change.position,
      );
      if (keyboardMoves.length === 0) return;
      setMovedPositions((moved) => {
        const next = { ...moved };
        keyboardMoves.forEach((change) => {
          next[change.id] = change.position;
        });
        return next;
      });
    },
    [onNodesChange],
  );

  const handleNodeDragStop = useCallback<NodeDragHandler>(
    (_, __, draggedNodes) => {
      setMovedPositions((moved) => {
        const next = { ...moved };
        draggedNodes.forEach((node) => {
          next[node.id] = node.position;
        });
        return next;
      });
    },
    [],
  );

  // The zoom buttons and Find table move the view without React Flow's
  // onMoveEnd, so they save the view themselves once it has settled.
  const viewportSaveTimer = useRef<number>();
  useEffect(() => () => window.clearTimeout(viewportSaveTimer.current), []);
  const saveViewportAfter = useCallback(
    (moveDuration: number) => {
      window.clearTimeout(viewportSaveTimer.current);
      viewportSaveTimer.current = window.setTimeout(
        () => setViewport(getViewport()),
        moveDuration + VIEW_SETTLE_DELAY,
      );
    },
    [getViewport],
  );
  const saveViewportAfterZoomButton = useCallback(
    () => saveViewportAfter(0),
    [saveViewportAfter],
  );

  // Keyboard selection and Escape go through React Flow's selection.
  const handleSelectionChange = useCallback(
    ({
      nodes: selectedNodes,
      edges: selectedEdges,
    }: OnSelectionChangeParams) => {
      setSelectedTableId(selectedNodes[0]?.id ?? null);
      // A box around tables also selects their lines; the table wins, so
      // a table and a line are never clicked together.
      setSelectedRelationshipId(
        selectedNodes.length > 0 ? null : (selectedEdges[0]?.id ?? null),
      );
    },
    [],
  );

  // Find table: show it if hidden, click it, and center on it. Its size is
  // known from the layout, so this works even before it was ever drawn.
  const findTable = useCallback(
    (tableId: string) => {
      const node = flowNodes.find((n) => n.id === tableId);
      if (!node) return;
      setHiddenTableIds((ids) => {
        if (!ids.has(tableId)) return ids;
        const next = new Set(ids);
        next.delete(tableId);
        return next;
      });
      if (!options.showViews && node.data.isView) {
        onOptionsChange({ ...options, showViews: true });
      }
      setSelectedTableId(tableId);
      setSelectedRelationshipId(null);
      setCenter(
        node.position.x + ER_NODE_WIDTH / 2,
        node.position.y + tableHeight(node.data) / 2,
        { zoom: 1, duration: FIND_TABLE_DURATION },
      );
      saveViewportAfter(FIND_TABLE_DURATION);
    },
    [flowNodes, options, onOptionsChange, setCenter, saveViewportAfter],
  );

  // The shown tables and lines, as they look now, at full size.
  const exportPng = useCallback(async () => {
    const viewportElement = containerRef.current?.querySelector<HTMLElement>(
      '.react-flow__viewport',
    );
    const shownNodes = getNodes().filter((node) => !node.hidden);
    if (!viewportElement || shownNodes.length === 0) return;
    const bounds = getNodesBounds(shownNodes);
    const scale = Math.min(
      1,
      EXPORT_MAX_SIDE /
        (Math.max(bounds.width, bounds.height) + EXPORT_PADDING * 2),
    );
    const width = Math.ceil((bounds.width + EXPORT_PADDING * 2) * scale);
    const height = Math.ceil((bounds.height + EXPORT_PADDING * 2) * scale);
    try {
      const dataUrl = await toPng(viewportElement, {
        backgroundColor: theme.palette.background.default,
        width,
        height,
        pixelRatio: 1,
        style: {
          width: `${width}px`,
          height: `${height}px`,
          transform: `translate(${(EXPORT_PADDING - bounds.x) * scale}px, ${
            (EXPORT_PADDING - bounds.y) * scale
          }px) scale(${scale})`,
        },
      });
      // The Save window picks the folder; the popup says where it went.
      const result = await window.electron.ipcRenderer.invoke(
        'utils:saveBase64File',
        {
          data: dataUrl.split(',')[1],
          options: {
            title: 'Export ER diagram as PNG',
            defaultPath: exportFileName(exportName ?? 'diagram'),
            filters: [{ name: 'PNG Images', extensions: ['png'] }],
          },
        },
      );
      if (result.canceled) return;
      toast.success(`ER diagram saved to ${result.filePath}`);
    } catch (error) {
      toast.error(
        `Could not export the diagram: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }, [getNodes, exportName, theme.palette.background.default]);

  const findTableOptions = useMemo(
    () =>
      [...graph.tables]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((table) => ({ id: table.id, name: table.name })),
    [graph],
  );

  return (
    <Box
      ref={containerRef}
      // Focused by a click on empty space, so Tab goes on to the tables.
      tabIndex={-1}
      sx={{
        height: '100%',
        width: '100%',
        outline: 'none',
        // React Flow hides the focus outline of custom table boxes.
        '& .react-flow__node-erTable:focus-visible': {
          outline: `2px solid ${theme.palette.primary.main}`,
          outlineOffset: 2,
          borderRadius: 1,
        },
        // A focused line glows; its own colour hides React Flow's focus look.
        '& .react-flow__edge:focus-visible .react-flow__edge-path': {
          filter: `drop-shadow(0 0 3px ${theme.palette.primary.main})`,
        },
      }}
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={handleNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeDragStop={handleNodeDragStop}
        onNodeClick={(_, node) => {
          setSelectedTableId(node.id);
          setSelectedRelationshipId(null);
        }}
        onEdgeClick={(_, edge) => {
          setSelectedRelationshipId(edge.id);
          setSelectedTableId(null);
        }}
        onPaneClick={() => {
          setSelectedTableId(null);
          setSelectedRelationshipId(null);
          // Dragging the view keeps the click from moving keyboard focus.
          containerRef.current?.focus({ preventScroll: true });
        }}
        onSelectionChange={handleSelectionChange}
        // Dragging a table moves it without clicking it.
        selectNodesOnDrag={false}
        nodeTypes={nodeTypes}
        nodesConnectable={false}
        // Tab goes from table to table, not through every line first.
        edgesFocusable={false}
        // Backspace would remove the clicked table from the diagram.
        deleteKeyCode={null}
        minZoom={0.05}
        // The remembered zoom and position, or fit everything the first time.
        fitView={!savedLayout?.viewport}
        defaultViewport={savedLayout?.viewport}
        onMoveEnd={(_, movedViewport) => setViewport(movedViewport)}
        fitViewOptions={FIT_VIEW_OPTIONS}
        proOptions={{ hideAttribution: true }}
      >
        <Panel position="top-right">
          <ErDiagramToolbar
            options={options}
            onOptionsChange={onOptionsChange}
            tables={findTableOptions}
            onFindTable={findTable}
            hiddenCount={hiddenTableIds.size}
            onShowAll={() => setHiddenTableIds(new Set())}
            onExport={exportPng}
          />
        </Panel>
        <Controls
          showInteractive={false}
          fitViewOptions={FIT_VIEW_OPTIONS}
          onZoomIn={saveViewportAfterZoomButton}
          onZoomOut={saveViewportAfterZoomButton}
          onFitView={saveViewportAfterZoomButton}
        >
          {/* The span holds the tooltip: ControlButton can't take a ref. */}
          <Tooltip title="Reset layout" placement="right">
            <span>
              <ControlButton aria-label="Reset layout" onClick={resetLayout}>
                <RestartAlt style={{ maxWidth: 14, maxHeight: 14 }} />
              </ControlButton>
            </span>
          </Tooltip>
        </Controls>
        <Background color={theme.palette.text.disabled} gap={16} />
        <MiniMap
          pannable
          zoomable
          nodeColor={(node) =>
            node.data?.isView ? ER_VIEW_COLOR : ER_TABLE_COLOR
          }
          maskColor={
            theme.palette.mode === 'dark'
              ? 'rgba(0, 0, 0, 0.6)'
              : 'rgba(255, 255, 255, 0.6)'
          }
          style={{ backgroundColor: theme.palette.background.paper }}
        />
      </ReactFlow>
    </Box>
  );
};

/**
 * React Flow fits the view only when it first shows its tables, so a new set
 * of tables (another schema, or a refresh that added one) starts a fresh
 * canvas, which reads what was remembered and fits again unless a zoom was.
 * The view choices live out here, so they stay.
 */
const ErDiagramWithViewOptions: React.FC<Props> = ({
  graph,
  focusTableId,
  exportName,
  layoutKey,
  viewOptionsKey,
}) => {
  const [options, setOptions] = useState(() =>
    loadErViewOptions(viewOptionsKey),
  );
  useEffect(() => {
    saveErViewOptions(options, viewOptionsKey);
  }, [options, viewOptionsKey]);
  return (
    <ReactFlowProvider
      key={JSON.stringify([layoutKey, graph.tables.map((table) => table.id)])}
    >
      <ErDiagramCanvas
        graph={graph}
        focusTableId={focusTableId}
        exportName={exportName}
        layoutKey={layoutKey}
        options={options}
        onOptionsChange={setOptions}
      />
    </ReactFlowProvider>
  );
};

/**
 * A fresh start per connection or instance, so one's view choices are never
 * shown, or remembered, for another.
 */
export const ErDiagram: React.FC<Props> = ({ viewOptionsKey, ...props }) => (
  <ErDiagramWithViewOptions
    key={viewOptionsKey ?? ''}
    viewOptionsKey={viewOptionsKey}
    // eslint-disable-next-line react/jsx-props-no-spreading
    {...props}
  />
);
