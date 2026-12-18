import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from 'react-query';
import { DataLakeInstanceDetails } from '../../../../../src/renderer/components/dataLake/DataLakeInstanceDetails';
import { slotRegistry } from '../../../../../src/extensionHost/renderer/contributions.renderer';
import { STUDIO_SLOTS } from '../../../../../src/extensionApi/renderer';

jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => jest.fn(),
}));
jest.mock(
  '../../../../../src/renderer/controllers/duckLake.controller',
  () => ({
    duckLakeKeys: { all: ['ducklake'] },
    useRefreshDuckLakeInstanceHealth: () => ({
      mutate: jest.fn(),
      isLoading: false,
    }),
    useDuckLakeInstanceHealth: () => ({ data: undefined, isLoading: false }),
    useDuckLakeInstanceSnapshots: () => ({
      data: undefined,
      isLoading: false,
      isError: false,
    }),
  }),
);
// The tables tab, open first, has its own tests.
jest.mock(
  '../../../../../src/renderer/components/dataLake/DataLakeTablesView',
  () => ({ DataLakeTablesView: () => null }),
);

const instance = {
  id: 'lake-1',
  name: 'solar_lake',
  status: 'active',
  dataPath: 'C:/lake',
  catalog: { type: 'duckdb', duckdbPath: 'C:/lake/catalog.duckdb' },
} as unknown as React.ComponentProps<
  typeof DataLakeInstanceDetails
>['instance'];

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ThemeProvider theme={createTheme()}>
        <DataLakeInstanceDetails instance={instance} />
      </ThemeProvider>
    </QueryClientProvider>,
  );

describe('DataLake instance page: ER Diagram tab', () => {
  it('is not there without an extension filling its slot', () => {
    show();
    expect(screen.getByRole('tab', { name: 'Overview' })).toBeInTheDocument();
    expect(
      screen.queryByRole('tab', { name: 'ER Diagram' }),
    ).not.toBeInTheDocument();
  });

  it("shows the slot's content for this instance", () => {
    const seen = jest.fn();
    const added = slotRegistry(STUDIO_SLOTS.dataLakeInstanceErDiagram).add({
      id: 'er-diagram',
      Component: (props: Record<string, unknown>) => {
        seen(props);
        return <div data-testid="instance-er" />;
      },
    });
    const view = show();
    try {
      fireEvent.click(screen.getByRole('tab', { name: 'ER Diagram' }));

      expect(screen.getByTestId('instance-er')).toBeInTheDocument();
      expect(seen).toHaveBeenLastCalledWith({
        instanceId: 'lake-1',
        instanceName: 'solar_lake',
      });
    } finally {
      view.unmount();
      added.dispose();
    }
  });

  it('is not there when its only extension does not show for this instance', () => {
    const when = jest.fn(() => false);
    const added = slotRegistry(STUDIO_SLOTS.dataLakeInstanceErDiagram).add({
      id: 'er-diagram',
      when,
      Component: () => <div data-testid="instance-er" />,
    });
    const view = show();
    try {
      expect(
        screen.queryByRole('tab', { name: 'ER Diagram' }),
      ).not.toBeInTheDocument();
      expect(when).toHaveBeenCalledWith({
        instanceId: 'lake-1',
        instanceName: 'solar_lake',
      });
    } finally {
      view.unmount();
      added.dispose();
    }
  });

  it('goes back to the first tab when its extension is switched off', () => {
    const added = slotRegistry(STUDIO_SLOTS.dataLakeInstanceErDiagram).add({
      id: 'er-diagram',
      Component: () => <div data-testid="instance-er" />,
    });
    show();
    fireEvent.click(screen.getByRole('tab', { name: 'ER Diagram' }));

    act(() => added.dispose());

    expect(screen.queryByTestId('instance-er')).not.toBeInTheDocument();
    expect(screen.getAllByRole('tab')[0]).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });
});
