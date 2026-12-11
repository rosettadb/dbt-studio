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
    <WorkspaceTopBar
      isSidebarOpen
      trail={['Shop', 'Orders by month']}
      isChatShown
      {...handlers}
      {...props}
    />,
  );
  return { ...view, handlers };
};

describe('WorkspaceTopBar', () => {
  it('has the logo and the name of the workspace', () => {
    const { container } = renderBar();

    expect(
      screen.getByRole('heading', { level: 1, name: 'Rosetta AI Workspace' }),
    ).toBeVisible();
    // The logo is decoration next to the name: nothing to read out
    const logo = container.querySelector('img');
    expect(logo).not.toBeNull();
    expect(logo).toHaveAttribute('alt', '');
  });

  it('says what is shown: the project, then the conversation', () => {
    renderBar();

    expect(screen.getByText('Shop')).toBeVisible();
    expect(screen.getByText('Orders by month')).toBeVisible();
    expect(screen.getByTitle('Shop / Orders by month')).toBeVisible();
  });

  it('says nothing more when there is nothing to name', () => {
    renderBar({ trail: [] });

    expect(screen.queryByTitle(/./u)).toBeNull();
  });

  it('opens the IDE', () => {
    const { handlers } = renderBar();

    fireEvent.click(screen.getByRole('button', { name: 'Open IDE' }));

    expect(handlers.onOpenIde).toHaveBeenCalledTimes(1);
  });

  it('hides and shows the sidebar, and says which it does', () => {
    const { handlers, rerender } = renderBar();
    const hide = screen.getByRole('button', { name: 'Hide the sidebar' });
    expect(hide).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(hide);
    expect(handlers.onToggleSidebar).toHaveBeenCalledTimes(1);

    rerender(
      <WorkspaceTopBar
        isSidebarOpen={false}
        trail={[]}
        isChatShown
        {...handlers}
      />,
    );
    expect(
      screen.getByRole('button', { name: 'Show the sidebar' }),
    ).toHaveAttribute('aria-pressed', 'false');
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
      <WorkspaceTopBar
        isSidebarOpen
        trail={['Plugins']}
        isChatShown={false}
        {...handlers}
      />,
    );
    expect(slot).not.toBeVisible();
  });
});
