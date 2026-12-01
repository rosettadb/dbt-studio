import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  AnalyticsPageItem,
  expandableItemIds,
  pageIdFromItemId,
  pageItemId,
} from '../../../../src/extensions/analytics/renderer/AnalyticsPageItem';
import {
  AnalyticsTree,
  openOnKeyboardSelect,
} from '../../../../src/extensions/analytics/renderer/AnalyticsTree';
import type { AnalyticsTreeNode } from '../../../../src/types/analyticsPages';

const page = (label: string, pageId: string): AnalyticsTreeNode => ({
  label,
  pageId,
  routePath: `/${pageId}`,
  children: [],
});

const folder: AnalyticsTreeNode = {
  label: 'sales',
  pageId: null,
  routePath: null,
  children: [page('Q1 Report', 'q1'), page('Q2 Report', 'q2')],
};

const renderItem = (node: AnalyticsTreeNode, activePageId: string | null) => {
  const handlers = {
    onOpenPage: jest.fn(),
    onRenamePage: jest.fn(),
    onDeletePage: jest.fn(),
    onContextMenu: jest.fn(),
  };
  render(
    <AnalyticsTree
      defaultExpandedItems={expandableItemIds([node])}
      selectedItems={activePageId ? pageItemId(activePageId) : null}
      // The same wiring as the Pages tree
      onItemSelectionToggle={openOnKeyboardSelect((itemId) => {
        const pageId = pageIdFromItemId(itemId);
        if (pageId) handlers.onOpenPage(pageId);
      })}
    >
      {/* eslint-disable-next-line react/jsx-props-no-spreading */}
      <AnalyticsPageItem node={node} {...handlers} />
    </AnalyticsTree>,
  );
  return handlers;
};

const row = (label: string) =>
  screen.getByText(label).closest('.MuiTreeItem-content') as HTMLElement;

describe('An Analytics page in the Pages tree', () => {
  it('opens the page, and shows it selected when open', () => {
    const handlers = renderItem(page('Sales Report', 'p1'), 'p1');

    expect(row('Sales Report').classList).toContain('Mui-selected');
    fireEvent.click(screen.getByText('Sales Report'));
    expect(handlers.onOpenPage).toHaveBeenCalledWith('p1');
  });

  it('renames, deletes and right-clicks without opening the page', () => {
    const handlers = renderItem(page('Sales Report', 'p1'), null);

    expect(row('Sales Report').classList).not.toContain('Mui-selected');
    fireEvent.click(screen.getByLabelText('Rename page'));
    expect(handlers.onRenamePage).toHaveBeenCalledWith('p1', 'Sales Report');
    fireEvent.click(screen.getByLabelText('Delete page'));
    expect(handlers.onDeletePage).toHaveBeenCalledWith('p1', 'Sales Report');
    fireEvent.contextMenu(screen.getByText('Sales Report'));
    expect(handlers.onContextMenu).toHaveBeenCalledWith(
      expect.anything(),
      'p1',
      'Sales Report',
    );
    expect(handlers.onOpenPage).not.toHaveBeenCalled();
  });

  it('folds a folder of pages, which has no page actions itself', async () => {
    const handlers = renderItem(folder, 'q2');

    expect(screen.getByText('Q1 Report')).toBeTruthy();
    expect(row('Q2 Report').classList).toContain('Mui-selected');
    // Only the two pages can be renamed
    expect(screen.getAllByLabelText('Rename page')).toHaveLength(2);

    fireEvent.click(screen.getByText('sales'));
    await waitFor(() => expect(screen.queryByText('Q1 Report')).toBeNull());
    expect(handlers.onOpenPage).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('sales'));
    expect(await screen.findByText('Q1 Report')).toBeTruthy();
  });

  it.each(['Enter', ' '])('opens a page with the %p key', (key) => {
    const handlers = renderItem(page('Sales Report', 'p1'), null);
    const item = screen
      .getByText('Sales Report')
      .closest('[role="treeitem"]') as HTMLElement;
    fireEvent.focus(item);
    fireEvent.keyDown(item, { key });
    expect(handlers.onOpenPage).toHaveBeenCalledWith('p1');
  });

  it("doesn't open a page from keys pressed on its buttons", () => {
    const handlers = renderItem(page('Sales Report', 'p1'), null);
    fireEvent.keyDown(screen.getByLabelText('Rename page'), { key: ' ' });
    fireEvent.keyDown(screen.getByLabelText('Delete page'), { key: 'Enter' });
    expect(handlers.onOpenPage).not.toHaveBeenCalled();
  });

  it('opens or closes a folder with Enter, without opening a page', async () => {
    const handlers = renderItem(folder, null);
    const item = screen
      .getByText('sales')
      .closest('[role="treeitem"]') as HTMLElement;
    fireEvent.focus(item);
    fireEvent.keyDown(item, { key: 'Enter' });
    await waitFor(() => expect(screen.queryByText('Q1 Report')).toBeNull());
    expect(handlers.onOpenPage).not.toHaveBeenCalled();
  });

  it('keeps open every row that has rows under it', () => {
    const nested: AnalyticsTreeNode = {
      ...page('Overview', 'overview'),
      children: [folder],
    };
    expect(expandableItemIds([nested, page('Other', 'other')])).toEqual([
      'page:overview',
      'folder:/overview/sales',
    ]);
  });

  it('gives folders under pages with the same title different ids', () => {
    const reports = (parent: string): AnalyticsTreeNode => ({
      label: 'Reports',
      pageId: null,
      routePath: `/${parent}/reports`,
      children: [page('Q1', `${parent}-q1`)],
    });
    const a = { ...page('Overview', 'a'), children: [reports('a')] };
    const b = { ...page('Overview', 'b'), children: [reports('b')] };
    const ids = expandableItemIds([a, b]);
    expect(ids).toEqual([
      'page:a',
      'folder:/a/reports',
      'page:b',
      'folder:/b/reports',
    ]);
    // Renaming a parent doesn't change its folders' ids.
    expect(expandableItemIds([{ ...a, label: 'Renamed' }])).toEqual([
      'page:a',
      'folder:/a/reports',
    ]);
  });
});
