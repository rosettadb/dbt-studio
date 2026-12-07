import React from 'react';
import { render, screen } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { ProjectDataSection } from '../../../../src/renderer/components/sidebar/ProjectDataSection';

// --- what the section uses, recorded ----------------------------------------

const mockGetConnections = jest.fn();
const mockSchemaForConnection = jest.fn();
let mockDropdownConnections: { id: string }[] = [];
let mockTreeProps: { connectionId?: string; databaseName?: string } | null;

jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }));
jest.mock('../../../../src/renderer/controllers', () => ({
  useGetConnections: (includeDataLake?: boolean) =>
    mockGetConnections(includeDataLake),
}));
jest.mock('../../../../src/renderer/hooks/useSchemaForConnection', () => ({
  useSchemaForConnection: (connectionId?: string) => {
    mockSchemaForConnection(connectionId);
    return { data: { tables: [] }, isLoading: false, refetch: jest.fn() };
  },
}));
// The picked connection is the project's own
jest.mock('../../../../src/renderer/hooks/useProjectSqlConnection', () => ({
  useProjectSqlConnection: (_projectId: string, projectConnectionId: string) =>
    [projectConnectionId, jest.fn()] as const,
}));
jest.mock('../../../../src/renderer/components/panelHeaderDropdown', () => ({
  buildConnectionDropdownItems: (connections: { id: string }[]) => {
    mockDropdownConnections = connections;
    return [];
  },
  PanelHeaderDropdown: () => <div data-testid="connection-picker" />,
}));
jest.mock(
  '../../../../src/renderer/components/schemaTreeViewer/SchemaTreeViewerWithSchema',
  () => ({
    SchemaTreeViewerWithSchema: (props: any) => {
      mockTreeProps = props;
      return <div data-testid="schema-tree" />;
    },
  }),
);

const savedConnection = (id: string, connection: Record<string, unknown>) => ({
  id,
  connection,
});
const CONNECTIONS = [
  // This project's own, saved when it was made from a DuckLake instance
  savedConnection('lake-shop', {
    type: 'ducklake',
    name: 'lake_shop',
    instanceId: 'instance-1',
  }),
  // Another DuckLake project's
  savedConnection('lake-sales', {
    type: 'ducklake',
    name: 'lake_sales',
    instanceId: 'instance-2',
  }),
  savedConnection('pg', { type: 'postgres', name: 'warehouse' }),
];

const renderSection = (connectionId: string) =>
  render(
    <ThemeProvider theme={createTheme()}>
      <ProjectDataSection
        project={{ id: 'p1', name: 'shop', path: '/shop', connectionId } as any}
        open
        onToggle={jest.fn()}
      />
    </ThemeProvider>,
  );

describe('Project Data section', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockTreeProps = null;
    mockGetConnections.mockReturnValue({ data: CONNECTIONS });
  });

  it("shows a DuckLake project's connection, with its instance's tables", () => {
    renderSection('lake-shop');

    // The list with DuckLake connections, which the default one leaves out
    expect(mockGetConnections).toHaveBeenCalledWith(true);
    // Tables come from the DuckLake instance behind the saved connection
    expect(mockSchemaForConnection).toHaveBeenCalledWith('ducklake-instance-1');
    // Queries (and drags from the tree) still use the saved connection
    expect(screen.getByTestId('schema-tree')).toBeInTheDocument();
    expect(mockTreeProps).toEqual(
      expect.objectContaining({
        connectionId: 'lake-shop',
        databaseName: 'lake_shop',
      }),
    );
  });

  it("offers only this project's own DuckLake connection, not others'", () => {
    renderSection('lake-shop');

    expect(mockDropdownConnections.map((c) => c.id)).toEqual([
      'lake-shop',
      'pg',
    ]);
  });

  it('loads a regular connection by its own id, with no DuckLake ones', () => {
    renderSection('pg');

    expect(mockSchemaForConnection).toHaveBeenCalledWith('pg');
    expect(mockDropdownConnections.map((c) => c.id)).toEqual(['pg']);
  });
});
