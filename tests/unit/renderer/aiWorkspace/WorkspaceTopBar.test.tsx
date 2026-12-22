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
  const maximizing = { isMaximized: false, onToggleMaximized: jest.fn() };

  it('gives the chat a place for the controls of its header, shown only with the chat', () => {
    const onHeaderSlot = jest.fn();
    const { rerender } = render(
      <WorkspaceControls
        onHeaderSlot={onHeaderSlot}
        isChatShown
        {...maximizing}
      />,
    );

    const slot = onHeaderSlot.mock.calls
      .map(([element]) => element)
      .find(Boolean) as HTMLElement;
    expect(slot).toBeInstanceOf(HTMLElement);
    expect(slot).toBeVisible();

    rerender(
      <WorkspaceControls
        onHeaderSlot={onHeaderSlot}
        isChatShown={false}
        {...maximizing}
      />,
    );
    expect(slot).not.toBeVisible();
    // The workspace can be minimized from its other pages too
    expect(
      screen.getByRole('button', { name: 'Maximize the AI workspace' }),
    ).toBeVisible();
  });

  it('maximizes and minimizes the workspace, whichever it is not', () => {
    const onToggleMaximized = jest.fn();
    const controls = (isMaximized: boolean) => (
      <WorkspaceControls
        onHeaderSlot={jest.fn()}
        isChatShown
        isMaximized={isMaximized}
        onToggleMaximized={onToggleMaximized}
      />
    );
    const { rerender } = render(controls(false));

    fireEvent.click(
      screen.getByRole('button', { name: 'Maximize the AI workspace' }),
    );
    expect(onToggleMaximized).toHaveBeenCalledTimes(1);

    rerender(controls(true));
    fireEvent.click(
      screen.getByRole('button', { name: 'Minimize the AI workspace' }),
    );
    expect(onToggleMaximized).toHaveBeenCalledTimes(2);
  });

  it('has the controls of the chat last, right of the maximize button', () => {
    const onHeaderSlot = jest.fn();
    render(
      <WorkspaceControls
        onHeaderSlot={onHeaderSlot}
        isChatShown
        {...maximizing}
      />,
    );

    const slot = onHeaderSlot.mock.calls
      .map(([element]) => element)
      .find(Boolean) as HTMLElement;
    const maximize = screen.getByRole('button', {
      name: 'Maximize the AI workspace',
    });
    expect(maximize.compareDocumentPosition(slot)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it('has no way to the IDE of its own: the sidebar next to it is', () => {
    render(
      <WorkspaceControls
        onHeaderSlot={jest.fn()}
        isChatShown
        {...maximizing}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Open IDE' })).toBeNull();
  });
});
