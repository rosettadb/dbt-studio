import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import type { NodeProps } from 'reactflow';
import {
  ErTableNode,
  type ErTableNodeData,
} from '../../../../src/extensions/er-diagram/renderer/ErTableNode';
import { buildErGraph } from '../../../../src/extensions/er-diagram/renderer/buildErGraph';

// React Flow can't draw in jsdom. The toolbar renders in place, like the
// real one does in React's tree.
jest.mock('reactflow', () => {
  // eslint-disable-next-line global-require
  const ReactInMock = require('react');
  return {
    Handle: () => null,
    NodeToolbar: ({
      children,
      isVisible,
    }: {
      children?: React.ReactNode;
      isVisible?: boolean;
    }) =>
      isVisible
        ? ReactInMock.createElement(ReactInMock.Fragment, null, children)
        : null,
    Position: { Left: 'left', Right: 'right', Top: 'top' },
    useUpdateNodeInternals: () => jest.fn(),
  };
});

const [orders] = buildErGraph([
  {
    name: 'orders',
    schema: 'main',
    columns: [{ name: 'id', typeName: 'INTEGER', primaryKey: true }],
  },
]).tables;

// The table's box in React Flow clicks the table; tableClick stands in.
const renderNode = (
  data: Partial<ErTableNodeData>,
  tableClick: () => void = () => {},
) =>
  render(
    <ThemeProvider theme={createTheme()}>
      {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
      <div onClick={tableClick}>
        <ErTableNode
          // eslint-disable-next-line react/jsx-props-no-spreading
          {...({
            id: orders.id,
            data: { ...orders, ...data },
          } as unknown as NodeProps<ErTableNodeData>)}
        />
      </div>
    </ThemeProvider>,
  );

describe('ErTableNode', () => {
  it('shows Hide table only on the clicked table', () => {
    renderNode({ onHide: jest.fn(), isSelected: false });

    expect(
      screen.queryByRole('button', { name: 'Hide table' }),
    ).not.toBeInTheDocument();
  });

  it('says Hide view on a view', () => {
    renderNode({ onHide: jest.fn(), isSelected: true, isView: true });

    expect(
      screen.getByRole('button', { name: 'Hide view' }),
    ).toBeInTheDocument();
  });

  it('hides the table without the click also reaching the table', () => {
    const onHide = jest.fn();
    const tableClick = jest.fn();
    renderNode({ onHide, isSelected: true }, tableClick);

    fireEvent.click(screen.getByRole('button', { name: 'Hide table' }));

    expect(onHide).toHaveBeenCalledWith(orders.id);
    expect(tableClick).not.toHaveBeenCalled();
  });

  it('borders a table at the end of the clicked line, without Hide table', () => {
    const { container } = renderNode({ onHide: jest.fn(), isLinkEnd: true });

    expect(container.querySelector('.MuiPaper-root')).toHaveStyle({
      borderWidth: '2px',
    });
    expect(
      screen.queryByRole('button', { name: 'Hide table' }),
    ).not.toBeInTheDocument();
  });

  it('keeps the thin border on a table nothing clicked', () => {
    const { container } = renderNode({});

    expect(container.querySelector('.MuiPaper-root')).not.toHaveStyle({
      borderWidth: '2px',
    });
  });
});
