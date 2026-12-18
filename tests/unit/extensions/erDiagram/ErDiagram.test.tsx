import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { ErDiagram } from '../../../../src/extensions/er-diagram/renderer/ErDiagram';
import {
  buildErGraph,
  type ErColumnInput,
  type ErGraph,
  type ErTableInput,
} from '../../../../src/extensions/er-diagram/renderer/buildErGraph';
import {
  ER_HEADER_HEIGHT,
  ER_NODE_WIDTH,
  ER_ROW_HEIGHT,
} from '../../../../src/extensions/er-diagram/renderer/ErTableNode';
import {
  erLayoutKey,
  loadErLayout,
  saveErLayout,
} from '../../../../src/extensions/er-diagram/renderer/erDiagramStorage';

// React Flow can't measure or draw in jsdom. The stub keeps the props the
// diagram gives it, so the tests can read the tables and lines and call
// its handlers like a click would.
const mockFlow: { props: any } = { props: null };
const mockSetCenter = jest.fn();
const mockFitView = jest.fn();
const mockGetViewport = jest.fn();
const mockToPng = jest.fn();

jest.mock('reactflow', () => {
  // eslint-disable-next-line global-require
  const ReactInMock = require('react');
  const Passthrough = ({ children }: { children?: React.ReactNode }) =>
    ReactInMock.createElement(ReactInMock.Fragment, null, children);
  const useListState = (initial: unknown[]) => {
    const [list, setList] = ReactInMock.useState(initial);
    return [list, setList, jest.fn()];
  };
  return {
    __esModule: true,
    default: (props: any) => {
      mockFlow.props = props;
      return ReactInMock.createElement(
        'div',
        { 'data-testid': 'flow' },
        ReactInMock.createElement('div', {
          className: 'react-flow__viewport',
        }),
        props.children,
      );
    },
    ReactFlowProvider: Passthrough,
    Panel: Passthrough,
    // The zoom and fit buttons only call back, like React Flow's after it
    // moved the view.
    Controls: ({ children, onZoomIn, onZoomOut, onFitView }: any) =>
      ReactInMock.createElement(
        ReactInMock.Fragment,
        null,
        [
          ['Zoom in', onZoomIn],
          ['Zoom out', onZoomOut],
          ['Fit view', onFitView],
        ].map(([label, onClick]) =>
          ReactInMock.createElement(
            'button',
            { key: label, type: 'button', onClick },
            label,
          ),
        ),
        children,
      ),
    Background: () => null,
    MiniMap: () =>
      ReactInMock.createElement('div', { 'data-testid': 'mini-map' }),
    ControlButton: ({ children, ...props }: any) =>
      ReactInMock.createElement(
        'button',
        { type: 'button', ...props },
        children,
      ),
    Handle: () => null,
    NodeToolbar: Passthrough,
    Position: { Left: 'left', Right: 'right', Top: 'top' },
    MarkerType: { ArrowClosed: 'arrowclosed' },
    useNodesState: useListState,
    useEdgesState: useListState,
    useUpdateNodeInternals: () => jest.fn(),
    useReactFlow: () => ({
      setCenter: mockSetCenter,
      fitView: mockFitView,
      getViewport: () => mockGetViewport(),
      getNodes: () =>
        mockFlow.props.nodes.map((node: any) => ({
          ...node,
          width: 260,
          height: 100,
        })),
    }),
    getNodesBounds: () => ({ x: 0, y: 0, width: 600, height: 300 }),
  };
});

jest.mock('html-to-image', () => ({
  toPng: (...args: unknown[]) => mockToPng(...args),
}));

const mockToastSuccess = jest.fn();
const mockToastError = jest.fn();
jest.mock('react-toastify', () => ({
  toast: {
    success: (...args: unknown[]) => mockToastSuccess(...args),
    error: (...args: unknown[]) => mockToastError(...args),
  },
}));

const theme = createTheme();
const wrap = (ui: React.ReactElement) =>
  render(<ThemeProvider theme={theme}>{ui}</ThemeProvider>);

const col = (name: string, extra: Partial<ErColumnInput> = {}) => ({
  name,
  typeName: 'INTEGER',
  ...extra,
});
const table = (
  name: string,
  columns: ErColumnInput[],
  extra: Partial<ErTableInput> = {},
): ErTableInput => ({ name, schema: 'main', columns, ...extra });
const fk = (tableName: string) => ({
  foreignKeys: [
    {
      primaryTableSchema: 'main',
      primaryTableName: tableName,
      primaryColumnName: 'id',
    },
  ],
});

// customers ← orders (real key), orders ← payments (matched by name), a
// view, a table pointing at itself, and a table with no lines.
const graph = buildErGraph([
  table('customers', [col('id', { primaryKey: true }), col('name')]),
  table('orders', [
    col('id', { primaryKey: true }),
    col('customer_id', fk('customers')),
  ]),
  table('payments', [col('order_id')]),
  table('order_summary', [col('order_id')], { type: 'VIEW' }),
  table('employees', [
    col('id', { primaryKey: true }),
    col('manager_id', fk('employees')),
  ]),
  table('notes', [col('text')]),
]);

const id = (name: string) => `main.${name}`;
const nodeOf = (name: string) =>
  mockFlow.props.nodes.find((node: any) => node.id === id(name));
const edgeFrom = (child: string) =>
  mockFlow.props.edges.find((edge: any) => edge.target === id(child));
const clickTable = (name: string) =>
  act(() => mockFlow.props.onNodeClick({}, { id: id(name) }));
const clickLineTo = (child: string) =>
  act(() => mockFlow.props.onEdgeClick({}, edgeFrom(child)));

describe('ErDiagram', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockSetCenter.mockClear();
    mockFitView.mockClear();
    mockGetViewport.mockReset();
    mockToPng.mockReset();
    mockToastSuccess.mockClear();
    mockToastError.mockClear();
  });

  it('draws every table and line, joining column rows', () => {
    wrap(<ErDiagram graph={graph} />);

    expect(mockFlow.props.nodes).toHaveLength(6);
    expect(mockFlow.props.edges).toHaveLength(4);
    expect(edgeFrom('orders')).toMatchObject({
      source: id('customers'),
      sourceHandle: 'id::source',
      targetHandle: 'customer_id::target',
      hidden: false,
    });
  });

  it('loops a table pointing at itself on its right side', () => {
    wrap(<ErDiagram graph={graph} />);

    expect(edgeFrom('employees')).toMatchObject({
      source: id('employees'),
      sourceHandle: 'id::source',
      targetHandle: 'manager_id::self-target',
    });
    expect(Array.from(nodeOf('employees').data.selfLoopColumns ?? [])).toEqual([
      'manager_id',
    ]);
    expect(nodeOf('orders').data.selfLoopColumns).toBeUndefined();
  });

  it("doesn't let Backspace remove a table", () => {
    wrap(<ErDiagram graph={graph} />);

    expect(mockFlow.props.deleteKeyCode).toBeNull();
  });

  describe('layout', () => {
    type TableBox = {
      id: string;
      left: number;
      top: number;
      right: number;
      bottom: number;
    };

    // Each table's box as drawn, from its place and its number of columns.
    const tableBoxes = (layoutGraph: ErGraph): TableBox[] => {
      const columnCount = new Map(
        layoutGraph.tables.map((t) => [t.id, t.columns.length]),
      );
      return mockFlow.props.nodes.map((node: any) => ({
        id: node.id,
        left: node.position.x,
        top: node.position.y,
        right: node.position.x + ER_NODE_WIDTH,
        bottom:
          node.position.y +
          ER_HEADER_HEIGHT +
          columnCount.get(node.id)! * ER_ROW_HEIGHT +
          2,
      }));
    };
    const boxOf = (boxes: TableBox[], name: string) =>
      boxes.find((box) => box.id === id(name))!;

    // One table that 199 others point at, as in a large real schema.
    const hubGraph = buildErGraph([
      table('customers', [col('id', { primaryKey: true }), col('name')]),
      ...Array.from({ length: 199 }, (_, index) =>
        table(`orders_${index}`, [
          col('id', { primaryKey: true }),
          col('customer_id', fk('customers')),
          ...Array.from({ length: index % 5 }, (__, extra) =>
            col(`note_${extra}`),
          ),
        ]),
      ),
    ]);

    it('fits a large schema around one table into a screen-like shape, not a tall strip', () => {
      wrap(<ErDiagram graph={hubGraph} />);
      const boxes = tableBoxes(hubGraph);

      const width =
        Math.max(...boxes.map((box) => box.right)) -
        Math.min(...boxes.map((box) => box.left));
      const height =
        Math.max(...boxes.map((box) => box.bottom)) -
        Math.min(...boxes.map((box) => box.top));
      expect(height).toBeLessThanOrEqual(width * 2);
    });

    it('never puts one table on top of another', () => {
      wrap(<ErDiagram graph={hubGraph} />);
      const boxes = tableBoxes(hubGraph);

      const overlapping = boxes.flatMap((a, index) =>
        boxes
          .slice(index + 1)
          .filter(
            (b) =>
              a.left < b.right &&
              b.left < a.right &&
              a.top < b.bottom &&
              b.top < a.bottom,
          )
          .map((b) => `${a.id} and ${b.id}`),
      );
      expect(overlapping).toEqual([]);
    });

    it('keeps a small chain of tables in one row, left to right', () => {
      wrap(<ErDiagram graph={graph} />);
      const boxes = tableBoxes(graph);

      const customers = boxOf(boxes, 'customers');
      const orders = boxOf(boxes, 'orders');
      const payments = boxOf(boxes, 'payments');
      expect(customers.right).toBeLessThan(orders.left);
      expect(orders.right).toBeLessThan(payments.left);
      expect(customers.top).toBeLessThan(orders.bottom);
      expect(orders.top).toBeLessThan(payments.bottom);
    });

    it('places many separate groups of tables in rows, not one tall column', () => {
      // 12 pairs of tables, each pair joined by a line and apart from the rest.
      const manyGroups = buildErGraph(
        Array.from({ length: 12 }, (_, index) => [
          table(`parent_${index}`, [col('id', { primaryKey: true })]),
          table(`child_${index}`, [
            col('id', { primaryKey: true }),
            col('parent_ref', fk(`parent_${index}`)),
          ]),
        ]).flat(),
      );
      wrap(<ErDiagram graph={manyGroups} />);
      const boxes = tableBoxes(manyGroups);

      const lefts = new Set(
        Array.from({ length: 12 }, (_, index) =>
          Math.round(boxOf(boxes, `parent_${index}`).left),
        ),
      );
      expect(lefts.size).toBeGreaterThan(1);
      const width =
        Math.max(...boxes.map((box) => box.right)) -
        Math.min(...boxes.map((box) => box.left));
      const height =
        Math.max(...boxes.map((box) => box.bottom)) -
        Math.min(...boxes.map((box) => box.top));
      expect(height).toBeLessThanOrEqual(width * 2);
    });

    it('puts tables without lines underneath the linked ones', () => {
      wrap(<ErDiagram graph={graph} />);
      const boxes = tableBoxes(graph);

      const linkedBottom = Math.max(
        ...['customers', 'orders', 'payments', 'employees'].map(
          (name) => boxOf(boxes, name).bottom,
        ),
      );
      expect(boxOf(boxes, 'notes').top).toBeGreaterThan(linkedBottom);
    });
  });

  describe('detail level', () => {
    it('keeps only key and linked columns for keys only', () => {
      wrap(<ErDiagram graph={graph} />);

      fireEvent.click(screen.getByRole('button', { name: 'Keys only' }));

      expect(
        nodeOf('customers').data.columns.map((c: { name: string }) => c.name),
      ).toEqual(['id']);
    });

    it('joins lines to the table headers for names only', () => {
      wrap(<ErDiagram graph={graph} />);

      fireEvent.click(screen.getByRole('button', { name: 'Names only' }));

      expect(nodeOf('customers').data.columns).toEqual([]);
      expect(edgeFrom('orders')).toMatchObject({
        sourceHandle: 'table-source',
        targetHandle: 'table-target',
      });
      expect(edgeFrom('employees')).toMatchObject({
        sourceHandle: 'table-source',
        targetHandle: 'table-self-target',
      });
    });

    it('keeps every table where All columns put it', () => {
      wrap(<ErDiagram graph={graph} />);
      const allColumnsPlaces = mockFlow.props.nodes.map(
        (node: any) => node.position,
      );

      fireEvent.click(screen.getByRole('button', { name: 'Keys only' }));
      expect(mockFlow.props.nodes.map((node: any) => node.position)).toEqual(
        allColumnsPlaces,
      );

      fireEvent.click(screen.getByRole('button', { name: 'Names only' }));
      expect(mockFlow.props.nodes.map((node: any) => node.position)).toEqual(
        allColumnsPlaces,
      );
    });

    it('shows a table dragged at one level at the same spot at the others', () => {
      wrap(<ErDiagram graph={graph} />);
      fireEvent.click(screen.getByRole('button', { name: 'Keys only' }));

      act(() =>
        mockFlow.props.onNodeDragStop({}, {}, [
          { id: id('orders'), position: { x: 5, y: 6 } },
        ]),
      );

      fireEvent.click(screen.getByRole('button', { name: 'All columns' }));
      expect(nodeOf('orders').position).toEqual({ x: 5, y: 6 });
      fireEvent.click(screen.getByRole('button', { name: 'Names only' }));
      expect(nodeOf('orders').position).toEqual({ x: 5, y: 6 });
    });
  });

  describe('view options', () => {
    const toggle = (label: string) => {
      fireEvent.click(screen.getByRole('button', { name: 'View options' }));
      fireEvent.click(screen.getByRole('menuitem', { name: label }));
      fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    };

    it('hides views and their lines without moving other tables', () => {
      wrap(<ErDiagram graph={graph} />);
      const ordersPlace = nodeOf('orders').position;

      toggle('Views');

      expect(nodeOf('order_summary').hidden).toBe(true);
      expect(edgeFrom('order_summary').hidden).toBe(true);
      expect(nodeOf('orders').hidden).toBe(false);
      expect(nodeOf('orders').position).toEqual(ordersPlace);
    });

    it('hides lines matched by column name', () => {
      wrap(<ErDiagram graph={graph} />);

      toggle('Lines matched by column name');

      expect(edgeFrom('payments').hidden).toBe(true);
      expect(edgeFrom('orders').hidden).toBe(false);
    });

    it('always shows the mini map', () => {
      wrap(<ErDiagram graph={graph} />);

      expect(screen.getByTestId('mini-map')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'View options' }));
      expect(
        screen.queryByRole('menuitem', { name: 'Mini map' }),
      ).not.toBeInTheDocument();
    });
  });

  describe('clicking a table', () => {
    it('fades unlinked tables and labels its lines', () => {
      wrap(<ErDiagram graph={graph} />);

      clickTable('customers');

      expect(nodeOf('customers').data.isSelected).toBe(true);
      expect(nodeOf('orders').data.isDimmed).toBe(false);
      expect(nodeOf('notes').data.isDimmed).toBe(true);
      expect(edgeFrom('orders').label).toBe('customer_id → id');
      expect(edgeFrom('payments').label).toBeUndefined();
      expect(edgeFrom('payments').style.opacity).toBe(0.15);
    });

    it('goes back to normal on a click on empty space', () => {
      wrap(<ErDiagram graph={graph} />);
      clickTable('customers');

      act(() => mockFlow.props.onPaneClick());

      expect(nodeOf('notes').data.isDimmed).toBe(false);
      expect(edgeFrom('orders').label).toBeUndefined();
    });
  });

  describe('clicking a line', () => {
    it('borders its two tables, labels it and fades the rest', () => {
      wrap(<ErDiagram graph={graph} />);

      clickLineTo('orders');

      expect(nodeOf('customers').data.isLinkEnd).toBe(true);
      expect(nodeOf('orders').data.isLinkEnd).toBe(true);
      expect(nodeOf('customers').data.isSelected).toBe(false);
      expect(nodeOf('customers').data.isDimmed).toBe(false);
      expect(nodeOf('payments').data.isDimmed).toBe(true);
      expect(nodeOf('payments').data.isLinkEnd).toBe(false);
      expect(edgeFrom('orders')).toMatchObject({
        label: 'customer_id → id',
        selected: true,
        style: expect.objectContaining({ strokeWidth: 2.5, opacity: 1 }),
      });
      expect(edgeFrom('payments').label).toBeUndefined();
      expect(edgeFrom('payments').style.opacity).toBe(0.15);
    });

    it('handles a table pointing at itself', () => {
      wrap(<ErDiagram graph={graph} />);

      clickLineTo('employees');

      expect(nodeOf('employees').data.isLinkEnd).toBe(true);
      expect(nodeOf('employees').data.isDimmed).toBe(false);
      expect(nodeOf('customers').data.isDimmed).toBe(true);
      expect(edgeFrom('employees').label).toBe('manager_id → id');
    });

    it('is un-clicked by clicking a table', () => {
      wrap(<ErDiagram graph={graph} />);
      clickLineTo('payments');

      clickTable('customers');

      expect(edgeFrom('payments').selected).toBe(false);
      expect(nodeOf('payments').data.isLinkEnd).toBe(false);
      expect(nodeOf('customers').data.isSelected).toBe(true);
    });

    it('un-clicks a clicked table', () => {
      wrap(<ErDiagram graph={graph} />);
      clickTable('customers');

      clickLineTo('payments');

      expect(nodeOf('customers').data.isSelected).toBe(false);
      expect(nodeOf('customers').data.isDimmed).toBe(true);
      expect(edgeFrom('payments').selected).toBe(true);
    });

    it('goes back to normal on a click on empty space', () => {
      wrap(<ErDiagram graph={graph} />);
      clickLineTo('orders');

      act(() => mockFlow.props.onPaneClick());

      expect(nodeOf('orders').data.isLinkEnd).toBe(false);
      expect(nodeOf('notes').data.isDimmed).toBe(false);
      expect(edgeFrom('orders').label).toBeUndefined();
    });

    it('follows React Flow selecting and clearing a line', () => {
      wrap(<ErDiagram graph={graph} />);

      act(() =>
        mockFlow.props.onSelectionChange({
          nodes: [],
          edges: [edgeFrom('orders')],
        }),
      );
      expect(nodeOf('orders').data.isLinkEnd).toBe(true);

      act(() => mockFlow.props.onSelectionChange({ nodes: [], edges: [] }));
      expect(nodeOf('orders').data.isLinkEnd).toBe(false);
      expect(nodeOf('notes').data.isDimmed).toBe(false);
    });

    it('lets the table win when a box selects tables and their lines', () => {
      wrap(<ErDiagram graph={graph} />);

      act(() =>
        mockFlow.props.onSelectionChange({
          nodes: [nodeOf('customers'), nodeOf('orders')],
          edges: [edgeFrom('orders')],
        }),
      );

      expect(nodeOf('customers').data.isSelected).toBe(true);
      expect(edgeFrom('orders').selected).toBe(false);
      expect(nodeOf('customers').data.isLinkEnd).toBe(false);
      expect(nodeOf('orders').data.isLinkEnd).toBe(false);
    });

    it("doesn't stay clicked once hidden", () => {
      wrap(<ErDiagram graph={graph} />);
      clickLineTo('payments');

      fireEvent.click(screen.getByRole('button', { name: 'View options' }));
      fireEvent.click(
        screen.getByRole('menuitem', { name: 'Lines matched by column name' }),
      );

      expect(edgeFrom('payments').hidden).toBe(true);
      expect(nodeOf('payments').data.isLinkEnd).toBe(false);
      expect(nodeOf('notes').data.isDimmed).toBe(false);
    });

    it('is un-clicked by Reset layout', () => {
      wrap(<ErDiagram graph={graph} />);
      clickLineTo('orders');

      fireEvent.click(screen.getByRole('button', { name: 'Reset layout' }));

      expect(nodeOf('orders').data.isLinkEnd).toBe(false);
      expect(nodeOf('notes').data.isDimmed).toBe(false);
    });
  });

  describe('selection by keyboard', () => {
    const reactFlowSelects = (names: string[]) =>
      act(() =>
        mockFlow.props.onSelectionChange({
          nodes: names.map((name) => nodeOf(name)),
          edges: [],
        }),
      );

    it('highlights a table React Flow selects, like Enter on it does', () => {
      wrap(<ErDiagram graph={graph} />);

      reactFlowSelects(['customers']);

      expect(nodeOf('customers').data.isSelected).toBe(true);
      expect(nodeOf('notes').data.isDimmed).toBe(true);
    });

    it('clears the highlight when React Flow clears it, like Escape does', () => {
      wrap(<ErDiagram graph={graph} />);
      clickTable('customers');

      reactFlowSelects([]);

      expect(nodeOf('customers').data.isSelected).toBe(false);
      expect(nodeOf('notes').data.isDimmed).toBe(false);
    });

    it('tells React Flow which table is clicked, and only that one', () => {
      wrap(<ErDiagram graph={graph} />);

      clickTable('customers');

      expect(nodeOf('customers').selected).toBe(true);
      expect(nodeOf('orders').selected).toBe(false);
    });

    it("doesn't click a table by dragging it, and Tab skips the lines", () => {
      wrap(<ErDiagram graph={graph} />);

      expect(mockFlow.props.selectNodesOnDrag).toBe(false);
      expect(mockFlow.props.edgesFocusable).toBe(false);
    });

    it('lets only the clicked table reach its lines by keyboard', () => {
      wrap(<ErDiagram graph={graph} />);
      expect(
        mockFlow.props.edges.filter((edge: any) => edge.focusable),
      ).toEqual([]);

      clickTable('orders');

      expect(edgeFrom('orders').focusable).toBe(true);
      expect(edgeFrom('payments').focusable).toBe(true);
      expect(edgeFrom('employees').focusable).toBe(false);
    });

    it('puts the clicked table first, so Shift+Tab from it reaches its lines', () => {
      wrap(<ErDiagram graph={graph} />);
      const before = mockFlow.props.nodes.map((node: any) => node.id);
      const clicked = before.indexOf(id('payments'));
      expect(clicked).toBeGreaterThan(0);

      clickTable('payments');

      // Round from the clicked table, so Tab still goes on to the next one.
      expect(mockFlow.props.nodes.map((node: any) => node.id)).toEqual([
        ...before.slice(clicked),
        ...before.slice(0, clicked),
      ]);
      act(() => mockFlow.props.onPaneClick());
      expect(mockFlow.props.nodes.map((node: any) => node.id)).toEqual(before);
    });

    it('keeps a clicked line reachable by keyboard', () => {
      wrap(<ErDiagram graph={graph} />);

      clickLineTo('orders');

      expect(edgeFrom('orders').focusable).toBe(true);
      expect(edgeFrom('payments').focusable).toBe(false);
    });

    it('names each line by the columns it joins for screen readers', () => {
      wrap(<ErDiagram graph={graph} />);

      expect(edgeFrom('orders').ariaLabel).toBe(
        'orders.customer_id → customers.id',
      );
      expect(edgeFrom('employees').ariaLabel).toBe(
        'employees.manager_id → employees.id',
      );
    });

    it('puts keyboard focus in the diagram on a click on empty space', () => {
      wrap(<ErDiagram graph={graph} />);

      act(() => mockFlow.props.onPaneClick());

      expect(document.activeElement).toBe(
        screen.getByTestId('flow').parentElement,
      );
    });
  });

  describe('hiding tables', () => {
    it('hides a table and its lines, and shows them all again', () => {
      wrap(<ErDiagram graph={graph} />);

      act(() => nodeOf('payments').data.onHide(id('payments')));

      expect(nodeOf('payments').hidden).toBe(true);
      expect(edgeFrom('payments').hidden).toBe(true);
      fireEvent.click(
        screen.getByRole('button', { name: 'Show 1 hidden table' }),
      );
      expect(nodeOf('payments').hidden).toBe(false);
      expect(
        screen.queryByRole('button', { name: /Show \d+ hidden/ }),
      ).not.toBeInTheDocument();
    });

    it('counts the hidden tables on the button', () => {
      wrap(<ErDiagram graph={graph} />);

      act(() => nodeOf('payments').data.onHide(id('payments')));
      act(() => nodeOf('notes').data.onHide(id('notes')));

      expect(
        screen.getByRole('button', { name: 'Show 2 hidden tables' }),
      ).toBeInTheDocument();
    });

    it("doesn't bring a hidden table back still clicked", () => {
      wrap(<ErDiagram graph={graph} />);
      clickTable('customers');

      act(() => nodeOf('customers').data.onHide(id('customers')));
      fireEvent.click(
        screen.getByRole('button', { name: 'Show 1 hidden table' }),
      );

      expect(nodeOf('customers').data.isSelected).toBe(false);
      expect(nodeOf('notes').data.isDimmed).toBe(false);
    });
  });

  it('finds a table: shows it again, clicks it and centers on it', () => {
    wrap(<ErDiagram graph={graph} />);
    act(() => nodeOf('notes').data.onHide(id('notes')));

    fireEvent.change(screen.getByPlaceholderText('Find table'), {
      target: { value: 'not' },
    });
    fireEvent.click(screen.getByRole('option', { name: 'notes' }));

    expect(nodeOf('notes').hidden).toBe(false);
    expect(nodeOf('notes').data.isSelected).toBe(true);
    expect(mockSetCenter).toHaveBeenCalledWith(
      expect.any(Number),
      expect.any(Number),
      expect.objectContaining({ zoom: 1 }),
    );
  });

  describe('export as PNG', () => {
    const invoke = () => jest.mocked(window.electron.ipcRenderer.invoke);
    const exportPng = () =>
      act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Export as PNG' }));
      });

    beforeEach(() => {
      mockToPng.mockResolvedValue('data:image/png;base64,AAAA');
      invoke().mockReset();
    });

    it('saves the shown tables where the user picks and says where', async () => {
      invoke().mockResolvedValue({
        canceled: false,
        filePath: 'C:\\pictures\\sales-er-diagram.png',
      });
      wrap(<ErDiagram graph={graph} exportName="sales" />);

      await exportPng();

      expect(mockToPng).toHaveBeenCalledWith(
        expect.objectContaining({ className: 'react-flow__viewport' }),
        expect.objectContaining({ width: 680, height: 380 }),
      );
      expect(invoke()).toHaveBeenCalledWith('utils:saveBase64File', {
        data: 'AAAA',
        options: expect.objectContaining({
          defaultPath: 'sales-er-diagram.png',
        }),
      });
      expect(mockToastSuccess).toHaveBeenCalledWith(
        'ER diagram saved to C:\\pictures\\sales-er-diagram.png',
      );
    });

    it.each([
      ['DBT connection g-main', 'dbt-connection-g-main-er-diagram.png'],
      ['solar_lake-main', 'solar_lake-main-er-diagram.png'],
      ['warehouse v1.2-main', 'warehouse-v1.2-main-er-diagram.png'],
      [' a/b:c*?-main ', 'a-b-c-main-er-diagram.png'],
    ])(
      'suggests a file name Windows accepts: %p',
      async (exportName, fileName) => {
        invoke().mockResolvedValue({ canceled: true });
        wrap(<ErDiagram graph={graph} exportName={exportName} />);

        await exportPng();

        expect(invoke()).toHaveBeenCalledWith('utils:saveBase64File', {
          data: 'AAAA',
          options: expect.objectContaining({ defaultPath: fileName }),
        });
      },
    );

    it('says nothing when the Save window is cancelled', async () => {
      invoke().mockResolvedValue({ canceled: true });
      wrap(<ErDiagram graph={graph} exportName="sales" />);

      await exportPng();

      expect(mockToastSuccess).not.toHaveBeenCalled();
      expect(mockToastError).not.toHaveBeenCalled();
    });

    it('says so when saving fails', async () => {
      invoke().mockRejectedValue(new Error('disk full'));
      wrap(<ErDiagram graph={graph} exportName="sales" />);

      await exportPng();

      expect(mockToastError).toHaveBeenCalledWith(
        'Could not export the diagram: disk full',
      );
    });
  });

  describe('remembering', () => {
    const layoutKey = erLayoutKey('conn-1', 'main');

    it('stores nothing for a diagram only looked at', () => {
      wrap(<ErDiagram graph={graph} layoutKey={layoutKey} />);

      expect(loadErLayout(layoutKey)).toBeNull();
    });

    it('fits the view the first time', () => {
      wrap(<ErDiagram graph={graph} layoutKey={layoutKey} />);

      expect(mockFlow.props.fitView).toBe(true);
    });

    it('remembers a table moved with the arrow keys', () => {
      wrap(<ErDiagram graph={graph} layoutKey={layoutKey} />);

      act(() =>
        mockFlow.props.onNodesChange([
          {
            id: id('orders'),
            type: 'position',
            dragging: false,
            position: { x: 7, y: 8 },
          },
        ]),
      );
      // Escape, or clicking another table, draws the tables again.
      clickTable('customers');

      expect(nodeOf('orders').position).toEqual({ x: 7, y: 8 });
      expect(loadErLayout(layoutKey)?.positions).toEqual({
        [id('orders')]: { x: 7, y: 8 },
      });
    });

    it('leaves the moves in the middle of a drag to the drag end', () => {
      wrap(<ErDiagram graph={graph} layoutKey={layoutKey} />);

      act(() =>
        mockFlow.props.onNodesChange([
          {
            id: id('orders'),
            type: 'position',
            dragging: true,
            position: { x: 7, y: 8 },
          },
          { id: id('orders'), type: 'position', dragging: false },
        ]),
      );

      expect(loadErLayout(layoutKey)).toBeNull();
    });

    it('saves dragged tables, hidden tables and zoom', () => {
      wrap(<ErDiagram graph={graph} layoutKey={layoutKey} />);

      act(() =>
        mockFlow.props.onNodeDragStop({}, {}, [
          { id: id('orders'), position: { x: 5, y: 6 } },
        ]),
      );
      act(() => nodeOf('notes').data.onHide(id('notes')));
      act(() => mockFlow.props.onMoveEnd({}, { x: 1, y: 2, zoom: 0.7 }));

      expect(loadErLayout(layoutKey)).toEqual({
        viewport: { x: 1, y: 2, zoom: 0.7 },
        positions: { [id('orders')]: { x: 5, y: 6 } },
        hiddenTableIds: [id('notes')],
      });
    });

    it('opens as it was left', () => {
      saveErLayout(layoutKey, {
        viewport: { x: 1, y: 2, zoom: 0.7 },
        positions: { [id('orders')]: { x: 5, y: 6 } },
        hiddenTableIds: [id('notes')],
      });

      wrap(<ErDiagram graph={graph} layoutKey={layoutKey} />);

      expect(nodeOf('orders').position).toEqual({ x: 5, y: 6 });
      expect(nodeOf('notes').hidden).toBe(true);
      expect(mockFlow.props.fitView).toBe(false);
      expect(mockFlow.props.defaultViewport).toEqual({ x: 1, y: 2, zoom: 0.7 });
    });

    it('keeps what it remembered about tables missing from this load', () => {
      saveErLayout(layoutKey, {
        positions: { [id('gone')]: { x: 9, y: 9 } },
        hiddenTableIds: [id('gone_too')],
      });
      wrap(<ErDiagram graph={graph} layoutKey={layoutKey} />);

      act(() =>
        mockFlow.props.onNodeDragStop({}, {}, [
          { id: id('orders'), position: { x: 5, y: 6 } },
        ]),
      );

      expect(loadErLayout(layoutKey)).toMatchObject({
        positions: {
          [id('gone')]: { x: 9, y: 9 },
          [id('orders')]: { x: 5, y: 6 },
        },
        hiddenTableIds: [id('gone_too')],
      });
    });

    it('resets the layout: automatic places, nothing hidden, fit view', () => {
      const automatic = (() => {
        const { unmount } = wrap(<ErDiagram graph={graph} />);
        const place = nodeOf('orders').position;
        unmount();
        return place;
      })();
      saveErLayout(layoutKey, {
        viewport: { x: 1, y: 2, zoom: 0.7 },
        positions: { [id('orders')]: { x: 5, y: 6 } },
        hiddenTableIds: [id('notes')],
      });
      jest
        .spyOn(window, 'requestAnimationFrame')
        .mockImplementation((callback) => {
          callback(0);
          return 0;
        });
      try {
        wrap(<ErDiagram graph={graph} layoutKey={layoutKey} />);

        fireEvent.click(screen.getByRole('button', { name: 'Reset layout' }));

        expect(nodeOf('orders').position).toEqual(automatic);
        expect(nodeOf('notes').hidden).toBe(false);
        expect(mockFitView).toHaveBeenCalled();
        expect(loadErLayout(layoutKey)).toEqual({
          positions: {},
          hiddenTableIds: [],
        });
      } finally {
        jest.mocked(window.requestAnimationFrame).mockRestore();
      }
    });

    describe('the view moved without dragging', () => {
      beforeEach(() => {
        jest.useFakeTimers();
        mockGetViewport.mockReturnValue({ x: 3, y: 4, zoom: 1.5 });
      });
      afterEach(() => jest.useRealTimers());

      it.each(['Zoom in', 'Zoom out', 'Fit view'])(
        'remembers the view after %s, once it has settled',
        (button) => {
          wrap(<ErDiagram graph={graph} layoutKey={layoutKey} />);

          fireEvent.click(screen.getByRole('button', { name: button }));
          expect(loadErLayout(layoutKey)).toBeNull();
          act(() => {
            jest.advanceTimersByTime(100);
          });

          expect(loadErLayout(layoutKey)?.viewport).toEqual({
            x: 3,
            y: 4,
            zoom: 1.5,
          });
        },
      );

      it('remembers where Find table centered', () => {
        wrap(<ErDiagram graph={graph} layoutKey={layoutKey} />);

        fireEvent.change(screen.getByPlaceholderText('Find table'), {
          target: { value: 'not' },
        });
        fireEvent.click(screen.getByRole('option', { name: 'notes' }));
        act(() => {
          jest.advanceTimersByTime(500);
        });

        expect(loadErLayout(layoutKey)?.viewport).toEqual({
          x: 3,
          y: 4,
          zoom: 1.5,
        });
      });
    });

    it('keeps view choices per connection', () => {
      const pressed = (name: string) =>
        screen.getByRole('button', { name, pressed: true });
      const first = wrap(<ErDiagram graph={graph} viewOptionsKey="conn-a" />);
      fireEvent.click(screen.getByRole('button', { name: 'Names only' }));
      first.unmount();

      const second = wrap(<ErDiagram graph={graph} viewOptionsKey="conn-b" />);
      expect(pressed('All columns')).toBeInTheDocument();
      second.unmount();

      wrap(<ErDiagram graph={graph} viewOptionsKey="conn-a" />);
      expect(pressed('Names only')).toBeInTheDocument();
    });

    it("doesn't carry view choices to another connection shown in its place", () => {
      const { rerender } = wrap(
        <ErDiagram graph={graph} viewOptionsKey="conn-a" />,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Names only' }));

      rerender(
        <ThemeProvider theme={theme}>
          <ErDiagram graph={graph} viewOptionsKey="conn-b" />
        </ThemeProvider>,
      );

      expect(
        screen.getByRole('button', { name: 'All columns', pressed: true }),
      ).toBeInTheDocument();
      expect(
        JSON.parse(
          window.localStorage.getItem(
            'dbt-studio:er-diagram:view-options:conn-b',
          ) ?? '{}',
        ).detailLevel,
      ).toBe('all');
    });

    it('remembers view choices for the next diagram', () => {
      const { unmount } = wrap(<ErDiagram graph={graph} />);
      fireEvent.click(screen.getByRole('button', { name: 'Names only' }));
      unmount();

      wrap(<ErDiagram graph={graph} />);

      expect(
        screen.getByRole('button', { name: 'Names only', pressed: true }),
      ).toBeInTheDocument();
    });
  });
});
