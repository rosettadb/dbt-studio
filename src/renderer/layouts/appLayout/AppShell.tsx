import React from 'react';
import { Box, CssBaseline } from '@mui/material';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Sidebar, StatusBar, Menu } from '../../components';
import { ChatWindow } from '../../components/chat/ChatWindow';
import { workspaceMainColor } from '../../components/chat/chatLook';
import { PluginsPage } from '../../components/aiWorkspace/PluginsPage';
import {
  WorkspaceSidebar,
  type WorkspaceView,
} from '../../components/aiWorkspace/WorkspaceSidebar';
import { WorkspaceBrand } from '../../components/aiWorkspace/WorkspaceBrand';
import { WorkspaceControls } from '../../components/aiWorkspace/WorkspaceControls';
import { WorkspaceTopBar } from '../../components/aiWorkspace/WorkspaceTopBar';
import { StyledToolbar } from '../../components/menu/styles';
import {
  AI_WORKSPACE_ITEM_ID,
  AI_WORKSPACE_PATH,
} from '../../components/sidebar/elements';
import { ResizablePane } from '../../components/resizablePane';
import { useAiWorkspace } from '../../components/aiWorkspace/useAiWorkspace';
import { useAppContext } from '../../hooks';
import { useReportOpenTool } from '../../hooks/useReportOpenTool';
import { STUDIO_CHAT_SCOPE } from '../../../types/agentEvents';
import { Content, Main, Root, ContentColumn } from './styles';
import { AppLayoutContext, AppLayoutSlots } from './context';

const SETTINGS_PATH = '/app/settings';
/** The settings page the workspace opens. */
const AI_SETTINGS_ROUTE = `${SETTINGS_PATH}/ai-providers`;
const SIDEBAR_OPEN_KEY = 'aiWorkspace:sidebarOpen';
const MAXIMIZED_KEY = 'aiWorkspace:maximized';

/** The path of a route, without its query. */
const pathOf = (route: string) => route.split('?')[0];

const isSettingsPath = (pathname: string) =>
  pathname === SETTINGS_PATH || pathname.startsWith(`${SETTINGS_PATH}/`);

const readSidebarOpen = (): boolean => {
  try {
    return localStorage.getItem(SIDEBAR_OPEN_KEY) !== 'false';
  } catch {
    return true;
  }
};

const readMaximized = (): boolean => {
  try {
    return localStorage.getItem(MAXIMIZED_KEY) === 'true';
  } catch {
    return false;
  }
};

export const AppShell: React.FC = () => {
  const [slots, setSlots] = React.useState<AppLayoutSlots>({});
  const { isAiWorkspace = false, setIsAiWorkspace } = useAppContext();

  // Set further down, once what it needs is there.
  const openAiWorkspaceRef = React.useRef<() => void>(() => undefined);
  const ctxValue = React.useMemo(
    () => ({ setSlots, openAiWorkspace: () => openAiWorkspaceRef.current() }),
    [],
  );
  const location = useLocation();
  const navigate = useNavigate();
  // Home has no top bar, so its page area also gets the top bar's 37px
  // (36px bar + 1px border) that Main's height normally leaves out.
  const isOnHome = location.pathname === '/app';

  // What the main area of the workspace shows.
  const [view, setViewState] = React.useState<WorkspaceView>('chat');
  // The conversations of the AI workspace; nothing is loaded while the IDE
  // is shown.
  const workspace = useAiWorkspace(isAiWorkspace, view === 'chat');
  const viewRef = React.useRef<WorkspaceView>(view);
  const setView = React.useCallback((next: WorkspaceView) => {
    viewRef.current = next;
    setViewState(next);
  }, []);
  const [isWorkspaceSidebarOpen, setIsWorkspaceSidebarOpen] =
    React.useState(readSidebarOpen);
  const toggleWorkspaceSidebar = () =>
    setIsWorkspaceSidebarOpen((open) => {
      try {
        localStorage.setItem(SIDEBAR_OPEN_KEY, String(!open));
      } catch {
        // Still holds until the window is closed.
      }
      return !open;
    });
  // Maximized, the workspace fills the window: the sidebar of the IDE, with
  // its settings, is hidden, and the workspace has a button for its own.
  const [isWorkspaceMaximized, setIsWorkspaceMaximized] =
    React.useState(readMaximized);
  const toggleWorkspaceMaximized = () =>
    setIsWorkspaceMaximized((maximized) => {
      try {
        localStorage.setItem(MAXIMIZED_KEY, String(!maximized));
      } catch {
        // Still holds until the window is closed.
      }
      return !maximized;
    });
  // The list of settings pages and the way back are in the sidebar: the
  // settings bring it back when it was hidden (something in the chat can
  // open them), so that they are never a page without a way around. Hiding
  // it again afterwards works as always; what is remembered is not touched.
  React.useEffect(() => {
    if (view === 'settings') setIsWorkspaceSidebarOpen(true);
  }, [view]);
  // Where the chat puts the controls of its header, and its side panel: that
  // stands next to the main area, as tall as the sidebar.
  const [headerSlot, setHeaderSlot] = React.useState<HTMLElement | null>(null);
  const [sidePanelSlot, setSidePanelSlot] = React.useState<HTMLElement | null>(
    null,
  );
  const [isSidePanelOpen, setIsSidePanelOpen] = React.useState(false);

  const route = `${location.pathname}${location.search}`;
  const shownRouteRef = React.useRef(route);
  // Where the IDE was when the workspace opened the settings: closing them
  // (or going to the IDE from them) puts it back there.
  const returnRouteRef = React.useRef<string | null>(null);
  // A route the workspace went to itself (the way back from the settings).
  const ownRouteRef = React.useRef<string | null>(null);
  const isAiWorkspaceRef = React.useRef(isAiWorkspace);
  isAiWorkspaceRef.current = isAiWorkspace;
  // The screen that was shown before the sidebar item of the workspace was
  // clicked: leaving the workspace in place (something in the chat opens
  // the screen that is already there) goes back to it, as the workspace's
  // own route has no screen.
  const routeBeforeWorkspaceRef = React.useRef<string | null>(null);
  // The route while the workspace was last shown: leaving it by going to a
  // screen (an item of the sidebar) is told apart from leaving it in place.
  const workspaceRouteRef = React.useRef(route);
  if (isAiWorkspace) workspaceRouteRef.current = route;

  // Going to a screen (a link in the chat, a command, a widget that opens
  // something) leaves the AI workspace: the screen is what was asked for.
  // The settings are the exception: the workspace shows them itself, so
  // setting something up does not take the conversation away.
  React.useEffect(() => {
    if (shownRouteRef.current === route) return;
    const previousRoute = shownRouteRef.current;
    shownRouteRef.current = route;
    if (ownRouteRef.current === route) {
      ownRouteRef.current = null;
      return;
    }
    ownRouteRef.current = null;
    // The workspace's own route (a link, the command palette) opens it.
    if (pathOf(route) === AI_WORKSPACE_PATH) {
      if (!isAiWorkspaceRef.current) {
        routeBeforeWorkspaceRef.current = previousRoute;
        setIsAiWorkspace?.(true);
        return;
      }
      // Open already, on its settings or plugins: back to the conversation,
      // and the IDE back where it was before the settings (or before this
      // route, which has no screen).
      const back =
        returnRouteRef.current ??
        (pathOf(previousRoute) === AI_WORKSPACE_PATH ? null : previousRoute);
      returnRouteRef.current = null;
      setView('chat');
      if (back && back !== route) {
        ownRouteRef.current = back;
        navigate(back, { replace: true });
      }
      return;
    }
    if (!isAiWorkspaceRef.current) return;
    if (isSettingsPath(location.pathname)) {
      if (viewRef.current !== 'settings') {
        returnRouteRef.current = previousRoute;
        setView('settings');
      }
      return;
    }
    returnRouteRef.current = null;
    setIsAiWorkspace?.(false);
  }, [route, location.pathname, setIsAiWorkspace, setView, navigate]);

  // Opened on the workspace's own route (a reload keeps it): the workspace
  // shows, as that route has no screen.
  React.useEffect(() => {
    if (pathOf(shownRouteRef.current) !== AI_WORKSPACE_PATH) return;
    if (!isAiWorkspaceRef.current) setIsAiWorkspace?.(true);
    // Once, when the window opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Leaving the workspace, however that was asked for: the IDE is where it
  // was before the workspace opened the settings, and the workspace starts
  // on the conversation next time.
  const wasAiWorkspaceRef = React.useRef(isAiWorkspace);
  React.useEffect(() => {
    if (wasAiWorkspaceRef.current === isAiWorkspace) return;
    wasAiWorkspaceRef.current = isAiWorkspace;
    if (isAiWorkspace) return;
    const back = returnRouteRef.current;
    returnRouteRef.current = null;
    const wasOnSettings = viewRef.current === 'settings';
    setView('chat');
    const here = shownRouteRef.current;
    // Left by going to a screen: that screen is shown.
    if (here !== workspaceRouteRef.current) return;
    let target = wasOnSettings ? back : null;
    // The workspace's own route has no screen: the one before it is shown.
    if (pathOf(target ?? here) === AI_WORKSPACE_PATH) {
      target = routeBeforeWorkspaceRef.current ?? '/app';
    }
    if (target && target !== here) {
      ownRouteRef.current = target;
      navigate(target);
    }
  }, [isAiWorkspace, navigate, setView]);

  const openSettings = () => {
    returnRouteRef.current = route;
    setView('settings');
    if (location.pathname !== AI_SETTINGS_ROUTE) navigate(AI_SETTINGS_ROUTE);
  };

  const closeSettings = () => {
    const back = returnRouteRef.current;
    returnRouteRef.current = null;
    setView('chat');
    if (back && back !== route) {
      ownRouteRef.current = back;
      navigate(back);
    }
  };

  // The sidebar item of the workspace: opens it over the screen that is
  // shown, or goes back to its conversation from its settings or plugins.
  const openAiWorkspace = () => {
    if (!isAiWorkspace) {
      setIsAiWorkspace?.(true);
      return;
    }
    if (viewRef.current === 'settings') closeSettings();
    else setView('chat');
  };
  openAiWorkspaceRef.current = openAiWorkspace;

  const isSettingsShown = isAiWorkspace && view === 'settings';
  useReportOpenTool(
    isAiWorkspace && !isSettingsShown ? AI_WORKSPACE_ITEM_ID : null,
  );
  // In the AI workspace the screens stay mounted and are only hidden: what
  // is open in them (unsaved editors, results) is still there on the way
  // back, and the assistant's tools keep reaching the open documents.
  const screensDisplay = isAiWorkspace && !isSettingsShown ? 'none' : undefined;

  let title = workspace.selectedSession?.title;
  if (view === 'plugins') title = 'Plugins';
  else if (view === 'settings') title = 'Settings';

  // The side panel belongs to the conversation, not to the other pages.
  const isSidePanelShown = isSidePanelOpen && view === 'chat';
  // In one place at a time: above the side panel, or in the top bar.
  // Where the open conversation was started: in a section, or with its
  // project. Its start screen says so, and can undo it.
  const openSession = workspace.selectedSession;
  const openSessionSection = workspace.folders.find(
    (folder) => folder.id === openSession?.folderId,
  );
  const openSessionProject =
    openSession && !openSession.inRecents
      ? workspace.projects.find(
          (project) => project.id === openSession.projectId,
        )
      : undefined;
  let newChatPlace: { name: string; kind: 'section' | 'project' } | undefined;
  if (openSessionSection) {
    newChatPlace = { name: openSessionSection.name, kind: 'section' };
  } else if (openSessionProject) {
    newChatPlace = { name: openSessionProject.name, kind: 'project' };
  }

  const workspaceControls = (
    <WorkspaceControls
      onHeaderSlot={setHeaderSlot}
      isChatShown={view === 'chat'}
      isMaximized={isWorkspaceMaximized}
      onToggleMaximized={toggleWorkspaceMaximized}
    />
  );

  return (
    <AppLayoutContext.Provider value={ctxValue}>
      <Root>
        <CssBaseline />
        <Box sx={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
          {/* Also next to the AI workspace, so the screens are a click away.
              Only hidden while that is maximized: its news dots are kept. */}
          <Box
            sx={{
              display:
                isAiWorkspace && isWorkspaceMaximized ? 'none' : 'contents',
            }}
          >
            <Sidebar
              content={slots.sidebarContent}
              isPanelHidden={isAiWorkspace}
              onOpenAiWorkspace={openAiWorkspace}
              panelHeaderLeft={slots.panelHeaderLeft}
              panelTitle={slots.panelTitle}
            />
          </Box>
          {isAiWorkspace && isWorkspaceSidebarOpen && (
            <ResizablePane
              storageKey="aiWorkspace:sidebarWidth"
              edge="right"
              defaultWidth={268}
              // Narrower, the name and its button do not fit.
              minWidth={240}
              maxWidth="420px"
            >
              {/* As tall as the bar of the main area next to it. */}
              <StyledToolbar variant="dense" sx={{ gap: 1 }}>
                <WorkspaceBrand
                  isSidebarOpen
                  onToggleSidebar={toggleWorkspaceSidebar}
                />
              </StyledToolbar>
              <WorkspaceSidebar
                workspace={workspace}
                view={view}
                onShowChat={() => {
                  if (viewRef.current === 'settings') closeSettings();
                  else setView('chat');
                }}
                onOpenPlugins={() => setView('plugins')}
                onOpenSettings={isWorkspaceMaximized ? openSettings : undefined}
                onCloseSettings={closeSettings}
                settingsContent={slots.sidebarContent}
              />
            </ResizablePane>
          )}
          <ContentColumn
            // The main area of the AI workspace lies behind its sides, so it
            // is darker than they are. What is in it has no colour of its own.
            sx={isAiWorkspace ? { bgcolor: workspaceMainColor } : undefined}
          >
            {isAiWorkspace && (
              <WorkspaceTopBar
                isSidebarOpen={isWorkspaceSidebarOpen}
                onToggleSidebar={toggleWorkspaceSidebar}
                title={title}
                projectName={
                  view === 'chat' ? workspace.project?.name : undefined
                }
              >
                {!isSidePanelShown && workspaceControls}
              </WorkspaceTopBar>
            )}
            <Box sx={{ display: isAiWorkspace ? 'none' : 'contents' }}>
              <Menu actions={slots.topMenuActions} />
            </Box>
            <Content style={{ display: screensDisplay }}>
              <Main
                sx={isOnHome ? { height: 'calc(100vh - 27px)' } : undefined}
              >
                <Outlet />
              </Main>
            </Content>
            {isAiWorkspace && (
              // Stays mounted under the settings and the plugins: what is
              // typed in the input is still there afterwards.
              <Box
                component="main"
                aria-label="AI workbench"
                sx={{
                  flex: 1,
                  minHeight: 0,
                  display: view === 'chat' ? 'block' : 'none',
                }}
              >
                <ChatWindow
                  scope={STUDIO_CHAT_SCOPE}
                  projectId={workspace.project?.id ?? null}
                  projectPath={workspace.project?.path ?? null}
                  sessionId={workspace.selectedSession?.id}
                  headerPortal={headerSlot}
                  sidePanelPortal={sidePanelSlot}
                  onSidePanelOpenChange={setIsSidePanelOpen}
                  newChatPlace={newChatPlace}
                  onLeaveNewChatPlace={() => {
                    if (openSession) workspace.makePlainSession(openSession.id);
                  }}
                  isHidden={view !== 'chat'}
                  variant="workspace"
                />
              </Box>
            )}
            {isAiWorkspace && view === 'plugins' && (
              <Box
                component="section"
                aria-label="Plugins"
                sx={{ flex: 1, minHeight: 0, overflowY: 'auto' }}
              >
                <PluginsPage />
              </Box>
            )}
          </ContentColumn>
          {isAiWorkspace && isSidePanelOpen && (
            // Stays mounted under the settings and the plugins, as the chat.
            <Box sx={{ display: isSidePanelShown ? 'contents' : 'none' }}>
              <ResizablePane
                storageKey="aiWorkspace:sidePanelWidth"
                edge="left"
                defaultWidth={window.innerWidth >= 1200 ? 420 : 320}
                minWidth={280}
                // Half of the window, so the conversation always has room.
                maxWidth="50vw"
              >
                <StyledToolbar variant="dense">
                  {isSidePanelShown && workspaceControls}
                </StyledToolbar>
                <Box
                  ref={setSidePanelSlot}
                  sx={{
                    flex: 1,
                    minHeight: 0,
                    display: 'flex',
                    flexDirection: 'column',
                  }}
                />
              </ResizablePane>
            </Box>
          )}
        </Box>
        <StatusBar />
      </Root>
    </AppLayoutContext.Provider>
  );
};
