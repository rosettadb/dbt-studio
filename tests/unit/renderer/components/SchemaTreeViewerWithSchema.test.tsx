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

  describe('schema row buttons', () => {
    const DiagramIcon = () => <svg data-testid="diagram-icon" />;
    const action = (onSelect = jest.fn()) => ({
      id: 'er-diagram',
      label: 'Show ER diagram',
      icon: DiagramIcon,
      onSelect,
    });

    it('shows none without schema actions', () => {
      renderTree();
      expect(
        screen.queryByTestId('schema-tree-row-action-er-diagram'),
      ).not.toBeInTheDocument();
    });

    it('puts a button on schema rows only', () => {
      renderTree({ schemaActions: [action()] });
      const button = screen.getByTestId('schema-tree-row-action-er-diagram');
      expect(screen.getByTestId('schema-tree-schema')).toContainElement(button);
      expect(button).toHaveAccessibleName('Show ER diagram: sales');

      expandSchema();
      expect(screen.getAllByTestId('schema-tree-table')).toHaveLength(1);
      expect(
        screen.getAllByTestId('schema-tree-row-action-er-diagram'),
      ).toHaveLength(1);
    });

    it('runs the action for its schema without expanding it', () => {
      const onSelect = jest.fn();
      renderTree({ schemaActions: [action(onSelect)] });

      fireEvent.click(screen.getByTestId('schema-tree-row-action-er-diagram'));

      expect(onSelect).toHaveBeenCalledWith('sales');
      expect(screen.queryByTestId('schema-tree-table')).not.toBeInTheDocument();
    });

    it('keeps Enter on the button from expanding the schema', () => {
      renderTree({ schemaActions: [action()] });
      fireEvent.keyDown(
        screen.getByTestId('schema-tree-row-action-er-diagram'),
        { key: 'Enter' },
      );
      expect(screen.queryByTestId('schema-tree-table')).not.toBeInTheDocument();
    });

    it('names the button of the unnamed default schema "default"', () => {
      const onSelect = jest.fn();
      renderTree({
        schema: [{ ...tables[0], schema: '' }],
        schemaActions: [action(onSelect)],
      });
      const button = screen.getByTestId('schema-tree-row-action-er-diagram');
      expect(button).toHaveAccessibleName('Show ER diagram: default');

      fireEvent.click(button);
      expect(onSelect).toHaveBeenCalledWith('');
    });
  });
});
