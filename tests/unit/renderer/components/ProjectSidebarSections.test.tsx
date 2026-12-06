import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { ProjectSidebar } from '../../../../src/renderer/components/sidebar/project-sidebar';

jest.mock('split-pane-react', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => children,
  Pane: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('../../../../src/renderer/components', () => ({
  FileTreeViewer: () => <div data-testid="file-tree" />,
}));
jest.mock(
  '../../../../src/renderer/components/sidebar/ProjectDataSection',
  () => {
    // The real section header, without the connection and schema behind it
    const { SidebarSection } = jest.requireActual(
      '../../../../src/renderer/components/sidebar/SidebarSection',
    );
    return {
      ProjectDataSection: ({
        open,
        onToggle,
      }: {
        open: boolean;
        onToggle: () => void;
      }) => (
        <SidebarSection title="Data" open={open} onToggle={onToggle}>
          <div data-testid="data-body" />
        </SidebarSection>
      ),
    };
  },
);
jest.mock('../../../../src/renderer/components/sourceControl', () => ({
  SourceControlView: () => null,
}));
jest.mock('../../../../src/renderer/components/modals', () => ({
  AddConnectionModal: () => null,
  RemoveConnectionModal: () => null,
}));
jest.mock('../../../../src/renderer/controllers', () => ({
  useGetConnectionById: () => ({ data: undefined }),
  useGetConnections: () => ({ data: [] }),
  useGetFileStatuses: () => ({ data: [], refetch: jest.fn() }),
  useGetProjectFiles: () => ({ data: { path: '/shop', children: [] } }),
  useGetSelectedProject: () => ({ refetch: jest.fn() }),
  useGitIsInitialized: () => ({ data: false }),
  useUpdateProject: () => ({ mutate: jest.fn() }),
  useDuckLakeInstances: () => ({ data: [] }),
}));
jest.mock('../../../../src/renderer/context/TabsProvider', () => ({
  useTabs: () => ({ tabs: [] }),
}));
jest.mock('../../../../src/renderer/hooks/useRefreshProjectFiles', () => ({
  useRefreshProjectFiles: () => jest.fn(),
}));
jest.mock('../../../../src/renderer/services', () => ({
  projectsServices: {},
}));
jest.mock('../../../../src/extensionApi/renderer', () => ({
  Slot: () => <div data-testid="explorer-footer" />,
  STUDIO_SLOTS: { projectExplorerFooter: 'projectExplorerFooter' },
}));
jest.mock('../../../../src/connections/registry.renderer', () => ({
  connectionIcon: () => undefined,
  connectionLabel: () => undefined,
  connectionAccentColor: () => '#000',
}));
jest.mock('../../../../src/shared/projectTypes', () => ({
  projectTypeOf: (project: { type: string }) => ({
    capabilities: { dbt: project.type === 'dbt' },
  }),
}));

const renderSidebar = (type: string) =>
  render(
    <ThemeProvider theme={createTheme()}>
      <ProjectSidebar
        activeTab="explorer"
        project={{ id: 'p1', name: 'shop', path: '/shop', type } as any}
      />
    </ThemeProvider>,
  );

const header = (title: string) => screen.getByRole('button', { name: title });
const savedSections = () =>
  JSON.parse(localStorage.getItem('projectSidebarSections')!);

describe('Project sidebar: Files and Data sections', () => {
  beforeEach(() => localStorage.clear());

  it('splits a dbt project explorer into Files and Data, footer below', () => {
    renderSidebar('dbt');

    expect(header('Files')).toHaveAttribute('aria-expanded', 'true');
    expect(header('Data')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('file-tree')).toBeInTheDocument();
    expect(screen.getByTestId('data-body')).toBeInTheDocument();
    expect(screen.getByTestId('explorer-footer')).toBeInTheDocument();
  });

  it('keeps the plain file tree in other project types', () => {
    renderSidebar('analytics');

    expect(screen.queryByRole('button', { name: 'Files' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Data' })).toBeNull();
    expect(screen.getByTestId('file-tree')).toBeInTheDocument();
    expect(screen.getByTestId('explorer-footer')).toBeInTheDocument();
  });

  it('folds a section from its header and saves which are open', () => {
    renderSidebar('dbt');

    fireEvent.click(header('Files'));
    expect(screen.queryByTestId('file-tree')).toBeNull();
    expect(savedSections()).toEqual(
      expect.objectContaining({ filesOpen: false, dataOpen: true }),
    );

    fireEvent.click(header('Data'));
    expect(screen.queryByTestId('data-body')).toBeNull();
    expect(savedSections().dataOpen).toBe(false);
  });

  it('opens with the saved sections', () => {
    localStorage.setItem(
      'projectSidebarSections',
      JSON.stringify({ filesOpen: true, dataOpen: false, dataHeight: 200 }),
    );
    renderSidebar('dbt');

    expect(header('Data')).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId('file-tree')).toBeInTheDocument();
  });

  it('fills in fields an older saved value lacks', () => {
    // Saved by the design prototype, before "Database" became "Data"
    localStorage.setItem(
      'projectSidebarSections',
      JSON.stringify({
        filesOpen: true,
        databaseOpen: true,
        databaseHeight: 320,
      }),
    );
    renderSidebar('dbt');

    expect(header('Data')).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(header('Data'));
    expect(savedSections()).toEqual(
      expect.objectContaining({ dataOpen: false, dataHeight: 320 }),
    );
  });
});
