/**
 * AnalyticsPagesTreeView — the Pages group, and the Build Static Site button,
 * which is disabled while the connection has no pages (issue #544).
 */

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';

import { AnalyticsPagesTreeView } from '../../../../src/extensions/analytics/renderer/AnalyticsPagesTreeView';
import type { AnalyticsPage } from '../../../../src/types/analyticsPages';

const mockUseGetAnalyticsPages = jest.fn();

jest.mock(
  '../../../../src/extensions/analytics/renderer/analyticsPages.controller',
  () => ({
    useGetAnalyticsPages: (...args: any[]) => mockUseGetAnalyticsPages(...args),
    useCreateAnalyticsPage: () => ({ mutate: jest.fn(), isLoading: false }),
    useUpdateAnalyticsPage: () => ({ mutate: jest.fn(), isLoading: false }),
    useDeleteAnalyticsPage: () => ({ mutate: jest.fn(), isLoading: false }),
  }),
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
  '../../../../src/extensions/analytics/renderer/AnalyticsPageItem',
  () => ({
    AnalyticsPageItem: ({ node }: any) => <li>{node.label}</li>,
    expandableItemIds: () => [],
    pageItemId: (id: string) => `page:${id}`,
    pageIdFromItemId: (id: string) =>
      id.startsWith('page:') ? id.slice(5) : null,
  }),
);

const theme = createTheme();
const renderTreeView = () =>
  render(
    <ThemeProvider theme={theme}>
      <AnalyticsPagesTreeView
        connectionId="conn-1"
        activePageId={null}
        onOpenPage={() => {}}
      />
    </ThemeProvider>,
  );

const page: AnalyticsPage = {
  id: 'page-1',
  connectionId: 'conn-1',
  title: 'Test Page',
  routePath: '/test-page',
  markdownContent: '',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const buildButton = () =>
  screen.getByRole('button', { name: 'Build Static Site' });

describe('AnalyticsPagesTreeView build button', () => {
  it('is disabled with a hint when there are no pages', () => {
    mockUseGetAnalyticsPages.mockReturnValue({ data: [], isLoading: false });
    renderTreeView();

    expect(buildButton()).toBeDisabled();
    // The tooltip text labels the wrapper around the build button
    expect(
      screen.getByLabelText('Create a page first to build the site'),
    ).toBeInTheDocument();
  });

  it('is enabled when there is at least one page', () => {
    mockUseGetAnalyticsPages.mockReturnValue({
      data: [page],
      isLoading: false,
    });
    renderTreeView();

    expect(buildButton()).toBeEnabled();
  });
});

describe('AnalyticsPagesTreeView Pages group', () => {
  it('lists the pages under a Pages root that folds like the Data tree', async () => {
    mockUseGetAnalyticsPages.mockReturnValue({
      data: [page],
      isLoading: false,
    });
    renderTreeView();

    const root = screen.getByText('Pages').closest('[role="treeitem"]');
    expect(root).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Test Page')).toBeVisible();

    fireEvent.click(screen.getByText('Pages'));
    expect(root).toHaveAttribute('aria-expanded', 'false');
    await waitFor(() =>
      expect(screen.queryByText('Test Page')).not.toBeInTheDocument(),
    );

    fireEvent.click(screen.getByText('Pages'));
    expect(await screen.findByText('Test Page')).toBeVisible();

    // The root's own buttons don't fold it
    fireEvent.click(screen.getByRole('button', { name: 'Create Page' }));
    expect(root).toHaveAttribute('aria-expanded', 'true');
    // Examples stay below, whatever the Pages tree does
    expect(screen.getByTestId('analytics-examples')).toBeInTheDocument();
  });

  it('says how to start when there are no pages', () => {
    mockUseGetAnalyticsPages.mockReturnValue({ data: [], isLoading: false });
    renderTreeView();

    expect(
      screen.getByText(
        'No analytics pages yet. Click + to create your first dashboard.',
      ),
    ).toBeVisible();
  });
});
