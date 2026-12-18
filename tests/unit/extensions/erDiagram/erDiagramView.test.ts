import {
  buildErGraph,
  type ErColumnInput,
  type ErTableInput,
} from '../../../../src/extensions/er-diagram/renderer/buildErGraph';
import {
  DEFAULT_ER_VIEW_OPTIONS,
  columnsForDetailLevel,
  hiddenErElements,
  linkedErElements,
  relatedErElements,
} from '../../../../src/extensions/er-diagram/renderer/erDiagramView';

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

const fk = (tableName: string, column = 'id') => ({
  foreignKeys: [
    {
      primaryTableSchema: 'main',
      primaryTableName: tableName,
      primaryColumnName: column,
    },
  ],
});

// customers ← orders (real key), orders ← payments (matched by name),
// invoices points at customers.code, which is not a key.
const graph = buildErGraph([
  table('customers', [
    col('id', { primaryKey: true }),
    col('code'),
    col('name', { typeName: 'TEXT' }),
  ]),
  table('orders', [
    col('id', { primaryKey: true }),
    col('buyer', fk('customers')),
    col('note', { typeName: 'TEXT' }),
  ]),
  table('payments', [col('order_id'), col('amount')]),
  table('invoices', [col('customer_code', fk('customers', 'code'))]),
  table('order_summary', [col('order_id')], { type: 'VIEW' }),
  table('employees', [
    col('id', { primaryKey: true }),
    col('manager_id', fk('employees')),
  ]),
]);

const columnsOf = (g: typeof graph, name: string) =>
  g.tables.find((t) => t.name === name)!.columns.map((c) => c.name);

const id = (name: string) => `main.${name}`;

describe('columnsForDetailLevel', () => {
  it('keeps every column for all columns', () => {
    expect(columnsForDetailLevel(graph, 'all')).toBe(graph);
  });

  it('keeps keys, linked columns and columns a line ends at for keys only', () => {
    const keys = columnsForDetailLevel(graph, 'keys');

    // code is not a key, but a line from invoices ends at it.
    expect(columnsOf(keys, 'customers')).toEqual(['id', 'code']);
    expect(columnsOf(keys, 'orders')).toEqual(['id', 'buyer']);
    // order_id is matched by name; amount is nothing.
    expect(columnsOf(keys, 'payments')).toEqual(['order_id']);
    expect(columnsOf(keys, 'employees')).toEqual(['id', 'manager_id']);
  });

  it('keeps no columns for names only, but every table and line', () => {
    const names = columnsForDetailLevel(graph, 'names');

    expect(names.tables.every((t) => t.columns.length === 0)).toBe(true);
    expect(names.tables).toHaveLength(graph.tables.length);
    expect(names.relationships).toBe(graph.relationships);
  });
});

describe('hiddenErElements', () => {
  const lineFrom = (child: string) =>
    graph.relationships.find((r) => r.childTableId === id(child))!.id;

  it('hides nothing by default', () => {
    const hidden = hiddenErElements(graph, DEFAULT_ER_VIEW_OPTIONS, new Set());

    expect(hidden.tableIds.size).toBe(0);
    expect(hidden.relationshipIds.size).toBe(0);
  });

  it('hides views and their lines when views are off', () => {
    const hidden = hiddenErElements(
      graph,
      { ...DEFAULT_ER_VIEW_OPTIONS, showViews: false },
      new Set(),
    );

    expect(Array.from(hidden.tableIds)).toEqual([id('order_summary')]);
    expect(hidden.relationshipIds.has(lineFrom('order_summary'))).toBe(true);
    expect(hidden.relationshipIds.has(lineFrom('orders'))).toBe(false);
  });

  it('hides only guessed lines when those are off', () => {
    const hidden = hiddenErElements(
      graph,
      { ...DEFAULT_ER_VIEW_OPTIONS, showGuessedLines: false },
      new Set(),
    );

    expect(hidden.tableIds.size).toBe(0);
    expect(hidden.relationshipIds.has(lineFrom('payments'))).toBe(true);
    expect(hidden.relationshipIds.has(lineFrom('orders'))).toBe(false);
  });

  it('hides a table the user hid, with every line touching it', () => {
    const hidden = hiddenErElements(
      graph,
      DEFAULT_ER_VIEW_OPTIONS,
      new Set([id('orders')]),
    );

    expect(Array.from(hidden.tableIds)).toEqual([id('orders')]);
    // orders → customers, payments → orders, order_summary → orders.
    expect(hidden.relationshipIds).toEqual(
      new Set([
        lineFrom('orders'),
        lineFrom('payments'),
        lineFrom('order_summary'),
      ]),
    );
  });
});

describe('relatedErElements', () => {
  it('keeps the table, its lines and the tables at their other ends', () => {
    const related = relatedErElements(graph, id('orders'), new Set());

    expect(related.tableIds).toEqual(
      new Set([
        id('orders'),
        id('customers'),
        id('payments'),
        id('order_summary'),
      ]),
    );
    expect(related.relationshipIds.size).toBe(3);
  });

  it('leaves out lines that are not drawn', () => {
    const guessed = graph.relationships.find(
      (r) => r.childTableId === id('payments'),
    )!.id;

    const related = relatedErElements(graph, id('orders'), new Set([guessed]));

    expect(related.tableIds.has(id('payments'))).toBe(false);
    expect(related.relationshipIds.has(guessed)).toBe(false);
  });

  it('handles a table pointing at itself', () => {
    const related = relatedErElements(graph, id('employees'), new Set());

    expect(related.tableIds).toEqual(new Set([id('employees')]));
    expect(related.relationshipIds.size).toBe(1);
  });

  it('is just the table when nothing links to it', () => {
    const lonely = buildErGraph([table('lonely', [col('x')])]);

    const related = relatedErElements(lonely, id('lonely'), new Set());

    expect(related.tableIds).toEqual(new Set([id('lonely')]));
    expect(related.relationshipIds.size).toBe(0);
  });
});

describe('linkedErElements', () => {
  const lineTo = (child: string) =>
    graph.relationships.find((r) => r.childTableId === id(child))!.id;

  it('keeps the line and the two tables it joins, nothing else', () => {
    const linked = linkedErElements(graph, lineTo('orders'));

    expect(linked.tableIds).toEqual(new Set([id('customers'), id('orders')]));
    expect(linked.relationshipIds).toEqual(new Set([lineTo('orders')]));
  });

  it('handles a table pointing at itself', () => {
    const linked = linkedErElements(graph, lineTo('employees'));

    expect(linked.tableIds).toEqual(new Set([id('employees')]));
    expect(linked.relationshipIds).toEqual(new Set([lineTo('employees')]));
  });

  it('is empty for a line the graph does not have', () => {
    const linked = linkedErElements(graph, 'gone');

    expect(linked.tableIds.size).toBe(0);
    expect(linked.relationshipIds.size).toBe(0);
  });
});
