import React from 'react';
import { render, screen } from '@testing-library/react';
import { TableErDiagramTab } from '../../../../../src/renderer/components/dataLake/tableDetails/TableErDiagramTab';
import { erLayoutKey } from '../../../../../src/renderer/components/erDiagram/erDiagramStorage';

jest.mock(
  '../../../../../src/renderer/controllers/duckLake.controller',
  () => ({
    useDuckLakeSchema: () => ({ data: undefined, isLoading: false }),
    useDuckLakeInstance: () => ({ data: { name: 'solar_lake' } }),
  }),
);

// The diagram itself is tested on its own; this shows what it was given.
jest.mock('../../../../../src/renderer/components/erDiagram/ErDiagram', () => ({
  ErDiagram: (props: Record<string, string>) => (
    <div
      data-testid="diagram"
      data-export-name={props.exportName}
      data-layout-key={props.layoutKey}
      data-view-options-key={props.viewOptionsKey}
    />
  ),
}));

describe('TableErDiagramTab', () => {
  const renderTab = () =>
    render(
      <TableErDiagramTab
        instanceId="inst-1"
        schemaName="main"
        tableName="inverters"
      />,
    );

  it('names the export after the instance, schema and table', () => {
    renderTab();

    expect(screen.getByTestId('diagram')).toHaveAttribute(
      'data-export-name',
      'solar_lake-main-inverters',
    );
  });

  it("remembers its layout apart from the instance diagram's", () => {
    renderTab();

    const layoutKey = screen
      .getByTestId('diagram')
      .getAttribute('data-layout-key');
    expect(layoutKey).toBe(
      erLayoutKey('ducklake-table:inst-1', 'main.inverters'),
    );
    expect(layoutKey).not.toBe(erLayoutKey('ducklake-instance:inst-1', 'main'));
  });

  it("uses the instance's view choices", () => {
    renderTab();

    expect(screen.getByTestId('diagram')).toHaveAttribute(
      'data-view-options-key',
      'ducklake-instance:inst-1',
    );
  });
});
