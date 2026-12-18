import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import {
  ErDiagramSchemaView,
  erDiagramSchemaView,
} from '../../../../src/extensions/er-diagram/renderer/ErDiagramSchemaView';
import { erLayoutKey } from '../../../../src/extensions/er-diagram/renderer/erDiagramStorage';
import type { ErGraph } from '../../../../src/extensions/er-diagram/renderer/buildErGraph';
import type { SchemaViewProps } from '../../../../src/extensionApi/renderer';

// React Flow can't lay out in jsdom; the stub shows what it was given.
jest.mock('../../../../src/extensions/er-diagram/renderer/ErDiagram', () => ({
  ErDiagram: ({
    graph,
    layoutKey,
    exportName,
  }: {
    graph: ErGraph;
    layoutKey?: string;
    exportName?: string;
  }) => (
    <div
      data-testid="diagram"
      data-layout-key={layoutKey ?? ''}
      data-export-name={exportName ?? ''}
    >
      {graph.tables.map((t) => t.name).join(',')}
    </div>
  ),
}));

const theme = createTheme();

const tables = [
  {
    name: 'customers',
    schema: 'sales',
    columns: [{ name: 'id', typeName: 'INT' }],
  },
  {
    name: 'events',
    schema: 'audit',
    columns: [{ name: 'at', typeName: 'TS' }],
  },
] as unknown as SchemaViewProps['tables'];

const show = (props: Partial<SchemaViewProps> = {}) =>
  render(
    <ThemeProvider theme={theme}>
      <ErDiagramSchemaView
        connectionId="conn-1"
        connectionName="Warehouse"
        schema="sales"
        tables={tables}
        schemaNames={['audit', 'sales']}
        isLoading={false}
        error={null}
        onClose={() => {}}
        // eslint-disable-next-line react/jsx-props-no-spreading
        {...props}
      />
    </ThemeProvider>,
  );

describe('ErDiagramSchemaView', () => {
  beforeEach(() => localStorage.clear());

  it('is named for the menu entry, row button and tab', () => {
    expect(erDiagramSchemaView.id).toBe('er-diagram');
    expect(erDiagramSchemaView.label).toBe('Show ER diagram');
  });

  it('draws the schema it was opened on, remembered per connection', () => {
    show();
    const diagram = screen.getByTestId('diagram');
    expect(screen.getByTestId('sql-er-diagram')).toContainElement(diagram);
    expect(diagram).toHaveTextContent('customers');
    expect(diagram).not.toHaveTextContent('events');
    expect(diagram.dataset.layoutKey).toBe(
      erLayoutKey('connection:conn-1', 'sales'),
    );
    expect(diagram.dataset.exportName).toBe('Warehouse-sales');
  });

  it('shares what is remembered with the instance page of a DuckLake', () => {
    show({ connectionId: 'ducklake-abc' });
    expect(screen.getByTestId('diagram').dataset.layoutKey).toBe(
      erLayoutKey('ducklake-instance:abc', 'sales'),
    );
  });

  it('tells the screen the schema picked, so the tab is named after it', () => {
    const onSchemaChange = jest.fn();
    show({ onSchemaChange });

    fireEvent.mouseDown(screen.getByRole('combobox', { name: /Schema/ }));
    fireEvent.click(screen.getByRole('option', { name: 'audit' }));

    expect(onSchemaChange).toHaveBeenCalledWith('audit');
    expect(screen.getByTestId('diagram')).toHaveTextContent('events');
  });

  // A query that succeeds in the editor reloads the connection's tables;
  // the open tab redraws from them and stays on its schema.
  it('redraws its schema when the screen reloads the tables after a query', () => {
    const before = [
      { name: 'customers', schema: 'pk_a', columns: [] },
      { name: 'events', schema: 'audit', columns: [] },
    ] as unknown as SchemaViewProps['tables'];
    const after = [
      ...before,
      { name: 'orders', schema: 'pk_a', columns: [] },
    ] as unknown as SchemaViewProps['tables'];
    const props: SchemaViewProps = {
      connectionId: 'conn-1',
      schema: 'pk_a',
      tables: before,
      schemaNames: ['audit', 'pk_a'],
      isLoading: false,
      error: null,
      onClose: () => {},
    };
    const view = (changes: Partial<SchemaViewProps>) => (
      <ThemeProvider theme={theme}>
        {/* eslint-disable-next-line react/jsx-props-no-spreading */}
        <ErDiagramSchemaView {...props} {...changes} />
      </ThemeProvider>
    );
    const { rerender } = render(view({}));
    expect(screen.getByTestId('diagram')).toHaveTextContent('customers');

    // While the tables reload they are empty: loading, not another schema.
    rerender(view({ tables: [], isLoading: true }));
    expect(screen.queryByTestId('diagram')).not.toBeInTheDocument();

    rerender(view({ tables: after }));
    expect(screen.getByTestId('diagram')).toHaveTextContent('customers,orders');
    expect(screen.getByRole('combobox', { name: /Schema/ })).toHaveTextContent(
      'pk_a',
    );
  });

  it('has no way back to the editor: it is a tab of its own', () => {
    show();
    expect(screen.getByText('ER Diagram')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Back to editor' }),
    ).not.toBeInTheDocument();
  });
});
