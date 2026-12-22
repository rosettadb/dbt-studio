import React from 'react';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import {
  WorkspaceSidebar,
  type WorkspaceView,
} from '../../../../src/renderer/components/aiWorkspace/WorkspaceSidebar';
import type { AiWorkspace } from '../../../../src/renderer/components/aiWorkspace/useAiWorkspace';
import type { ChatSession } from '../../../../src/types/chat';

// The sidebar of the AI workspace: the conversations (searched, grouped,
// pinned, moved into sections, renamed, deleted from their ⋯ menu), a new
// one, the sections, the plugins and the settings.

const MINUTE = 60_000;

/** A conversation that was last used so many minutes ago. */
const session = (
  id: number,
  title: string,
  projectId: number | null,
  minutesAgo = id,
): ChatSession =>
  ({
    id,
    title,
    projectId,
    scope: 'studio',
    folderId: null,
    inRecents: false,
    isPinned: false,
    createdAt: '2026-01-01 10:00:00',
    updatedAt: new Date(Date.now() - minutesAgo * MINUTE - 5_000).toISOString(),
  }) as ChatSession;

const shop = { id: 1, name: 'Shop', path: '/projects/shop' };
const lake = { id: 2, name: 'Lake', path: '/projects/lake' };

const makeWorkspace = (overrides: Partial<AiWorkspace> = {}): AiWorkspace => {
  const sessions = [
    session(11, 'Orders by month', 1, 5),
    session(12, 'Churn model', 1, 180),
    session(13, 'Ingest the lake', 2, 60 * 24 * 3),
    session(14, 'Loose ends', null, 0),
  ];
  return {
    sessions,
    isLoading: false,
    selectedSession: sessions[0],
    selectSession: jest.fn(),
    startConversation: jest.fn(),
    isStarting: false,
    renameSession: jest.fn(),
    deleteSession: jest.fn(),
    moveSession: jest.fn(),
    makePlainSession: jest.fn(),
    folders: [],
    createFolder: jest.fn(),
    renameFolder: jest.fn(),
    deleteFolder: jest.fn(),
    runningIds: [],
    unseenIds: [],
    projects: [shop, lake],
    groupBy: 'project',
    setGroupBy: jest.fn(),
    project: shop,
    ...overrides,
  };
};

const handlers = () => ({
  onShowChat: jest.fn(),
  onOpenPlugins: jest.fn(),
  onOpenSettings: jest.fn(),
  onCloseSettings: jest.fn(),
});

const renderSidebar = (
  workspace: AiWorkspace = makeWorkspace(),
  view: WorkspaceView = 'chat',
  settingsContent?: React.ReactNode,
) => {
  const on = handlers();
  const result = render(
    <WorkspaceSidebar
      workspace={workspace}
      view={view}
      settingsContent={settingsContent}
      {...on}
    />,
  );
  return { ...result, on, workspace };
};

/** The row of a conversation: the button that shows it. */
const row = (title: string) =>
  screen.getByRole('button', { name: new RegExp(`^${title}`, 'u') });
/**
 * A button that shows when its row is pointed at or has the focus (the ⋯
 * of a row, a new conversation in a group). Hidden until then, so it is
 * looked up by its label and not as something on screen.
 */
const rowAction = (name: string) =>
  screen.getByLabelText(name, { selector: 'button' });
/** The menu that opened last. */
const lastMenu = () => {
  const menus = screen.getAllByRole('menu');
  return menus[menus.length - 1];
};
/** Opens the ⋯ menu of a conversation. */
const openRowMenu = (title: string) => {
  fireEvent.click(rowAction(`More for ${title}`));
  return screen.getByRole('menu');
};
const rowTitles = () =>
  screen
    .getAllByRole('button')
    .filter((button) => button.hasAttribute('title'))
    .filter((button) => !button.hasAttribute('aria-expanded'))
    .map((button) => button.getAttribute('title'));

describe('the conversations in the sidebar', () => {
  it('lists them by project, with the ones of no project under "Recents"', () => {
    renderSidebar();

    expect(
      screen.getByRole('heading', { name: 'Projects' }),
    ).toBeInTheDocument();
    const shopGroup = screen.getByRole('button', { name: 'Shop' });
    const lakeGroup = screen.getByRole('button', { name: 'Lake' });
    expect(shopGroup).toHaveAttribute('aria-expanded', 'true');
    expect(lakeGroup).toHaveAttribute('aria-expanded', 'true');
    expect(
      screen.getByRole('heading', { name: 'Recents' }),
    ).toBeInTheDocument();
    // The group of the conversation used last comes first; in a group the
    // one used last comes first.
    expect(rowTitles()).toEqual([
      'Orders by month',
      'Churn model',
      'Ingest the lake',
      'Loose ends',
    ]);
  });

  it('says how long ago each was used', () => {
    renderSidebar();

    expect(within(row('Orders by month')).getByText('5m')).toBeInTheDocument();
    expect(within(row('Churn model')).getByText('3h')).toBeInTheDocument();
    expect(within(row('Ingest the lake')).getByText('3d')).toBeInTheDocument();
    expect(within(row('Loose ends')).getByText('now')).toBeInTheDocument();
  });

  it('marks the one that is shown, while a conversation is what is shown', () => {
    const { rerender, on, workspace } = renderSidebar();

    expect(row('Orders by month')).toHaveAttribute('aria-current', 'true');
    expect(row('Churn model')).not.toHaveAttribute('aria-current');

    rerender(<WorkspaceSidebar workspace={workspace} view="plugins" {...on} />);
    expect(row('Orders by month')).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('button', { name: 'Plugins' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('shows the one that is clicked', () => {
    const { on, workspace } = renderSidebar();

    fireEvent.click(row('Churn model'));

    expect(workspace.selectSession).toHaveBeenCalledWith(12);
    expect(on.onShowChat).toHaveBeenCalledTimes(1);
  });

  it('shows the assistant at work in place of the time, and keeps that conversation from being deleted', () => {
    renderSidebar(makeWorkspace({ runningIds: [12] }));

    const running = row('Churn model');
    expect(
      within(running).getByLabelText('The assistant is working'),
    ).toBeInTheDocument();
    expect(within(running).queryByText('3h')).toBeNull();
    expect(
      within(openRowMenu('Churn model')).getByRole('menuitem', {
        name: /^Delete/u,
      }),
    ).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('Stop the assistant first')).toBeInTheDocument();
  });

  it('deletes one the assistant is not working on', () => {
    renderSidebar(makeWorkspace({ runningIds: [12] }));

    expect(
      within(openRowMenu('Orders by month')).getByRole('menuitem', {
        name: 'Delete',
      }),
    ).not.toHaveAttribute('aria-disabled');
  });

  it('marks an answer that ended while another conversation was shown', () => {
    renderSidebar(makeWorkspace({ unseenIds: [12] }));

    expect(
      within(row('Churn model')).getByLabelText('New answer'),
    ).toBeInTheDocument();
    expect(within(row('Churn model')).queryByText('3h')).toBeNull();
  });

  it('closes and opens a group', () => {
    renderSidebar();
    const shopGroup = screen.getByRole('button', { name: 'Shop' });

    fireEvent.click(shopGroup);

    expect(shopGroup).toHaveAttribute('aria-expanded', 'false');
    expect(rowTitles()).toEqual(['Ingest the lake', 'Loose ends']);

    fireEvent.click(shopGroup);
    expect(rowTitles()).toContain('Orders by month');
  });

  it('shows the first five of a group, and more on request', () => {
    const many = Array.from({ length: 18 }, (_, index) =>
      session(100 + index, `Shop chat ${index + 1}`, 1, index + 1),
    );
    renderSidebar(makeWorkspace({ sessions: many, selectedSession: many[0] }));

    expect(rowTitles()).toHaveLength(5);

    fireEvent.click(screen.getByRole('button', { name: 'Show 10 more' }));
    expect(rowTitles()).toHaveLength(15);

    fireEvent.click(screen.getByRole('button', { name: 'Show 3 more' }));
    expect(rowTitles()).toHaveLength(18);
    expect(
      screen.queryByRole('button', { name: /^Show \d+ more$/u }),
    ).toBeNull();
  });

  it('shows the first ten of the ones without a group', () => {
    const many = Array.from({ length: 12 }, (_, index) =>
      session(200 + index, `Loose chat ${index + 1}`, null, index + 1),
    );
    renderSidebar(makeWorkspace({ sessions: many, selectedSession: many[0] }));

    // No groups: one list, under one title
    expect(
      screen.getByRole('heading', { name: 'Recents' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Projects' })).toBeNull();
    expect(rowTitles()).toHaveLength(10);

    fireEvent.click(screen.getByRole('button', { name: 'Show 2 more' }));
    expect(rowTitles()).toHaveLength(12);
  });

  it('says so while they are loaded, and when there are none', () => {
    const { rerender, on } = renderSidebar(
      makeWorkspace({
        sessions: [],
        selectedSession: undefined,
        isLoading: true,
      }),
    );
    expect(screen.getByRole('progressbar')).toBeInTheDocument();

    rerender(
      <WorkspaceSidebar
        workspace={makeWorkspace({ sessions: [], selectedSession: undefined })}
        view="chat"
        {...on}
      />,
    );
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.getByText('No conversations yet.')).toBeInTheDocument();
  });

  it('does not say there are none when the only ones are pinned', () => {
    const pinned = { ...session(21, 'Kept', null), isPinned: true };
    renderSidebar(
      makeWorkspace({ sessions: [pinned], selectedSession: pinned }),
    );

    expect(row('Kept')).toBeInTheDocument();
    expect(screen.queryByText('No conversations yet.')).toBeNull();
  });
});

describe('searching the conversations by name', () => {
  const search = () =>
    screen.getByRole('textbox', { name: 'Search conversations by name' });

  it('shows the ones whose name has what was typed, whatever the case', () => {
    renderSidebar();

    fireEvent.change(search(), { target: { value: 'CHURN' } });

    expect(rowTitles()).toEqual(['Churn model']);
    // Only the group that has a match
    expect(screen.getByRole('button', { name: 'Shop' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Lake' })).toBeNull();
  });

  it('shows every match: also past the first five and in a closed group', () => {
    const many = Array.from({ length: 8 }, (_, index) =>
      session(100 + index, `Shop chat ${index + 1}`, 1, index + 1),
    );
    renderSidebar(makeWorkspace({ sessions: many, selectedSession: many[0] }));
    fireEvent.click(screen.getByRole('button', { name: 'Shop' }));
    expect(rowTitles()).toHaveLength(0);

    fireEvent.change(search(), { target: { value: 'shop chat' } });

    expect(rowTitles()).toHaveLength(8);
    expect(
      screen.queryByRole('button', { name: /^Show \d+ more$/u }),
    ).toBeNull();
  });

  it('keeps every section open while searching: they cannot be closed then', () => {
    renderSidebar();

    fireEvent.change(search(), { target: { value: 'churn' } });

    const shopGroup = screen.getByRole('button', { name: 'Shop' });
    // Still reachable with the keyboard, so its buttons can be shown
    expect(shopGroup).toBeEnabled();
    expect(shopGroup).toHaveAttribute('aria-disabled', 'true');
    shopGroup.focus();
    expect(shopGroup).toHaveFocus();
    fireEvent.click(shopGroup);
    expect(shopGroup).toHaveAttribute('aria-expanded', 'true');
    expect(rowTitles()).toEqual(['Churn model']);
    fireEvent.click(rowAction('More for Shop'));
    expect(
      within(lastMenu()).getByRole('menuitem', { name: 'Collapse' }),
    ).toHaveAttribute('aria-disabled', 'true');
  });

  it('says so when nothing has that name, and is cleared with its button or Escape', () => {
    renderSidebar();

    fireEvent.change(search(), { target: { value: 'invoices' } });
    expect(
      screen.getByText('No conversation has that in its name.'),
    ).toBeInTheDocument();
    expect(rowTitles()).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(search()).toHaveValue('');
    expect(rowTitles()).toHaveLength(4);

    fireEvent.change(search(), { target: { value: 'invoices' } });
    fireEvent.keyDown(search(), { key: 'Escape' });
    expect(search()).toHaveValue('');
    expect(rowTitles()).toHaveLength(4);
  });
});

describe('starting a conversation', () => {
  it('starts one in Recents', () => {
    const { on, workspace } = renderSidebar();

    fireEvent.click(screen.getByRole('button', { name: 'New Conversation' }));

    expect(workspace.startConversation).toHaveBeenCalledWith(undefined);
    expect(on.onShowChat).toHaveBeenCalledTimes(1);
  });

  it('starts one in a project picked from the list of projects', () => {
    const { on, workspace } = renderSidebar();

    fireEvent.click(
      screen.getByRole('button', { name: 'New conversation in a project' }),
    );
    const menu = screen.getByRole('menu');
    expect(within(menu).getByText('New conversation in')).toBeInTheDocument();
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual(['Shop', 'Lake']);
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Lake' }));

    expect(workspace.startConversation).toHaveBeenCalledWith({ projectId: 2 });
    expect(on.onShowChat).toHaveBeenCalledTimes(1);
  });

  it('starts one in the project of a group from the group', () => {
    const { on, workspace } = renderSidebar();

    fireEvent.click(rowAction('New conversation in Lake'));

    expect(workspace.startConversation).toHaveBeenCalledWith({ projectId: 2 });
    expect(on.onShowChat).toHaveBeenCalledTimes(1);
    // The group stays as it was: the click was not on its name
    expect(screen.getByRole('button', { name: 'Lake' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });

  it('has no list of projects when there are none', () => {
    renderSidebar(makeWorkspace({ projects: [] }));

    expect(
      screen.queryByRole('button', { name: 'New conversation in a project' }),
    ).toBeNull();
    expect(
      screen.getByRole('button', { name: 'New Conversation' }),
    ).toBeEnabled();
  });

  it('waits while one is being started', () => {
    renderSidebar(makeWorkspace({ isStarting: true }));

    expect(
      screen.getByRole('button', { name: 'New Conversation' }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'New conversation in a project' }),
    ).toBeDisabled();
    expect(rowAction('New conversation in Shop')).toBeDisabled();
  });
});

describe('renaming a conversation', () => {
  // From its ⋯ menu: the field comes once the menu is gone.
  const startRename = () => {
    fireEvent.click(
      within(openRowMenu('Orders by month')).getByRole('menuitem', {
        name: 'Rename',
      }),
    );
    return screen.findByRole('textbox', { name: 'Conversation name' });
  };

  it('saves the name with Enter', async () => {
    const { workspace } = renderSidebar();
    const field = await startRename();
    expect(field).toHaveValue('Orders by month');

    fireEvent.change(field, { target: { value: 'Orders per month' } });
    fireEvent.keyDown(field, { key: 'Enter' });

    expect(workspace.renameSession).toHaveBeenCalledTimes(1);
    expect(workspace.renameSession).toHaveBeenCalledWith(
      11,
      'Orders per month',
    );
    expect(
      screen.queryByRole('textbox', { name: 'Conversation name' }),
    ).toBeNull();
  });

  it('saves the name with its button, and when the field is left', async () => {
    const { workspace } = renderSidebar();
    let field = await startRename();
    fireEvent.change(field, { target: { value: 'By button' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save name' }));
    expect(workspace.renameSession).toHaveBeenLastCalledWith(11, 'By button');

    field = await startRename();
    fireEvent.change(field, { target: { value: 'By leaving' } });
    fireEvent.blur(field, { relatedTarget: document.body });
    expect(workspace.renameSession).toHaveBeenLastCalledWith(11, 'By leaving');
    expect(workspace.renameSession).toHaveBeenCalledTimes(2);
  });

  it('keeps the old name with Escape or Cancel', async () => {
    const { workspace } = renderSidebar();
    let field = await startRename();
    fireEvent.change(field, { target: { value: 'Never mind' } });
    fireEvent.keyDown(field, { key: 'Escape' });
    // The field goes away and loses focus: that saves nothing
    fireEvent.blur(field);
    expect(
      screen.queryByRole('textbox', { name: 'Conversation name' }),
    ).toBeNull();

    field = await startRename();
    expect(field).toHaveValue('Orders by month');
    fireEvent.change(field, { target: { value: 'Never mind' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(workspace.renameSession).not.toHaveBeenCalled();
    expect(row('Orders by month')).toBeInTheDocument();
  });

  it('does not leave the field for a move between its own buttons', async () => {
    const { workspace } = renderSidebar();
    const field = await startRename();
    fireEvent.change(field, { target: { value: 'Half typed' } });

    fireEvent.blur(field, {
      relatedTarget: screen.getByRole('button', { name: 'Cancel' }),
    });

    expect(workspace.renameSession).not.toHaveBeenCalled();
    expect(
      screen.getByRole('textbox', { name: 'Conversation name' }),
    ).toHaveValue('Half typed');
  });
});

describe('deleting a conversation', () => {
  it('asks first, and deletes when that is confirmed', async () => {
    const { workspace } = renderSidebar();

    fireEvent.click(
      within(openRowMenu('Churn model')).getByRole('menuitem', {
        name: 'Delete',
      }),
    );

    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByText('Delete this conversation?'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/“Churn model”/u)).toBeInTheDocument();
    expect(workspace.deleteSession).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    expect(workspace.deleteSession).toHaveBeenCalledTimes(1);
    expect(workspace.deleteSession).toHaveBeenCalledWith(12);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('deletes nothing when that is cancelled', async () => {
    const { workspace } = renderSidebar();
    fireEvent.click(
      within(openRowMenu('Churn model')).getByRole('menuitem', {
        name: 'Delete',
      }),
    );

    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: 'Cancel',
      }),
    );

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(workspace.deleteSession).not.toHaveBeenCalled();
    expect(row('Churn model')).toBeInTheDocument();
  });
});

describe('pinning and moving a conversation', () => {
  it('opens the same menu with a right click', () => {
    renderSidebar();

    fireEvent.contextMenu(row('Churn model'));

    expect(
      within(screen.getByRole('menu'))
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual(['Pin', 'Rename', 'Move to…', 'Delete']);
  });

  it('pins one, and lists the pinned ones first under "Pinned"', () => {
    const { workspace, rerender, on } = renderSidebar();

    fireEvent.click(
      within(openRowMenu('Churn model')).getByRole('menuitem', {
        name: 'Pin',
      }),
    );
    expect(workspace.moveSession).toHaveBeenCalledWith(12, { isPinned: true });

    const pinned = makeWorkspace();
    pinned.sessions[1] = { ...pinned.sessions[1], isPinned: true };
    rerender(<WorkspaceSidebar workspace={pinned} view="chat" {...on} />);
    expect(screen.getByRole('heading', { name: 'Pinned' })).toBeInTheDocument();
    expect(rowTitles()[0]).toBe('Churn model');
    // Only among the pinned ones
    expect(rowTitles().filter((title) => title === 'Churn model')).toHaveLength(
      1,
    );
  });

  it('moves one into a section, to Recents, or back to its project', async () => {
    const { workspace } = renderSidebar(
      makeWorkspace({ folders: [{ id: 7, name: 'Reports' } as any] }),
    );

    fireEvent.click(
      within(openRowMenu('Churn model')).getByRole('menuitem', {
        name: 'Move to…',
      }),
    );
    await waitFor(() => expect(lastMenu()).toHaveTextContent('Move to'));
    const places = lastMenu();
    expect(
      within(places)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual(['Reports', 'Recents', 'Project Shop']);
    // Where it is now is marked, and picking it changes nothing
    expect(
      within(places).getByRole('menuitem', { name: 'Project Shop' }),
    ).toHaveClass('Mui-selected');

    fireEvent.click(within(places).getByRole('menuitem', { name: 'Reports' }));
    expect(workspace.moveSession).toHaveBeenCalledWith(12, {
      folderId: 7,
      inRecents: true,
      isPinned: false,
    });
  });
});

describe('the sections', () => {
  it('lists each, also an empty one, with a new conversation in it', () => {
    const { workspace, on } = renderSidebar(
      makeWorkspace({ folders: [{ id: 7, name: 'Reports' } as any] }),
    );

    expect(screen.getByRole('button', { name: 'Reports' })).toBeInTheDocument();
    expect(screen.getByText('No conversations yet.')).toBeInTheDocument();

    fireEvent.click(rowAction('New conversation in Reports'));
    expect(workspace.startConversation).toHaveBeenCalledWith({ folderId: 7 });
    expect(on.onShowChat).toHaveBeenCalledTimes(1);
  });

  it('makes a new one with the name that is typed', () => {
    const { workspace } = renderSidebar();

    fireEvent.click(screen.getByRole('button', { name: 'New section' }));
    const field = screen.getByRole('textbox', { name: 'Section name' });
    fireEvent.change(field, { target: { value: 'Ideas' } });
    fireEvent.keyDown(field, { key: 'Enter' });

    expect(workspace.createFolder).toHaveBeenCalledWith('Ideas');
    expect(screen.queryByRole('textbox', { name: 'Section name' })).toBeNull();
  });
});

describe('grouping the conversations', () => {
  it('offers by project, by repo, or not at all, and marks the one in use', () => {
    const { workspace } = renderSidebar();

    fireEvent.click(
      screen.getByRole('button', { name: 'Group conversations by' }),
    );
    const items = within(screen.getByRole('menu')).getAllByRole('menuitem');
    expect(items.map((item) => item.textContent)).toEqual([
      'Project',
      'Repo',
      'None',
    ]);
    expect(items[0]).toHaveClass('Mui-selected');
    expect(items[1]).not.toHaveClass('Mui-selected');

    fireEvent.click(items[1]);
    expect(workspace.setGroupBy).toHaveBeenCalledWith('repo');
  });

  it('groups by repo: clones of one repository share a group', () => {
    renderSidebar(
      makeWorkspace({
        groupBy: 'repo',
        projects: [
          { ...shop, repo: 'acme/analytics' },
          { ...lake, repo: 'acme/analytics' },
        ],
      }),
    );

    expect(screen.getByRole('heading', { name: 'Repos' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'acme/analytics' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Shop' })).toBeNull();
    expect(rowTitles()).toEqual([
      'Orders by month',
      'Churn model',
      'Ingest the lake',
      'Loose ends',
    ]);
  });

  it('is one list when not grouped', () => {
    renderSidebar(makeWorkspace({ groupBy: 'none' }));

    expect(
      screen.getByRole('heading', { name: 'Recents' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Shop' })).toBeNull();
    // The one used last first, whatever its project
    expect(rowTitles()).toEqual([
      'Loose ends',
      'Orders by month',
      'Churn model',
      'Ingest the lake',
    ]);
  });
});

describe('the plugins and the settings', () => {
  it('opens them', () => {
    const { on } = renderSidebar();

    fireEvent.click(screen.getByRole('button', { name: 'Plugins' }));
    expect(on.onOpenPlugins).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(on.onOpenSettings).toHaveBeenCalledTimes(1);
  });

  it('has no Settings button when there is nothing for it to open', () => {
    render(
      <WorkspaceSidebar
        workspace={makeWorkspace()}
        view="chat"
        {...handlers()}
        onOpenSettings={undefined}
      />,
    );

    expect(screen.getByRole('button', { name: 'Plugins' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Settings' })).toBeNull();
  });

  it('shows the pages of the settings in place of the conversations, with the way back', () => {
    const { on } = renderSidebar(
      makeWorkspace(),
      'settings',
      <a href="#general">General</a>,
    );

    const pages = screen.getByRole('navigation', { name: 'Settings' });
    expect(within(pages).getByRole('link', { name: 'General' })).toBeVisible();
    expect(
      screen.queryByRole('navigation', { name: 'Conversations' }),
    ).toBeNull();
    expect(screen.queryByText('Orders by month')).toBeNull();

    fireEvent.click(
      within(pages).getByRole('button', { name: 'Back to conversations' }),
    );
    expect(on.onCloseSettings).toHaveBeenCalledTimes(1);
  });
});
