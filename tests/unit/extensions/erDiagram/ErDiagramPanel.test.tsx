import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import {
  ErDiagramPanel,
  LARGE_SCHEMA_TABLES,
} from '../../../../src/extensions/er-diagram/renderer/ErDiagramPanel';
import type {
  ErGraph,
  ErTableInput,
} from '../../../../src/extensions/er-diagram/renderer/buildErGraph';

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
const wrap = (ui: React.ReactElement) =>
  render(<ThemeProvider theme={theme}>{ui}</ThemeProvider>);

const tables = [
  {
    name: 'customers',
    schema: 'sales',
    columns: [{ name: 'id', typeName: 'INT' }],
  },
  {
    name: 'orders',
    schema: 'sales',
    columns: [
      { name: 'id', typeName: 'INT' },
      { name: 'customer_id', typeName: 'INT' },
    ],
  },
  {
    name: 'events',
    schema: 'audit',
    columns: [{ name: 'at', typeName: 'TS' }],
  },
];

describe('ErDiagramPanel', () => {
  it('opens on the schema it was opened for, with counts', () => {
    wrap(
      <ErDiagramPanel
        tables={tables}
        initialSchema="sales"
        headerStart={<button type="button">Back to editor</button>}
      />,
    );

    expect(
      screen.getByRole('button', { name: 'Back to editor' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('diagram')).toHaveTextContent('customers,orders');
    expect(
      screen.getByText(/2 tables · 1 relationship \(1 matched by name\)/),
    ).toBeInTheDocument();
  });

  it('says table and relationship in the singular for one', () => {
    wrap(<ErDiagramPanel tables={tables} initialSchema="audit" />);

    expect(screen.getByText('1 table · 0 relationships')).toBeInTheDocument();
  });

  it('names the export after the connection and the shown schema', () => {
    wrap(
      <ErDiagramPanel
        tables={tables}
        initialSchema="sales"
        exportPrefix="DBT connection g"
      />,
    );

    expect(screen.getByTestId('diagram')).toHaveAttribute(
      'data-export-name',
      'DBT connection g-sales',
    );
  });

  it('switches schema from the dropdown', () => {
    wrap(<ErDiagramPanel tables={tables} initialSchema="sales" />);

    fireEvent.mouseDown(screen.getByRole('combobox', { name: /Schema/ }));
    fireEvent.click(screen.getByRole('option', { name: 'audit' }));

    expect(screen.getByTestId('diagram')).toHaveTextContent('events');
  });

  it('tells its host the schema picked in the dropdown', () => {
    const onSchemaChange = jest.fn();
    wrap(
      <ErDiagramPanel
        tables={tables}
        initialSchema="sales"
        onSchemaChange={onSchemaChange}
      />,
    );

    fireEvent.mouseDown(screen.getByRole('combobox', { name: /Schema/ }));
    fireEvent.click(screen.getByRole('option', { name: 'audit' }));

    expect(onSchemaChange).toHaveBeenCalledWith('audit');
  });

  it('shows only the kinds of line the diagram has in the legend', () => {
    const withRealKey = [
      {
        name: 'customers',
        schema: 'shop',
        columns: [{ name: 'id', typeName: 'INT' }],
      },
      {
        name: 'orders',
        schema: 'shop',
        columns: [
          {
            name: 'buyer',
            typeName: 'INT',
            foreignKeys: [
              {
                primaryTableSchema: 'shop',
                primaryTableName: 'customers',
                primaryColumnName: 'id',
              },
            ],
          },
        ],
      },
    ];
    // customer_id has no key, so it is matched to customers by name.
    const payments = {
      name: 'payments',
      schema: 'shop',
      columns: [{ name: 'customer_id', typeName: 'INT' }],
    };
    const legendFor = (schemaTables: ErTableInput[], schema: string) => {
      const { unmount } = wrap(
        <ErDiagramPanel tables={schemaTables} initialSchema={schema} />,
      );
      const legend = screen.queryByTestId('er-diagram-legend');
      const text = legend ? legend.textContent : null;
      unmount();
      return text;
    };

    expect(legendFor(withRealKey, 'shop')).toBe('Foreign key');
    expect(legendFor(tables, 'sales')).toBe('Matched by column name');
    expect(legendFor([...withRealKey, payments], 'shop')).toBe(
      'Foreign keyMatched by column name',
    );
    // No lines at all, so no legend.
    expect(legendFor(tables, 'audit')).toBeNull();
  });

  it('lists schemas without tables too, and says they are empty', () => {
    wrap(
      <ErDiagramPanel
        tables={tables}
        schemaNames={['sales', 'audit', 'staging']}
        initialSchema="sales"
      />,
    );

    fireEvent.mouseDown(screen.getByRole('combobox', { name: /Schema/ }));
    expect(
      screen.getAllByRole('option').map((option) => option.textContent),
    ).toEqual(['audit', 'sales', 'staging']);

    fireEvent.click(screen.getByRole('option', { name: 'staging' }));
    expect(screen.getByText('No tables in this schema.')).toBeInTheDocument();
  });

  it('starts on the first schema when none is given', () => {
    wrap(<ErDiagramPanel tables={tables} />);

    expect(screen.getByTestId('diagram')).toHaveTextContent('events');
  });

  it('says a schema without tables is empty instead of showing another one', () => {
    wrap(<ErDiagramPanel tables={tables} initialSchema="staging" />);

    expect(screen.getByText('No tables in this schema.')).toBeInTheDocument();
    expect(screen.queryByTestId('diagram')).not.toBeInTheDocument();
  });

  it('shows loading and errors instead of the diagram', () => {
    const { rerender } = wrap(<ErDiagramPanel tables={[]} isLoading />);
    expect(screen.getByRole('progressbar')).toBeInTheDocument();

    rerender(
      <ThemeProvider theme={theme}>
        <ErDiagramPanel tables={[]} error="Catalog unreachable" />
      </ThemeProvider>,
    );
    expect(screen.getByText('Catalog unreachable')).toBeInTheDocument();
    expect(screen.queryByTestId('diagram')).not.toBeInTheDocument();
  });

  it('asks before drawing a very large schema', () => {
    const manyTables = Array.from(
      { length: LARGE_SCHEMA_TABLES + 1 },
      (_, index) => ({
        name: `t${index}`,
        schema: 'big',
        columns: [{ name: 'id', typeName: 'INT' }],
      }),
    );
    wrap(<ErDiagramPanel tables={manyTables} />);

    expect(screen.queryByTestId('diagram')).not.toBeInTheDocument();
    expect(
      screen.getByText(
        new RegExp(`This schema has ${LARGE_SCHEMA_TABLES + 1} tables`),
      ),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Draw anyway' }));
    expect(screen.getByTestId('diagram')).toBeInTheDocument();
  });

  it('opens on a starting schema that arrives after the data loads', () => {
    const { rerender } = wrap(<ErDiagramPanel tables={[]} isLoading />);

    rerender(
      <ThemeProvider theme={theme}>
        <ErDiagramPanel tables={tables} initialSchema="sales" />
      </ThemeProvider>,
    );

    expect(screen.getByTestId('diagram')).toHaveTextContent('customers,orders');
  });

  describe('remembering', () => {
    beforeEach(() => window.localStorage.clear());

    it('opens on the schema shown last time when none is given', () => {
      const { unmount } = wrap(
        <ErDiagramPanel tables={tables} storageKey="conn-1" />,
      );
      fireEvent.mouseDown(screen.getByRole('combobox', { name: /Schema/ }));
      fireEvent.click(screen.getByRole('option', { name: 'sales' }));
      unmount();

      wrap(<ErDiagramPanel tables={tables} storageKey="conn-1" />);

      expect(screen.getByTestId('diagram')).toHaveTextContent(
        'customers,orders',
      );
    });

    it('keeps the last schema per connection', () => {
      const { unmount } = wrap(
        <ErDiagramPanel tables={tables} storageKey="conn-1" />,
      );
      fireEvent.mouseDown(screen.getByRole('combobox', { name: /Schema/ }));
      fireEvent.click(screen.getByRole('option', { name: 'sales' }));
      unmount();

      wrap(<ErDiagramPanel tables={tables} storageKey="conn-2" />);

      expect(screen.getByTestId('diagram')).toHaveTextContent('events');
    });

    it('still opens on the schema it was opened for', () => {
      const { unmount } = wrap(
        <ErDiagramPanel tables={tables} storageKey="conn-1" />,
      );
      fireEvent.mouseDown(screen.getByRole('combobox', { name: /Schema/ }));
      fireEvent.click(screen.getByRole('option', { name: 'sales' }));
      unmount();

      wrap(
        <ErDiagramPanel
          tables={tables}
          storageKey="conn-1"
          initialSchema="audit"
        />,
      );

      expect(screen.getByTestId('diagram')).toHaveTextContent('events');
    });

    it('uses the default schema when nothing was remembered', () => {
      wrap(
        <ErDiagramPanel
          tables={tables}
          storageKey="conn-1"
          defaultSchema="sales"
        />,
      );

      expect(screen.getByTestId('diagram')).toHaveTextContent(
        'customers,orders',
      );
    });

    it('skips a remembered schema that is gone', () => {
      window.localStorage.setItem(
        'dbt-studio:er-diagram:last-schema:conn-1',
        JSON.stringify('dropped'),
      );

      wrap(
        <ErDiagramPanel
          tables={tables}
          storageKey="conn-1"
          defaultSchema="sales"
        />,
      );

      expect(screen.getByTestId('diagram')).toHaveTextContent(
        'customers,orders',
      );
    });

    it('gives the diagram a layout key per connection and schema', () => {
      wrap(
        <ErDiagramPanel
          tables={tables}
          storageKey="conn-1"
          initialSchema="sales"
        />,
      );

      const diagram = screen.getByTestId('diagram');
      expect(diagram).toHaveAttribute(
        'data-layout-key',
        JSON.stringify(['conn-1', 'sales']),
      );
      expect(diagram).toHaveAttribute('data-export-name', 'sales');
    });

    it('remembers the layout and schema of an unnamed schema too', () => {
      const unnamed = [{ ...tables[0], schema: '' }];
      wrap(
        <ErDiagramPanel
          tables={unnamed}
          storageKey="conn-1"
          initialSchema=""
        />,
      );

      expect(screen.getByTestId('diagram')).toHaveAttribute(
        'data-layout-key',
        JSON.stringify(['conn-1', '']),
      );
      expect(
        window.localStorage.getItem('dbt-studio:er-diagram:last-schema:conn-1'),
      ).toBe(JSON.stringify(''));
    });

    it('brings back a remembered unnamed schema next to named ones', () => {
      window.localStorage.setItem(
        'dbt-studio:er-diagram:last-schema:conn-1',
        JSON.stringify(''),
      );
      const withUnnamed = [
        { ...tables[0], schema: '' },
        { ...tables[2], schema: 'main' },
      ];

      wrap(
        <ErDiagramPanel
          tables={withUnnamed}
          storageKey="conn-1"
          defaultSchema="main"
        />,
      );

      expect(screen.getByTestId('diagram')).toHaveTextContent('customers');
      expect(
        window.localStorage.getItem('dbt-studio:er-diagram:last-schema:conn-1'),
      ).toBe(JSON.stringify(''));
    });

    it('remembers nothing without a storage key', () => {
      wrap(<ErDiagramPanel tables={tables} initialSchema="sales" />);

      expect(screen.getByTestId('diagram')).toHaveAttribute(
        'data-layout-key',
        '',
      );
      expect(window.localStorage.length).toBe(0);
    });
  });
});
