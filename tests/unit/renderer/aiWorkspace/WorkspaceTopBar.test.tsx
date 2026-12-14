import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { WorkspaceTopBar } from '../../../../src/renderer/components/aiWorkspace/WorkspaceTopBar';

// The one bar of the AI workspace.

const renderBar = (
  props: Partial<React.ComponentProps<typeof WorkspaceTopBar>> = {},
) => {
  const handlers = {
    onToggleSidebar: jest.fn(),
    onHeaderSlot: jest.fn(),
    onOpenIde: jest.fn(),
  };
  const view = render(
    <WorkspaceTopBar isSidebarOpen isChatShown {...handlers} {...props} />,
  );
  return { ...view, handlers };
};

describe('WorkspaceTopBar', () => {
  it('has the logo and the name of the workspace', () => {
    const { container } = renderBar();

    expect(
      screen.getByRole('heading', { level: 1, name: 'Rosetta Studio AI Workspace' }),
    ).toBeVisible();
    // The logo is decoration next to the name: nothing to read out
    const logo = container.querySelector('img');
    expect(logo).not.toBeNull();
    expect(logo).toHaveAttribute('alt', '');
  });

  it('names no project or conversation: the sidebar shows which is open', () => {
    renderBar();

    expect(screen.queryByTitle(/./u)).toBeNull();
  });

  it('opens the IDE', () => {
    const { handlers } = renderBar();

    fireEvent.click(screen.getByRole('button', { name: 'Open IDE' }));

    expect(handlers.onOpenIde).toHaveBeenCalledTimes(1);
  });

  it('shows the sidebar again once it is hidden; the sidebar hides itself', () => {
    const { handlers, rerender } = renderBar();
    // While it is open, its own button hides it.
    expect(
      screen.queryByRole('button', { name: 'Hide the sidebar' }),
    ).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Show the sidebar' }),
    ).toBeNull();

    rerender(
      <WorkspaceTopBar isSidebarOpen={false} isChatShown {...handlers} />,
    );
    const show = screen.getByRole('button', { name: 'Show the sidebar' });
    fireEvent.click(show);
    expect(handlers.onToggleSidebar).toHaveBeenCalledTimes(1);
  });

  it('gives the chat a place for the controls of its header, shown only with the chat', () => {
    const { handlers, rerender } = renderBar();

    const slot = handlers.onHeaderSlot.mock.calls
      .map(([element]) => element)
      .find(Boolean) as HTMLElement;
    expect(slot).toBeInstanceOf(HTMLElement);
    expect(slot).toBeVisible();
    // Before the button that opens the IDE
    expect(
      slot.compareDocumentPosition(
        screen.getByRole('button', { name: 'Open IDE' }),
      ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    rerender(
      <WorkspaceTopBar isSidebarOpen isChatShown={false} {...handlers} />,
    );
    expect(slot).not.toBeVisible();
  });
});
