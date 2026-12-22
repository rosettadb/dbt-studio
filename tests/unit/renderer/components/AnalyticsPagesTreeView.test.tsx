/**
 * AnalyticsPagesTreeView (Plan 101a): the connection as the root row, its
 * folders and pages under it, the connection's site menu, and the warning
 * when the pages could not be moved to files.
 */

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';

import { AnalyticsPagesTreeView } from '../../../../src/extensions/analytics/renderer/AnalyticsPagesTreeView';
import type { AnalyticsPage } from '../../../../src/types/analyticsPages';

const mockUseGetAnalyticsPages = jest.fn();
const mockUseGetAnalyticsFolders = jest.fn();
const mockUseStorage = jest.fn();
const mockCreateFolder = jest.fn();
const mockCreatePage = jest.fn();

const mutation = (mutate = jest.fn()) => ({ mutate, isLoading: false });

jest.mock(
  '../../../../src/extensions/analytics/renderer/analyticsPages.controller',
  () => ({
    useGetAnalyticsPages: (...args: any[]) => mockUseGetAnalyticsPages(...args),
    useGetAnalyticsFolders: (...args: any[]) =>
      mockUseGetAnalyticsFolders(...args),
    useAnalyticsStorageInfo: (...args: any[]) => mockUseStorage(...args),
    useCreateAnalyticsPage: () => mutation(mockCreatePage),
    useUpdateAnalyticsPage: () => mutation(),
    useDeleteAnalyticsPage: () => mutation(),
    useCreateAnalyticsFolder: () => mutation(mockCreateFolder),
    useRenameAnalyticsFolder: () => mutation(),
    useDeleteAnalyticsFolder: () => mutation(),
  }),
);

jest.mock(
  '../../../../src/extensions/analytics/renderer/analyticsPages.service',
  () => ({ AnalyticsPagesService: { revealLibrary: jest.fn() } }),
);

jest.mock(
  '../../../../src/extensions/analytics/renderer/staticSite.controller',
  () => ({
    useGetStaticSiteState: () => ({ data: null, refetch: jest.fn() }),
    useDeleteStaticSiteBuild: () => ({ mutate: jest.fn(), isLoading: false }),
  }),
);

jest.mock(
  '../../../../src/extensions/analytics/renderer/staticSite.service',
  () => ({
    StaticSiteService: { subscribeToBuildProgress: jest.fn(() => () => {}) },
  }),
);

jest.mock(
  '../../../../src/extensions/analytics/renderer/StaticSiteBuildDialog',
  () => ({ StaticSiteBuildDialog: () => null }),
);
jest.mock(
  '../../../../src/extensions/analytics/renderer/StaticSitePublishDialog',
  () => ({ StaticSitePublishDialog: () => null }),
);

jest.mock(
  '../../../../src/extensions/analytics/renderer/AnalyticsPageItem',
  () => ({
    AnalyticsPageItem: ({ node }: any) => (
      <li>
        {node.label}
        {node.children.map((child: any) => (
          <span key={child.label}>{child.label}</span>
        ))}
      </li>
    ),
    expandableItemIds: () => [],
    pageItemId: (id: string) => `page:${id}`,
    folderItemId: (p: string) => `folder:/${p}`,
    isAnalyticsDrag: () => false,
    readDragItem: () => null,
  }),
);

const theme = createTheme();
const renderTreeView = (connectionName?: string) =>
  render(
    <ThemeProvider theme={theme}>
      <AnalyticsPagesTreeView
        connectionId="conn-1"
        connectionName={connectionName}
        activePageId={null}
        onOpenPage={() => {}}
      />
    </ThemeProvider>,
  );

const page = (id: string, title: string, routePath: string): AnalyticsPage => ({
  id,
  connectionId: 'conn-1',
  title,
  routePath,
  markdownContent: `---\ntitle: "${title}"\n---\n`,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  mockUseGetAnalyticsFolders.mockReturnValue({ data: [] });
  mockUseStorage.mockReturnValue({ data: { storage: 'files', path: '/x' } });
});

describe('AnalyticsPagesTreeView', () => {
  it('lists pages under a Pages root, which folds like the Data tree', async () => {
    mockUseGetAnalyticsPages.mockReturnValue({
      data: [page('p1', 'Test Page', '/test-page')],
      isLoading: false,
    });
    renderTreeView('Warehouse');

    const root = screen.getByText('Pages').closest('[role="treeitem"]');
    expect(root).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Test Page')).toBeVisible();

    fireEvent.click(screen.getByText('Pages'));
    expect(root).toHaveAttribute('aria-expanded', 'false');
    await waitFor(() =>
      expect(screen.queryByText('Test Page')).not.toBeInTheDocument(),
    );
    // Examples stay below, whatever the Pages tree does
    expect(screen.getByTestId('analytics-examples')).toBeInTheDocument();
  });

  it('shows folders as sections, empty ones too', () => {
    mockUseGetAnalyticsPages.mockReturnValue({
      data: [page('p1', 'Q4 Review', '/sales-reports/q4-review')],
      isLoading: false,
    });
    mockUseGetAnalyticsFolders.mockReturnValue({
      data: [
        { path: 'sales-reports', title: 'Sales reports' },
        { path: 'human-resources', title: 'Human resources' },
      ],
    });
    renderTreeView();

    expect(screen.getByText('Pages')).toBeInTheDocument();
    expect(screen.getByText('Sales reports')).toBeInTheDocument();
    expect(screen.getByText('Human resources')).toBeInTheDocument();
    expect(screen.getByText('Q4 Review')).toBeInTheDocument();
  });

  it('creates a folder from the root row', async () => {
    mockUseGetAnalyticsPages.mockReturnValue({ data: [], isLoading: false });
    renderTreeView();

    fireEvent.click(screen.getByLabelText('New folder'));
    fireEvent.change(screen.getByLabelText('Folder name'), {
      target: { value: 'Sales reports' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(mockCreateFolder).toHaveBeenCalledWith(
      { connectionId: 'conn-1', path: 'sales-reports', title: 'Sales reports' },
      expect.anything(),
    );
  });

  it('builds the site from the Pages row once there are pages', () => {
    mockUseGetAnalyticsPages.mockReturnValue({ data: [], isLoading: false });
    const { unmount } = renderTreeView();
    expect(screen.getByLabelText('Build static site')).toBeDisabled();
    unmount();

    mockUseGetAnalyticsPages.mockReturnValue({
      data: [page('p1', 'A', '/a')],
      isLoading: false,
    });
    renderTreeView();
    expect(screen.getByLabelText('Build static site')).toBeEnabled();
    // The menu has what follows a build, not the row's buttons again
    fireEvent.click(screen.getByLabelText('Connection actions'));
    expect(
      screen.getByRole('menuitem', { name: 'Publish site' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('menuitem', { name: /New page|New folder|Build/ }),
    ).not.toBeInTheDocument();
  });

  it('shows the examples in a section that is open at first and then remembers the choice', () => {
    mockUseGetAnalyticsPages.mockReturnValue({ data: [], isLoading: false });
    const { unmount } = renderTreeView();

    const header = screen.getByRole('button', { name: /Examples/ });
    expect(header).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Sales Overview')).toBeInTheDocument();

    // Closed by the user: stays closed next time
    fireEvent.click(header);
    expect(header).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Sales Overview')).not.toBeInTheDocument();
    unmount();

    renderTreeView();
    expect(screen.getByRole('button', { name: /Examples/ })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  it('says how to start when there are no pages', () => {
    mockUseGetAnalyticsPages.mockReturnValue({ data: [], isLoading: false });
    renderTreeView();

    expect(
      screen.getByText(
        'No analytics pages yet. Use Create Page below to make your first dashboard.',
      ),
    ).toBeVisible();
  });

  it('turns folders off and says why when pages are still in the database', () => {
    mockUseGetAnalyticsPages.mockReturnValue({ data: [], isLoading: false });
    mockUseStorage.mockReturnValue({
      data: { storage: 'database', error: 'disk full' },
    });
    renderTreeView();

    expect(
      screen.getByText(/Pages are still read from the database/),
    ).toHaveTextContent('disk full');
    expect(screen.queryByLabelText('New folder')).not.toBeInTheDocument();
  });
});
