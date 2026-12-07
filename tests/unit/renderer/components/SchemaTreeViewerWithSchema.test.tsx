import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';

import { SchemaTreeViewerWithSchema } from '../../../../src/renderer/components/schemaTreeViewer/SchemaTreeViewerWithSchema';
import { SCHEMA_OBJECT_MIME } from '../../../../src/renderer/utils/sql/schemaDragPayload';
import type { Table } from '../../../../src/types/backend';

jest.mock('../../../../src/renderer/components/overflowTip', () => ({
  OverflowTip: ({ children }: { children: React.ReactNode }) => (
    <span>{children}</span>
  ),
}));

const column = (name: string, typeName = 'integer') => ({
  name,
  typeName,
  ordinalPosition: 1,
  primaryKeySequenceId: 0,
  columnDisplaySize: 0,
  scale: 0,
  precision: 0,
  columnProperties: [],
  autoincrement: false,
  primaryKey: false,
  nullable: true,
});

const tables: Table[] = [
  {
    name: 'orders',
    type: 'TABLE',
    schema: 'sales',
    columns: [column('id'), column('order', 'text')],
  },
  {
    name: 'orders_v',
    type: 'VIEW',
    schema: 'sales',
    columns: [column('id')],
  },
];

class FakeDataTransfer {
  data = new Map<string, string>();

  effectAllowed = 'uninitialized';

  get types() {
    return Array.from(this.data.keys());
  }

  setData(format: string, value: string) {
    this.data.set(format, value);
  }

  getData(format: string) {
    return this.data.get(format) ?? '';
  }
}

const renderTree = (
  props: Partial<React.ComponentProps<typeof SchemaTreeViewerWithSchema>> = {},
) =>
  render(
    <ThemeProvider theme={createTheme()}>
      <SchemaTreeViewerWithSchema
        databaseName="test_db"
        type="postgres"
        schema={tables}
        isLoading={false}
        {...props}
      />
    </ThemeProvider>,
  );

// Only the database node starts expanded; open the schema so table rows mount.
const expandSchema = () =>
  fireEvent.click(screen.getByTestId('schema-tree-schema'));

describe('SchemaTreeViewerWithSchema', () => {
  it('renders rows with data hooks and no drag wiring by default', () => {
    renderTree();
    expandSchema();

    const tableRow = screen.getByTestId('schema-tree-table');
    expect(tableRow).toHaveAttribute('data-schema', 'sales');
    expect(tableRow).toHaveAttribute('data-table', 'orders');
    expect(tableRow).not.toHaveAttribute('draggable');

    expect(screen.getByTestId('schema-tree-view')).toHaveAttribute(
      'data-table',
      'orders_v',
    );
    expect(screen.getByTestId('schema-tree-schema')).toHaveAttribute(
      'data-schema',
      'sales',
    );
    expect(screen.getByTestId('schema-tree-database')).toBeInTheDocument();
  });

  it('writes a drag payload when draggable', () => {
    renderTree({ draggable: true, connectionId: 'conn-1' });
    expandSchema();

    const tableRow = screen.getByTestId('schema-tree-table');
    expect(tableRow).toHaveAttribute('draggable', 'true');

    const dataTransfer = new FakeDataTransfer();
    fireEvent.dragStart(tableRow, { dataTransfer });

    expect(dataTransfer.getData('text/plain')).toBe('sales.orders');
    expect(JSON.parse(dataTransfer.getData(SCHEMA_OBJECT_MIME))).toEqual({
      version: 1,
      kind: 'table',
      connectionId: 'conn-1',
      connectionType: 'postgres',
      schema: 'sales',
      table: 'orders',
      columns: ['id', 'order'],
    });
    expect(dataTransfer.effectAllowed).toBe('copy');
  });

  it('labels an unnamed default schema and drags its tables unqualified', () => {
    renderTree({
      type: 'spanner',
      draggable: true,
      schema: [{ ...tables[0], name: 'Albums', schema: '' }],
    });
    expect(screen.getByTestId('schema-tree-schema')).toHaveTextContent(
      'default',
    );
    expandSchema();

    const dataTransfer = new FakeDataTransfer();
    fireEvent.dragStart(screen.getByTestId('schema-tree-table'), {
      dataTransfer,
    });
    expect(dataTransfer.getData('text/plain')).toBe('Albums');
  });

  it('keeps default-schema tables when filtering for "default"', () => {
    renderTree({
      type: 'spanner',
      filter: 'default',
      schema: [{ ...tables[0], name: 'Albums', schema: '' }],
    });
    expandSchema();
    expect(screen.getByTestId('schema-tree-table')).toHaveAttribute(
      'data-table',
      'Albums',
    );
  });

  it('does not match column names by default', () => {
    // Both tables have an "id" column, but no table or schema is named so
    renderTree({ filter: 'id' });
    expect(screen.getByText('No results found')).toBeTruthy();
  });

  it('keeps tables with a matching column when matchColumns is set', () => {
    renderTree({
      filter: 'ID',
      matchColumns: true,
      schema: [tables[0], { ...tables[1], name: 'v', columns: [column('x')] }],
    });
    expandSchema();
    const rows = screen.getAllByTestId('schema-tree-table');
    expect(rows.map((r) => r.getAttribute('data-table'))).toEqual(['orders']);
  });

  it('does not make the database row draggable', () => {
    renderTree({ draggable: true });
    expect(screen.getByTestId('schema-tree-database')).not.toHaveAttribute(
      'draggable',
    );
    expect(screen.getByTestId('schema-tree-schema')).toHaveAttribute(
      'draggable',
      'true',
    );
  });

  it('writes column payloads once a table is expanded', () => {
    renderTree({ draggable: true, connectionId: 'conn-1' });
    expandSchema();

    // Expand the table so its column rows mount
    fireEvent.click(screen.getByTestId('schema-tree-table'));

    const columnRow = screen.getAllByTestId('schema-tree-column')[1];
    expect(columnRow).toHaveAttribute('data-column', 'order');

    const dataTransfer = new FakeDataTransfer();
    fireEvent.dragStart(columnRow, { dataTransfer });

    // Reserved word → quoted for Postgres
    expect(dataTransfer.getData('text/plain')).toBe('"order"');
    expect(JSON.parse(dataTransfer.getData(SCHEMA_OBJECT_MIME)).kind).toBe(
      'column',
    );
  });

  it('forwards right-clicks with the node reference', () => {
    const onContextMenu = jest.fn();
    renderTree({ onContextMenu });
    expandSchema();

    fireEvent.contextMenu(screen.getByTestId('schema-tree-view'));

    expect(onContextMenu).toHaveBeenCalledTimes(1);
    expect(onContextMenu.mock.calls[0][1]).toEqual({
      kind: 'view',
      schema: 'sales',
      table: 'orders_v',
      tableType: 'VIEW',
      columns: ['id'],
    });
  });

  it('starts at the schemas when hideDatabaseLevel is set', () => {
    renderTree({ hideDatabaseLevel: true });
    expect(screen.queryByTestId('schema-tree-database')).toBeNull();
    expect(screen.getByTestId('schema-tree-schema')).toHaveAttribute(
      'data-schema',
      'sales',
    );
  });

  it('opens the schemas once loaded when expandSchemas is set', () => {
    const { rerender } = renderTree({
      hideDatabaseLevel: true,
      expandSchemas: true,
      schema: [],
      isLoading: true,
    });
    rerender(
      <ThemeProvider theme={createTheme()}>
        <SchemaTreeViewerWithSchema
          databaseName="test_db"
          type="postgres"
          schema={tables}
          isLoading={false}
          hideDatabaseLevel
          expandSchemas
        />
      </ThemeProvider>,
    );

    // Tables show without clicking the schema open
    expect(
      screen
        .getAllByTestId(/schema-tree-(table|view)/)
        .map((row) => row.getAttribute('data-table')),
    ).toEqual(['orders', 'orders_v']);
  });

  it('leaves a schema the user folded folded when the filter changes', () => {
    // A second schema, so the filter below changes which schemas show
    const twoSchemas = [
      ...tables,
      { ...tables[0], name: 'staff', schema: 'hr' },
    ];
    const renderWithFilter = (filter: string) => (
      <ThemeProvider theme={createTheme()}>
        <SchemaTreeViewerWithSchema
          databaseName="test_db"
          type="postgres"
          schema={twoSchemas}
          isLoading={false}
          filter={filter}
          hideDatabaseLevel
          expandSchemas
        />
      </ThemeProvider>
    );
    // The schema's tree item; its rows stay mounted while folding animates
    const schemaItem = () =>
      screen
        .getAllByTestId('schema-tree-schema')
        .find((row) => row.getAttribute('data-schema') === 'sales')!
        .closest('[role="treeitem"]');
    const { rerender } = render(renderWithFilter(''));
    expect(schemaItem()).toHaveAttribute('aria-expanded', 'true');

    // Fold "sales"
    fireEvent.click(
      screen
        .getAllByTestId('schema-tree-schema')
        .find((row) => row.getAttribute('data-schema') === 'sales')!,
    );
    expect(schemaItem()).toHaveAttribute('aria-expanded', 'false');

    rerender(renderWithFilter('orders'));
    expect(schemaItem()).toHaveAttribute('aria-expanded', 'false');
  });

  it('opens every schema even when a filter was typed before they loaded', () => {
    const twoSchemas = [
      ...tables,
      { ...tables[0], name: 'staff', schema: 'hr' },
    ];
    const renderTreeWith = (schema: Table[], filter: string) => (
      <ThemeProvider theme={createTheme()}>
        <SchemaTreeViewerWithSchema
          databaseName="test_db"
          type="postgres"
          schema={schema}
          isLoading={schema.length === 0}
          filter={filter}
          hideDatabaseLevel
          expandSchemas
        />
      </ThemeProvider>
    );
    const schemaItem = (schemaName: string) =>
      screen
        .getAllByTestId('schema-tree-schema')
        .find((row) => row.getAttribute('data-schema') === schemaName)!
        .closest('[role="treeitem"]');

    // "orders" typed while loading: only "sales" matches when they load
    const { rerender } = render(renderTreeWith([], 'orders'));
    rerender(renderTreeWith(twoSchemas, 'orders'));
    rerender(renderTreeWith(twoSchemas, ''));

    expect(schemaItem('sales')).toHaveAttribute('aria-expanded', 'true');
    expect(schemaItem('hr')).toHaveAttribute('aria-expanded', 'true');
  });
});
