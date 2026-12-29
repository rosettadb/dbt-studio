import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import {
  Link,
  MemoryRouter,
  Route,
  Routes,
  useLocation,
} from 'react-router-dom';
import { AppShell } from '../../../../src/renderer/layouts/appLayout/AppShell';
import { AppLayout } from '../../../../src/renderer/layouts/appLayout';
import type { AiWorkspace } from '../../../../src/renderer/components/aiWorkspace/useAiWorkspace';
import type { ChatSession } from '../../../../src/types/chat';

// The window of Studio: the IDE (its sidebar, top menu and screens), or the
// AI workbench (its bar, the conversations, and one conversation as the
// main area) over the same screens, which stay mounted. The sidebar of the
// IDE stays next to the workspace; its item under Flows opens it.

const mockAppContext: {
  isAiWorkspace: boolean;
  setIsAiWorkspace: jest.Mock;
} = { isAiWorkspace: false, setIsAiWorkspace: jest.fn() };

jest.mock('../../../../src/renderer/hooks', () => ({
  useAppContext: () => mockAppContext,
}));
jest.mock('../../../../src/renderer/components', () => {
  const { Link: RouterLink } = jest.requireActual('react-router-dom');
  return {
    // Its items are links; the panel next to them is not shown beside the
    // workspace, which shows its own sidebar.
    Sidebar: ({
      content,
      isPanelHidden,
      onOpenAiWorkspace,
    }: {
      content?: React.ReactNode;
      isPanelHidden?: boolean;
      onOpenAiWorkspace?: () => void;
    }) => (
      <nav aria-label="IDE sidebar">
        {/* The real item opens the workspace without going to its route */}
        <button type="button" onClick={onOpenAiWorkspace}>
          Open AI Workbench
        </button>
        <RouterLink to="/app/ai-workspace">AI Workbench</RouterLink>
        <RouterLink to="/app/sql">SQL Editor</RouterLink>
        {!isPanelHidden && content}
      </nav>
    ),
    StatusBar: () => <footer>Status bar</footer>,
    // Its command palette opens the workspace the way the shell says
    Menu: () => {
      const { useAppLayoutContext } = jest.requireActual(
        '../../../../src/renderer/layouts/appLayout/context',
      );
      const layout = useAppLayoutContext();
      return (
        <div>
          Top menu
          <button type="button" onClick={() => layout?.openAiWorkspace?.()}>
            Palette: Go to AI Workbench
          </button>
        </div>
      );
    },
  };
});

let mockWorkspace: AiWorkspace;
const mockUseAiWorkspace = jest.fn();
let mockIsChatShown: boolean | undefined;
jest.mock(
  '../../../../src/renderer/components/aiWorkspace/useAiWorkspace',
  () => ({
    useAiWorkspace: (active: boolean, isChatShown?: boolean) => {
      mockUseAiWorkspace(active);
      mockIsChatShown = isChatShown;
      return mockWorkspace;
    },
  }),
);
jest.mock(
  '../../../../src/renderer/components/aiWorkspace/PluginsPage',
  () => ({
    PluginsPage: () => <div>Plugins page</div>,
  }),
);

const mockChatProps = jest.fn();
jest.mock('../../../../src/renderer/components/chat/ChatWindow', () => {
  const { useNavigate } = jest.requireActual('react-router-dom');
  const { createPortal } = jest.requireActual('react-dom');
  return {
    ChatWindow: (props: {
      scope: string;
      variant: string;
      headerPortal?: HTMLElement | null;
    }) => {
      const navigate = useNavigate();
      mockChatProps(props);
      return (
        <div>
          <span>
            Chat {props.scope} {props.variant}
          </span>
          <input aria-label="Message" />
          <button
            type="button"
            onClick={() => navigate('/app/settings/ai-providers')}
          >
            Manage providers
          </button>
          <button type="button" onClick={() => navigate('/app/sql')}>
            Open the SQL editor
          </button>
          {props.headerPortal &&
            createPortal(
              <button type="button">Voice mode</button>,
              props.headerPortal,
            )}
        </div>
      );
    },
  };
});

const session = (
  id: number,
  title: string,
  projectId: number | null,
): ChatSession =>
  ({
    id,
    title,
    projectId,
    scope: 'studio',
    folderId: null,
    inRecents: false,
    isPinned: false,
    createdAt: '2026-12-01 10:00:00',
    updatedAt: `2026-12-0${id} 11:00:00`,
  }) as ChatSession;

const shop = { id: 1, name: 'Shop', path: '/projects/shop' };

const makeWorkspace = (overrides: Partial<AiWorkspace> = {}): AiWorkspace => {
  const sessions = [
    session(3, 'Orders by month', 1),
    session(2, 'Churn model', 1),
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
    projects: [shop],
    groupBy: 'project',
    setGroupBy: jest.fn(),
    project: shop,
    ...overrides,
  };
};

const settingsPages = (
  <div>
    <Link to="/app/settings/general">General</Link>
    <Link to="/app/settings/ai-providers">AI Providers</Link>
  </div>
);

/** A page of the settings, the way the real one gives its list of pages. */
const SettingsPage: React.FC<{ name: string }> = ({ name }) => (
  <AppLayout sidebarContent={settingsPages}>
    <div>Settings page: {name}</div>
  </AppLayout>
);

const RouteProbe: React.FC = () => {
  const location = useLocation();
  return <output aria-label="Route">{location.pathname}</output>;
};

const tree = (initialRoute: string) => (
  <MemoryRouter initialEntries={[initialRoute]}>
    <RouteProbe />
    <Routes>
      <Route path="/app" element={<AppShell />}>
        <Route path="editor" element={<div>Editor screen</div>} />
        <Route path="sql" element={<div>SQL screen</div>} />
        <Route path="ai-workspace" element={null} />
        <Route
          path="settings/general"
          element={<SettingsPage name="General" />}
        />
        <Route
          path="settings/ai-providers"
          element={<SettingsPage name="AI Providers" />}
        />
      </Route>
    </Routes>
  </MemoryRouter>
);

const renderShell = (initialRoute = '/app/editor') => {
  const view = render(tree(initialRoute));
  return {
    ...view,
    /** The app has taken in a change of `isAiWorkspace`. */
    refresh: () => view.rerender(tree(initialRoute)),
  };
};

const route = () => screen.getByLabelText('Route').textContent;
// Looked up by its label and not by its role: an element that is hidden
// has no accessible name to be found by.
const chatArea = () =>
  document.querySelector('main[aria-label="AI workbench"]') as HTMLElement;
const screens = () => screen.getByText('Editor screen').closest('main')!;
/** The bar above the main area of the workspace. */
const workspaceBar = () =>
  chatArea().parentElement!.querySelector('.MuiToolbar-root') as HTMLElement;
const ideSidebar = () =>
  screen.getByRole('navigation', { name: 'IDE sidebar' });

describe('AppShell and the AI workbench', () => {
  beforeEach(() => {
    localStorage.clear();
    jest.clearAllMocks();
    mockAppContext.isAiWorkspace = false;
    mockAppContext.setIsAiWorkspace = jest.fn();
    mockWorkspace = makeWorkspace();
  });

  describe('the IDE', () => {
    it('shows the screens and nothing of the workspace by default', () => {
      renderShell();

      expect(screen.getByText('Editor screen')).toBeVisible();
      expect(screen.getByText('Top menu')).toBeVisible();
      expect(
        screen.getByRole('navigation', { name: 'IDE sidebar' }),
      ).toBeVisible();
      expect(screen.queryByText(/^Chat /u)).toBeNull();
      expect(
        screen.queryByRole('heading', { name: 'Rosetta AI Workbench' }),
      ).toBeNull();
      expect(
        screen.queryByRole('navigation', { name: 'Conversations' }),
      ).toBeNull();
      expect(mockAppContext.setIsAiWorkspace).not.toHaveBeenCalled();
      // The conversations are not loaded while the IDE is shown
      expect(mockUseAiWorkspace).toHaveBeenLastCalledWith(false);
    });

    it('goes from screen to screen without touching the workspace', () => {
      renderShell('/app/settings/general');

      fireEvent.click(screen.getByRole('link', { name: 'AI Providers' }));

      expect(screen.getByText('Settings page: AI Providers')).toBeVisible();
      expect(mockAppContext.setIsAiWorkspace).not.toHaveBeenCalled();
    });
  });

  describe('the AI workbench', () => {
    beforeEach(() => {
      mockAppContext.isAiWorkspace = true;
    });

    it('shows the conversation as the window and keeps the screens mounted, hidden', () => {
      renderShell();

      expect(screen.getByText('Chat studio workspace')).toBeVisible();
      expect(chatArea()).toBeVisible();
      // Still mounted: what is open in a screen survives the way back.
      expect(screen.getByText('Editor screen')).toBeInTheDocument();
      expect(screens()).not.toBeVisible();
      // The top menu of the IDE is out of the way; its sidebar stays, so
      // the screens are a click away
      expect(screen.getByText('Top menu')).not.toBeVisible();
      expect(ideSidebar()).toBeVisible();
      expect(screen.getByText('Status bar')).toBeVisible();
      expect(mockAppContext.setIsAiWorkspace).not.toHaveBeenCalled();
      expect(mockUseAiWorkspace).toHaveBeenLastCalledWith(true);
    });

    it('has the name of the workspace above its sidebar, and a bar with what is shown and the controls of the chat', () => {
      renderShell();

      expect(
        within(
          screen.getByRole('navigation', { name: 'Conversations' })
            .parentElement!,
        ).getByRole('heading', { name: 'Rosetta AI Workbench' }),
      ).toBeVisible();
      const bar = workspaceBar();
      expect(bar).toBeVisible();
      // The name of the conversation, with its project on hover
      expect(within(bar).getByText('Orders by month')).toBeVisible();
      expect(within(bar).getByTitle('Shop / Orders by month')).toBeVisible();
      // What the chat has in its header in the IDE is in this bar here
      expect(
        within(bar).getByRole('button', { name: 'Voice mode' }),
      ).toBeVisible();
      // The way to the IDE is its sidebar next to it
      expect(screen.queryByRole('button', { name: 'Open IDE' })).toBeNull();
    });

    it('shows the selected conversation, working on its project', () => {
      renderShell();

      expect(mockChatProps).toHaveBeenLastCalledWith(
        expect.objectContaining({
          scope: 'studio',
          variant: 'workspace',
          sessionId: 3,
          projectId: 1,
          projectPath: '/projects/shop',
        }),
      );
    });

    it('shows a conversation without a project', () => {
      mockWorkspace = makeWorkspace({
        project: undefined,
        selectedSession: session(5, 'Loose ends', null),
      });
      renderShell();

      expect(mockChatProps).toHaveBeenLastCalledWith(
        expect.objectContaining({
          sessionId: 5,
          projectId: null,
          projectPath: null,
        }),
      );
      expect(within(workspaceBar()).getByText('Loose ends')).toBeVisible();
    });

    it('leaves for a screen picked in the sidebar of the IDE', () => {
      renderShell();

      fireEvent.click(
        within(ideSidebar()).getByRole('link', { name: 'SQL Editor' }),
      );

      expect(route()).toBe('/app/sql');
      expect(mockAppContext.setIsAiWorkspace).toHaveBeenCalledWith(false);
    });

    it('leaves the IDE where it was when left in place (the command palette)', () => {
      const view = renderShell();

      mockAppContext.isAiWorkspace = false;
      view.refresh();

      expect(route()).toBe('/app/editor');
      expect(screen.getByText('Editor screen')).toBeVisible();
    });

    it('leaves the workspace when something in the chat goes to a screen', () => {
      renderShell();

      fireEvent.click(
        screen.getByRole('button', { name: 'Open the SQL editor' }),
      );

      expect(screen.getByText('SQL screen')).toBeInTheDocument();
      expect(mockAppContext.setIsAiWorkspace).toHaveBeenCalledWith(false);
    });

    it('shows a conversation picked in the sidebar', () => {
      renderShell();
      const conversations = screen.getByRole('navigation', {
        name: 'Conversations',
      });

      fireEvent.click(
        within(conversations).getByRole('button', { name: /Churn model/u }),
      );

      expect(mockWorkspace.selectSession).toHaveBeenCalledWith(2);
    });

    describe('its sidebar', () => {
      it('hides and comes back, and remembers which', () => {
        const first = renderShell();

        fireEvent.click(
          screen.getByRole('button', { name: 'Hide the sidebar' }),
        );
        expect(
          screen.queryByRole('navigation', { name: 'Conversations' }),
        ).toBeNull();
        expect(screen.getByText('Chat studio workspace')).toBeVisible();

        // Still hidden the next time Studio is opened
        first.unmount();
        renderShell();
        expect(
          screen.queryByRole('navigation', { name: 'Conversations' }),
        ).toBeNull();

        fireEvent.click(
          screen.getByRole('button', { name: 'Show the sidebar' }),
        );
        expect(
          screen.getByRole('navigation', { name: 'Conversations' }),
        ).toBeVisible();
      });
    });

    describe('maximized and minimized', () => {
      const maximize = () =>
        fireEvent.click(
          screen.getByRole('button', { name: 'Maximize the AI workbench' }),
        );
      const ideSidebarElement = () =>
        document.querySelector('nav[aria-label="IDE sidebar"]');

      it('starts minimized: the sidebar of the IDE has the settings', () => {
        renderShell();

        expect(ideSidebar()).toBeVisible();
        expect(screen.queryByRole('button', { name: 'Settings' })).toBeNull();
      });

      it('fills the window with a button for the AI settings, and remembers it', () => {
        const first = renderShell();

        maximize();

        // Hidden and not taken out: what it shows is kept
        expect(ideSidebarElement()).toBeInTheDocument();
        expect(ideSidebarElement()).not.toBeVisible();
        expect(chatArea()).toBeVisible();
        expect(screen.getByRole('button', { name: 'Settings' })).toBeVisible();

        // Still maximized the next time Studio is opened
        first.unmount();
        renderShell();
        expect(ideSidebarElement()).not.toBeVisible();

        fireEvent.click(
          screen.getByRole('button', { name: 'Minimize the AI workbench' }),
        );
        expect(ideSidebar()).toBeVisible();
        expect(screen.queryByRole('button', { name: 'Settings' })).toBeNull();
      });

      it('gives the IDE its sidebar back when the workspace is left', () => {
        const view = renderShell();
        maximize();

        mockAppContext.isAiWorkspace = false;
        view.refresh();

        expect(ideSidebar()).toBeVisible();
        expect(screen.getByText('Editor screen')).toBeVisible();
      });
    });

    describe('the plugins', () => {
      it('shows them in place of the conversation, which keeps what was typed', () => {
        renderShell();
        fireEvent.change(screen.getByRole('textbox', { name: 'Message' }), {
          target: { value: 'half a question' },
        });

        fireEvent.click(screen.getByRole('button', { name: 'Plugins' }));

        expect(screen.getByRole('region', { name: 'Plugins' })).toBeVisible();
        expect(screen.getByText('Plugins page')).toBeVisible();
        expect(chatArea()).not.toBeVisible();
        // The chat knows it is hidden (a microphone closes), and an answer
        // that ends meanwhile is not seen
        expect(mockChatProps).toHaveBeenLastCalledWith(
          expect.objectContaining({ isHidden: true }),
        );
        expect(mockIsChatShown).toBe(false);
        expect(screens()).not.toBeVisible();
        const bar = workspaceBar();
        expect(within(bar).getByText('Plugins')).toBeVisible();
        expect(within(bar).queryByText('Orders by month')).toBeNull();
        // The controls of the chat are not for this page
        expect(
          within(bar).getByRole('button', { name: 'Voice mode', hidden: true }),
        ).not.toBeVisible();
        expect(mockAppContext.setIsAiWorkspace).not.toHaveBeenCalled();
        expect(route()).toBe('/app/editor');

        // Back to a conversation: from the list
        fireEvent.click(screen.getByRole('button', { name: /Churn model/u }));

        expect(screen.queryByText('Plugins page')).toBeNull();
        expect(chatArea()).toBeVisible();
        expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue(
          'half a question',
        );
      });

      it('goes back to the conversation for a new one', () => {
        renderShell();
        fireEvent.click(screen.getByRole('button', { name: 'Plugins' }));

        fireEvent.click(
          screen.getByRole('button', { name: 'New Conversation' }),
        );

        // In Recents: no section or project was asked for
        expect(mockWorkspace.startConversation).toHaveBeenCalledWith(undefined);
        expect(chatArea()).toBeVisible();
      });
    });

    describe('the settings', () => {
      // The workspace has its own button for them while it is maximized
      beforeEach(() => localStorage.setItem('aiWorkspace:maximized', 'true'));

      const openSettings = () =>
        fireEvent.click(screen.getByRole('button', { name: 'Settings' }));

      it('opens them inside the workspace, with their pages in the sidebar', () => {
        renderShell();
        fireEvent.change(screen.getByRole('textbox', { name: 'Message' }), {
          target: { value: 'half a question' },
        });

        openSettings();

        expect(route()).toBe('/app/settings/ai-providers');
        expect(screen.getByText('Settings page: AI Providers')).toBeVisible();
        expect(chatArea()).not.toBeVisible();
        expect(mockAppContext.setIsAiWorkspace).not.toHaveBeenCalled();
        expect(within(workspaceBar()).getByText('Settings')).toBeVisible();
        // The list of conversations makes room for the pages of the settings
        expect(
          screen.queryByRole('navigation', { name: 'Conversations' }),
        ).toBeNull();
        const pages = screen.getByRole('navigation', { name: 'Settings' });
        expect(
          within(pages).getByRole('link', { name: 'General' }),
        ).toBeVisible();

        // Another page of the settings: still in the workspace
        fireEvent.click(
          within(pages).getByRole('link', { name: 'AI Providers' }),
        );
        expect(route()).toBe('/app/settings/ai-providers');
        expect(screen.getByText('Settings page: AI Providers')).toBeVisible();
        expect(mockAppContext.setIsAiWorkspace).not.toHaveBeenCalled();

        // Back: the conversation as it was left, the IDE where it was
        fireEvent.click(
          screen.getByRole('button', { name: 'Back to conversations' }),
        );
        expect(route()).toBe('/app/editor');
        expect(chatArea()).toBeVisible();
        expect(screens()).not.toBeVisible();
        expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue(
          'half a question',
        );
        expect(
          screen.getByRole('navigation', { name: 'Conversations' }),
        ).toBeVisible();
        expect(mockAppContext.setIsAiWorkspace).not.toHaveBeenCalled();
      });

      it('stays in the workspace when something in the chat opens a page of the settings', () => {
        renderShell();

        fireEvent.click(
          screen.getByRole('button', { name: 'Manage providers' }),
        );

        expect(route()).toBe('/app/settings/ai-providers');
        expect(screen.getByText('Settings page: AI Providers')).toBeVisible();
        expect(mockAppContext.setIsAiWorkspace).not.toHaveBeenCalled();

        fireEvent.click(
          screen.getByRole('button', { name: 'Back to conversations' }),
        );
        expect(route()).toBe('/app/editor');
        expect(chatArea()).toBeVisible();
      });

      it('brings the sidebar back for them when it was hidden', () => {
        renderShell();
        fireEvent.click(
          screen.getByRole('button', { name: 'Hide the sidebar' }),
        );

        fireEvent.click(
          screen.getByRole('button', { name: 'Manage providers' }),
        );

        // The pages of the settings and the way back are in it
        expect(
          screen.getByRole('button', { name: 'Back to conversations' }),
        ).toBeVisible();
        // What is remembered for the conversations is not changed by that
        expect(localStorage.getItem('aiWorkspace:sidebarOpen')).toBe('false');
      });

      it('shows the AI settings when the IDE was left on another page of the settings, and leaves the IDE there', () => {
        renderShell('/app/settings/general');

        openSettings();

        expect(route()).toBe('/app/settings/ai-providers');
        expect(screen.getByText('Settings page: AI Providers')).toBeVisible();

        fireEvent.click(
          screen.getByRole('button', { name: 'Back to conversations' }),
        );
        expect(route()).toBe('/app/settings/general');
        expect(chatArea()).toBeVisible();
        expect(mockAppContext.setIsAiWorkspace).not.toHaveBeenCalled();
      });

      it('leaves the IDE on the AI settings when it was there already', () => {
        renderShell('/app/settings/ai-providers');
        // The workspace starts on the conversation, wherever the IDE is
        expect(chatArea()).toBeVisible();

        openSettings();

        expect(route()).toBe('/app/settings/ai-providers');
        expect(screen.getByText('Settings page: AI Providers')).toBeVisible();

        fireEvent.click(
          screen.getByRole('button', { name: 'Back to conversations' }),
        );
        expect(route()).toBe('/app/settings/ai-providers');
        expect(chatArea()).toBeVisible();
        expect(mockAppContext.setIsAiWorkspace).not.toHaveBeenCalled();
      });

      it('goes back to the conversation with the item of the workspace, and the IDE back where it was', () => {
        renderShell();
        openSettings();
        fireEvent.click(screen.getByRole('link', { name: 'AI Providers' }));
        expect(mockChatProps).toHaveBeenLastCalledWith(
          expect.objectContaining({ isHidden: true }),
        );

        // Its sidebar is there while the workspace is minimized
        fireEvent.click(
          screen.getByRole('button', { name: 'Minimize the AI workbench' }),
        );
        fireEvent.click(
          within(ideSidebar()).getByRole('button', {
            name: 'Open AI Workbench',
          }),
        );

        expect(route()).toBe('/app/editor');
        expect(chatArea()).toBeVisible();
        expect(screens()).not.toBeVisible();
        expect(mockChatProps).toHaveBeenLastCalledWith(
          expect.objectContaining({ isHidden: false }),
        );
        expect(mockIsChatShown).toBe(true);
        expect(mockAppContext.setIsAiWorkspace).not.toHaveBeenCalled();
      });

      it('goes back to the conversation on the route of the workspace (the command palette)', () => {
        renderShell();
        openSettings();

        // Its sidebar is there while the workspace is minimized
        fireEvent.click(
          screen.getByRole('button', { name: 'Minimize the AI workbench' }),
        );
        fireEvent.click(
          within(ideSidebar()).getByRole('link', { name: 'AI Workbench' }),
        );

        expect(route()).toBe('/app/editor');
        expect(chatArea()).toBeVisible();
        expect(mockAppContext.setIsAiWorkspace).not.toHaveBeenCalled();
      });

      it('puts the IDE back where it was when the workspace is left in place from the settings', () => {
        const view = renderShell();
        openSettings();
        fireEvent.click(screen.getByRole('link', { name: 'AI Providers' }));

        // The command palette switches the workspace off
        mockAppContext.isAiWorkspace = false;
        view.refresh();

        expect(route()).toBe('/app/editor');
        expect(screen.getByText('Editor screen')).toBeVisible();
        // Going there was the workspace's own doing: nothing more is asked
        expect(mockAppContext.setIsAiWorkspace).not.toHaveBeenCalled();

        // The workspace starts on the conversation the next time
        mockAppContext.isAiWorkspace = true;
        view.refresh();
        expect(chatArea()).toBeVisible();
        expect(
          screen.getByRole('navigation', { name: 'Conversations' }),
        ).toBeVisible();
      });

      it('leaves the workspace when the settings lead to a screen', () => {
        const view = renderShell();
        openSettings();

        // A page of the settings opens a screen (a link to the SQL editor)
        fireEvent.click(
          screen.getByRole('button', {
            name: 'Open the SQL editor',
            hidden: true,
          }),
        );
        expect(mockAppContext.setIsAiWorkspace).toHaveBeenCalledWith(false);
        mockAppContext.isAiWorkspace = false;
        view.refresh();

        // The screen that was asked for stays
        expect(route()).toBe('/app/sql');
        expect(screen.getByText('SQL screen')).toBeVisible();
      });
    });
  });

  describe('its item in the sidebar of the IDE', () => {
    it('opens the workspace over the screen that is shown, which stays on its route', () => {
      renderShell();

      fireEvent.click(
        within(ideSidebar()).getByRole('button', { name: 'Open AI Workbench' }),
      );

      expect(mockAppContext.setIsAiWorkspace).toHaveBeenCalledWith(true);
      expect(route()).toBe('/app/editor');
    });

    it('goes back to the conversation from the plugins by the command palette, on the same route', () => {
      mockAppContext.isAiWorkspace = true;
      renderShell();
      fireEvent.click(screen.getByRole('button', { name: 'Plugins' }));

      fireEvent.click(
        screen.getByRole('button', {
          name: 'Palette: Go to AI Workbench',
          hidden: true,
        }),
      );

      expect(chatArea()).toBeVisible();
      expect(screen.queryByText('Plugins page')).toBeNull();
      expect(route()).toBe('/app/editor');
    });

    it('goes back to the conversation from the plugins', () => {
      mockAppContext.isAiWorkspace = true;
      renderShell();
      fireEvent.click(screen.getByRole('button', { name: 'Plugins' }));
      expect(chatArea()).not.toBeVisible();

      fireEvent.click(
        within(ideSidebar()).getByRole('button', { name: 'Open AI Workbench' }),
      );

      expect(chatArea()).toBeVisible();
      expect(screen.queryByText('Plugins page')).toBeNull();
      expect(route()).toBe('/app/editor');
    });

    it('opens the workspace from a screen by its route', () => {
      renderShell();

      fireEvent.click(
        within(ideSidebar()).getByRole('link', { name: 'AI Workbench' }),
      );

      expect(route()).toBe('/app/ai-workspace');
      expect(mockAppContext.setIsAiWorkspace).toHaveBeenCalledWith(true);
    });

    it('opens the workspace when the window starts on its route', () => {
      renderShell('/app/ai-workspace');

      expect(mockAppContext.setIsAiWorkspace).toHaveBeenCalledWith(true);
    });

    it('goes back to the screen before it when the workspace is left in place', () => {
      const view = renderShell();
      fireEvent.click(
        within(ideSidebar()).getByRole('link', { name: 'AI Workbench' }),
      );
      mockAppContext.isAiWorkspace = true;
      view.refresh();

      // The command palette switches it off: its route has no screen
      mockAppContext.isAiWorkspace = false;
      view.refresh();

      expect(route()).toBe('/app/editor');
      expect(screen.getByText('Editor screen')).toBeVisible();
    });

    it('keeps the screen picked in the sidebar when the workspace is left for it', () => {
      const view = renderShell();
      fireEvent.click(
        within(ideSidebar()).getByRole('link', { name: 'AI Workbench' }),
      );
      mockAppContext.isAiWorkspace = true;
      view.refresh();

      fireEvent.click(
        within(ideSidebar()).getByRole('link', { name: 'SQL Editor' }),
      );
      mockAppContext.isAiWorkspace = false;
      view.refresh();

      expect(route()).toBe('/app/sql');
      expect(screen.getByText('SQL screen')).toBeVisible();
    });
  });
});
