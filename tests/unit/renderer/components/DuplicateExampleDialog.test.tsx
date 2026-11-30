import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { DuplicateExampleDialog } from '../../../../src/extensions/analytics/renderer/bi/examples/DuplicateExampleDialog';
import type { ExamplePage } from '../../../../src/extensions/analytics/renderer/bi/examples';

const example: ExamplePage = {
  id: 'example:sales-overview',
  title: 'Sales Overview',
  description: '',
  routePath: '/examples/sales-overview',
  markdown: '',
  resolve: () => [],
  sampleTables: [{ name: 'orders', columns: ['order_date', 'revenue'] }],
};

const renderDialog = (connectionName?: string) => {
  const handlers = { onCancel: jest.fn(), onDuplicate: jest.fn() };
  render(
    <DuplicateExampleDialog
      open
      example={example}
      connectionName={connectionName}
      // eslint-disable-next-line react/jsx-props-no-spreading
      {...handlers}
    />,
  );
  return handlers;
};

describe('Duplicating an example', () => {
  it('says the copy runs on the connection, and which sample table it reads', () => {
    renderDialog('jaffle_shop');

    expect(screen.getByText('Duplicate "Sales Overview"')).toBeTruthy();
    expect(screen.getAllByText('jaffle_shop')).toHaveLength(2);
    expect(
      screen.getByText('The queries read this sample table:'),
    ).toBeTruthy();
    expect(screen.getByText('orders')).toBeTruthy();
    expect(screen.getByText('order_date, revenue')).toBeTruthy();
  });

  it('names no connection when it has none', () => {
    renderDialog();

    expect(
      screen.getByText(/Your copy is saved with this connection/),
    ).toBeTruthy();
  });

  it('copies only on Duplicate', () => {
    const handlers = renderDialog('jaffle_shop');

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(handlers.onCancel).toHaveBeenCalled();
    expect(handlers.onDuplicate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Duplicate' }));
    expect(handlers.onDuplicate).toHaveBeenCalled();
  });
});
