import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { SqlTabManager } from '../../../../src/extensions/sql/renderer/sqlTabs';
import { SqlTabState } from '../../../../src/extensions/sql/renderer/types';
import type { SchemaView } from '../../../../src/extensionApi/renderer';

const tab: SqlTabState = {
  id: 't1',
  connectionId: 'c1',
  connectionName: 'my_postgres',
  connectionType: 'postgres',
  query: 'select 1',
  isModified: false,
  isLoading: false,
};

describe('SqlTabManager context menu copy', () => {
  const originalExecCommand = document.execCommand;
  let setData: jest.Mock;

  beforeEach(() => {
    setData = jest.fn();
    document.execCommand = jest.fn(() => {
      const event = new Event('copy', { cancelable: true }) as Event & {
        clipboardData: { setData: jest.Mock };
      };
      event.clipboardData = { setData };
      document.dispatchEvent(event);
      return true;
    });
  });

  afterEach(() => {
    document.execCommand = originalExecCommand;
  });

  it.each([
    ['Copy Query', 'select 1'],
    ['Copy Connection Name', 'my_postgres'],
  ])('%s copies the tab value', (label, expected) => {
    render(
      <ThemeProvider theme={createTheme()}>
        <SqlTabManager
          tabs={[tab]}
          activeTabId="t1"
          onSelect={jest.fn()}
          onClose={jest.fn()}
          onReorder={jest.fn()}
        />
      </ThemeProvider>,
    );

    fireEvent.contextMenu(screen.getByText('my_postgres'));
    fireEvent.click(screen.getByText(label));

    expect(setData).toHaveBeenCalledWith('text/plain', expected);
  });
});

describe('SqlTabManager schema view tabs', () => {
  const erView: SchemaView = {
    id: 'er-diagram',
    label: 'Show ER diagram',
    icon: () => <svg data-testid="er-view-icon" />,
    Component: () => null,
  };
  const erTab: SqlTabState = {
    ...tab,
    id: 't2',
    query: '',
    schemaView: { viewId: 'er-diagram', schema: 'sales' },
  };
  const renderTabs = (tabs: SqlTabState[], onClose = jest.fn()) =>
    render(
      <ThemeProvider theme={createTheme()}>
        <SqlTabManager
          tabs={tabs}
          activeTabId="t2"
          onSelect={jest.fn()}
          onClose={onClose}
          onReorder={jest.fn()}
          schemaViews={[erView]}
        />
      </ThemeProvider>,
    );

  it("is named after its schema, with its view's icon", () => {
    renderTabs([tab, erTab]);
    expect(screen.getByText('sales')).toBeInTheDocument();
    expect(screen.getByTestId('er-view-icon')).toBeInTheDocument();
    expect(screen.getByText('my_postgres')).toBeInTheDocument();
  });

  it('names an unnamed default schema "default"', () => {
    renderTabs([
      { ...erTab, schemaView: { viewId: 'er-diagram', schema: '' } },
    ]);
    expect(screen.getByText('default')).toBeInTheDocument();
  });

  it('closes with its close button', () => {
    const onClose = jest.fn();
    renderTabs([erTab], onClose);
    fireEvent.click(screen.getByRole('button', { name: 'Close sales tab' }));
    expect(onClose).toHaveBeenCalledWith('t2');
  });

  it('has no Copy Query entry: it has no query', () => {
    renderTabs([erTab]);
    fireEvent.contextMenu(screen.getByText('sales'));
    expect(screen.queryByText('Copy Query')).not.toBeInTheDocument();
    expect(screen.getByText('Copy Connection Name')).toBeInTheDocument();
  });
});
