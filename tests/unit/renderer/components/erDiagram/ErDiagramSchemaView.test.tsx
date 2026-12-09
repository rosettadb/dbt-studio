import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import {
  ErDiagramSchemaView,
  erDiagramSchemaView,
} from '../../../../../src/renderer/components/erDiagram/ErDiagramSchemaView';
import { erLayoutKey } from '../../../../../src/renderer/components/erDiagram/erDiagramStorage';
import type { ErGraph } from '../../../../../src/renderer/components/erDiagram/buildErGraph';
import { schemaViewRegistry } from '../../../../../src/extensionHost/renderer/contributions.renderer';
import {
  STUDIO_WORKSPACES,
  type SchemaViewProps,
} from '../../../../../src/extensionApi/renderer';

// React Flow can't lay out in jsdom; the stub shows what it was given.
jest.mock('../../../../../src/renderer/components/erDiagram/ErDiagram', () => ({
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

  it('is a schema view of the SQL Editor', () => {
    expect(schemaViewRegistry(STUDIO_WORKSPACES.sql).list()).toContain(
      erDiagramSchemaView,
    );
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

  it('goes back to the editor', () => {
    const onClose = jest.fn();
    show({ onClose });
    fireEvent.click(screen.getByRole('button', { name: 'Back to editor' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
