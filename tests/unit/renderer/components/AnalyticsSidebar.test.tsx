import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { AnalyticsSidebar } from '../../../../src/extensions/analytics/renderer/AnalyticsSidebar';
import { useSchemaForConnection } from '../../../../src/extensionApi/studio/hooks';
import { useSchemaTreeContextMenu } from '../../../../src/extensionApi/studio/schemaTreeContextMenu';

jest.mock('../../../../src/extensionApi/studio/hooks', () => ({
  useSchemaForConnection: jest.fn(),
}));
// The tree: its props, and a row that can be right-clicked.
jest.mock('../../../../src/extensionApi/studio/schemaTreeViewer', () => ({
  SchemaTreeViewerWithSchema: ({
    databaseName,
    type,
    schema,
    filter,
    connectionId,
    draggable,
    onContextMenu,
  }: any) => (
    <div>
      <span>
        schema {databaseName} {type} {connectionId} filter:[{filter}]
        {draggable ? ' draggable' : ''}
      </span>
      {schema.map((table: any) => (
        <span key={table.name}>table {table.name}</span>
      ))}
      <button
        type="button"
        onClick={(event) =>
          onContextMenu(event, { kind: 'table', table: 'orders' })
        }
      >
        right-click orders
      </button>
    </div>
  ),
}));
jest.mock('../../../../src/extensionApi/studio/schemaTreeContextMenu', () => ({
  useSchemaTreeContextMenu: jest.fn(),
}));
jest.mock(
  '../../../../src/extensions/analytics/renderer/AnalyticsPagesTreeView',
  () => ({
    AnalyticsPagesTreeView: ({
      connectionId,
      connectionName,
      activePageId,
      onOpenPage,
    }: any) => (
      <div>
        <span>
          pages {connectionId} {connectionName} active:{String(activePageId)}
        </span>
        <button type="button" onClick={() => onOpenPage('p1')}>
          open p1
        </button>
      </div>
    ),
  }),
);

const mockSchema = useSchemaForConnection as jest.Mock;
const mockContextMenu = useSchemaTreeContextMenu as jest.Mock;

const schemaState = (state: Record<string, unknown>) => ({
  data: undefined,
  isLoading: false,
  isFetching: false,
  isError: false,
  refetch: jest.fn(),
  ...state,
});

const renderSidebar = (props: Partial<{ onOpenPage: jest.Mock }> = {}) =>
  render(
    <AnalyticsSidebar
      connectionId="c1"
      connectionName="Warehouse"
      connectionType="postgres"
      activePageId="p9"
      onOpenPage={props.onOpenPage ?? jest.fn()}
    />,
  );

const openDataTab = () =>
  fireEvent.click(screen.getByRole('tab', { name: 'Data' }));

describe('The Analytics side panel', () => {
  const onRowContextMenu = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    mockSchema.mockReturnValue(
      schemaState({
        data: { tables: [{ name: 'orders' }, { name: 'customers' }] },
      }),
    );
    mockContextMenu.mockReturnValue({
      onContextMenu: onRowContextMenu,
      menu: <span>schema menu</span>,
    });
  });

  it('opens on the Analytics tab with the pages of the connection', () => {
    const onOpenPage = jest.fn();
    renderSidebar({ onOpenPage });

    expect(
      screen.getByRole('tab', { name: 'Analytics', selected: true }),
    ).toBeTruthy();
    expect(screen.getByText('pages c1 Warehouse active:p9')).toBeTruthy();
    expect(screen.queryByText(/^schema/)).toBeNull();

    fireEvent.click(screen.getByText('open p1'));
    expect(onOpenPage).toHaveBeenCalledWith('p1');
  });

  it('shows the tables of the connection in the Data tab, ready to drag', () => {
    renderSidebar();
    openDataTab();

    expect(
      screen.getByRole('tab', { name: 'Data', selected: true }),
    ).toBeTruthy();
    expect(screen.queryByText(/^pages/)).toBeNull();
    expect(
      screen.getByText(/schema Warehouse postgres c1 filter:\[\] draggable/),
    ).toBeTruthy();
    expect(screen.getByText('table orders')).toBeTruthy();
    expect(screen.getByText('table customers')).toBeTruthy();
    // The same query the editor uses for autocomplete
    expect(mockSchema).toHaveBeenCalledWith('c1');
  });

  it('filters the tree by the search text, and clears it', () => {
    renderSidebar();
    openDataTab();

    fireEvent.change(screen.getByPlaceholderText('Search tables, columns...'), {
      target: { value: 'ord' },
    });
    expect(screen.getByText(/filter:\[ord\]/)).toBeTruthy();

    fireEvent.click(screen.getByLabelText('Clear search'));
    expect(screen.getByText(/filter:\[\]/)).toBeTruthy();
  });

  it('refreshes the schema from the button and from the right-click menu', () => {
    const refetch = jest.fn();
    mockSchema.mockReturnValue(
      schemaState({ data: { tables: [{ name: 'orders' }] }, refetch }),
    );
    renderSidebar();
    openDataTab();

    fireEvent.click(screen.getByLabelText('Refresh schema'));
    expect(refetch).toHaveBeenCalledTimes(1);

    // The menu copies names in the connection's dialect and refreshes; it
    // has no editor to insert into or rename through.
    const options = mockContextMenu.mock.calls.at(-1)[0];
    expect(options.connectionType).toBe('postgres');
    expect(options.onInsertText).toBeUndefined();
    expect(options.onRename).toBeUndefined();
    options.onRefresh();
    expect(refetch).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByText('right-click orders'));
    expect(onRowContextMenu).toHaveBeenCalledWith(expect.anything(), {
      kind: 'table',
      table: 'orders',
    });
    expect(screen.getByText('schema menu')).toBeTruthy();
  });

  it('disables refresh while the schema is loading again', () => {
    mockSchema.mockReturnValue(
      schemaState({ data: { tables: [{ name: 'orders' }] }, isFetching: true }),
    );
    renderSidebar();
    openDataTab();

    expect(
      (screen.getByLabelText('Refresh schema') as HTMLButtonElement).disabled,
    ).toBe(true);
    // The tree stays up while it reloads
    expect(screen.getByText('table orders')).toBeTruthy();
  });

  it('says when the schema is loading, empty or failed', () => {
    mockSchema.mockReturnValue(schemaState({ isLoading: true }));
    const { rerender } = renderSidebar();
    openDataTab();
    expect(screen.getByText('Loading schema...')).toBeTruthy();

    // A new element each time, or React skips the render
    const sidebar = () => (
      <AnalyticsSidebar
        connectionId="c1"
        connectionName="Warehouse"
        connectionType="postgres"
        activePageId={null}
        onOpenPage={jest.fn()}
      />
    );
    mockSchema.mockReturnValue(schemaState({ data: { tables: [] } }));
    rerender(sidebar());
    expect(screen.getByText('No schema available')).toBeTruthy();

    mockSchema.mockReturnValue(schemaState({ isError: true }));
    rerender(sidebar());
    expect(screen.getByText('Could not load the schema')).toBeTruthy();
    expect(screen.queryByText('No schema available')).toBeNull();
  });
});
