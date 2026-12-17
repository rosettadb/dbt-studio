import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { DataLakeTableDetails } from '../../../../../src/renderer/components/dataLake/DataLakeTableDetails';
import { slotRegistry } from '../../../../../src/extensionHost/renderer/contributions.renderer';
import { STUDIO_SLOTS } from '../../../../../src/extensionApi/renderer';

jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => jest.fn(),
  useParams: () => ({ instanceId: 'lake-1', tableName: 'orders' }),
}));
const mockLoadedTable = {
  data: {
    tableName: 'orders',
    schemaName: 'sales',
    tableUuid: 'uuid-1',
    beginSnapshot: 1,
  },
  isLoading: false,
  error: null,
};
let mockTableDetails: {
  data?: typeof mockLoadedTable.data;
  isLoading: boolean;
  error: null;
} = mockLoadedTable;
jest.mock(
  '../../../../../src/renderer/controllers/duckLake.controller',
  () => ({
    useDuckLakeTableDetails: () => mockTableDetails,
  }),
);
jest.mock('../../../../../src/renderer/hooks', () => ({
  useDuckLakeConnection: () => undefined,
}));
// The other tabs have their own tests.
jest.mock(
  '../../../../../src/renderer/components/dataLake/tableDetails/TableOverviewTab',
  () => ({ TableOverviewTab: () => null }),
);

const show = () =>
  render(
    <ThemeProvider theme={createTheme()}>
      <DataLakeTableDetails />
    </ThemeProvider>,
  );

describe('DataLake table page: ER Diagram tab', () => {
  afterEach(() => {
    mockTableDetails = mockLoadedTable;
  });

  it('is not there without an extension filling its slot', () => {
    show();
    expect(screen.getByRole('tab', { name: 'Overview' })).toBeInTheDocument();
    expect(
      screen.queryByRole('tab', { name: 'ER Diagram' }),
    ).not.toBeInTheDocument();
  });

  it("shows the slot's content for this table", () => {
    const seen = jest.fn();
    const added = slotRegistry(STUDIO_SLOTS.dataLakeTableErDiagram).add({
      id: 'er-diagram',
      Component: (props: Record<string, unknown>) => {
        seen(props);
        return <div data-testid="table-er" />;
      },
    });
    const view = show();
    try {
      fireEvent.click(screen.getByRole('tab', { name: 'ER Diagram' }));

      expect(screen.getByTestId('table-er')).toBeInTheDocument();
      expect(seen).toHaveBeenLastCalledWith({
        instanceId: 'lake-1',
        schemaName: 'sales',
        tableName: 'orders',
      });
    } finally {
      view.unmount();
      added.dispose();
    }
  });

  it('is not there when its only extension does not show for this table', () => {
    const when = jest.fn(() => false);
    const added = slotRegistry(STUDIO_SLOTS.dataLakeTableErDiagram).add({
      id: 'er-diagram',
      when,
      Component: () => <div data-testid="table-er" />,
    });
    const view = show();
    try {
      expect(
        screen.queryByRole('tab', { name: 'ER Diagram' }),
      ).not.toBeInTheDocument();
      expect(when).toHaveBeenCalledWith({
        instanceId: 'lake-1',
        schemaName: 'sales',
        tableName: 'orders',
      });
    } finally {
      view.unmount();
      added.dispose();
    }
  });

  it('asks an extension whether to show only once the table is loaded', () => {
    mockTableDetails = { isLoading: true, error: null };
    const when = jest.fn(({ schemaName }: Record<string, unknown>) =>
      (schemaName as string).startsWith('sales'),
    );
    const added = slotRegistry(STUDIO_SLOTS.dataLakeTableErDiagram).add({
      id: 'er-diagram',
      when,
      Component: () => <div data-testid="table-er" />,
    });
    const view = show();
    try {
      expect(when).not.toHaveBeenCalled();

      mockTableDetails = mockLoadedTable;
      view.rerender(
        <ThemeProvider theme={createTheme()}>
          <DataLakeTableDetails />
        </ThemeProvider>,
      );

      expect(
        screen.getByRole('tab', { name: 'ER Diagram' }),
      ).toBeInTheDocument();
      expect(when).toHaveBeenCalledWith({
        instanceId: 'lake-1',
        schemaName: 'sales',
        tableName: 'orders',
      });
    } finally {
      view.unmount();
      added.dispose();
    }
  });

  it('goes back to the first tab when its extension is switched off', () => {
    const added = slotRegistry(STUDIO_SLOTS.dataLakeTableErDiagram).add({
      id: 'er-diagram',
      Component: () => <div data-testid="table-er" />,
    });
    show();
    fireEvent.click(screen.getByRole('tab', { name: 'ER Diagram' }));

    act(() => added.dispose());

    expect(screen.queryByTestId('table-er')).not.toBeInTheDocument();
    expect(screen.getAllByRole('tab')[0]).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });
});
