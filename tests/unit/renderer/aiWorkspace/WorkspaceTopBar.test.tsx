import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { WorkspaceTopBar } from '../../../../src/renderer/components/aiWorkspace/WorkspaceTopBar';
import { WorkspaceControls } from '../../../../src/renderer/components/aiWorkspace/WorkspaceControls';

// The bar above the main area of the AI workspace, and the controls at its
// right end.

const renderBar = (
  props: Partial<React.ComponentProps<typeof WorkspaceTopBar>> = {},
) => {
  const onToggleSidebar = jest.fn();
  const view = render(
    <WorkspaceTopBar
      isSidebarOpen
      onToggleSidebar={onToggleSidebar}
      title="Orders by month"
      projectName="Shop"
      {...props}
    />,
  );
  return { ...view, onToggleSidebar };
};

describe('WorkspaceTopBar', () => {
  it('names what is shown, with its project on hover', () => {
    renderBar();

    expect(screen.getByText('Orders by month')).toBeVisible();
    expect(screen.getByTitle('Shop / Orders by month')).toBeVisible();
  });

  it('leaves the name of the workspace to the sidebar while that is open', () => {
    renderBar();

    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Show the sidebar' }),
    ).toBeNull();
  });

  it('has the name, without a logo, and the way back to the sidebar while that is hidden', () => {
    const { container, onToggleSidebar } = renderBar({
      isSidebarOpen: false,
    });

    expect(
      screen.getByRole('heading', { level: 1, name: 'Rosetta AI Workspace' }),
    ).toBeVisible();
    // The logo is the one of the Studio sidebar next to the workspace.
    expect(container.querySelector('img')).toBeNull();

    const show = screen.getByRole('button', { name: 'Show the sidebar' });
    expect(show).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(show);
    expect(onToggleSidebar).toHaveBeenCalledTimes(1);
  });

  it('shows what is given for its right end', () => {
    renderBar({ children: <button type="button">Extra</button> });

    expect(screen.getByRole('button', { name: 'Extra' })).toBeVisible();
  });
});

describe('WorkspaceControls', () => {
  it('gives the chat a place for the controls of its header, shown only with the chat', () => {
    const onHeaderSlot = jest.fn();
    const { rerender } = render(
      <WorkspaceControls onHeaderSlot={onHeaderSlot} isChatShown />,
    );

    const slot = onHeaderSlot.mock.calls
      .map(([element]) => element)
      .find(Boolean) as HTMLElement;
    expect(slot).toBeInstanceOf(HTMLElement);
    expect(slot).toBeVisible();

    rerender(
      <WorkspaceControls onHeaderSlot={onHeaderSlot} isChatShown={false} />,
    );
    expect(slot).not.toBeVisible();
  });

  it('has no way to the IDE of its own: the sidebar next to it is', () => {
    render(<WorkspaceControls onHeaderSlot={jest.fn()} isChatShown />);

    expect(screen.queryByRole('button', { name: 'Open IDE' })).toBeNull();
  });
});
