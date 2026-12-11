import React from 'react';
import { Box, CssBaseline } from '@mui/material';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Sidebar, StatusBar, Menu } from '../../components';
import { ChatWindow } from '../../components/chat/ChatWindow';
import { PluginsPage } from '../../components/aiWorkspace/PluginsPage';
import {
  WorkspaceSidebar,
  type WorkspaceView,
} from '../../components/aiWorkspace/WorkspaceSidebar';
import { WorkspaceTopBar } from '../../components/aiWorkspace/WorkspaceTopBar';
import { useAiWorkspace } from '../../components/aiWorkspace/useAiWorkspace';
import { useAppContext } from '../../hooks';
import { STUDIO_CHAT_SCOPE } from '../../../types/agentEvents';
import { Content, Main, Root, ContentColumn } from './styles';
import { AppLayoutContext, AppLayoutSlots } from './context';

const SETTINGS_PATH = '/app/settings';
/** The settings page the workspace opens when the IDE is not on one. */
const FIRST_SETTINGS_ROUTE = `${SETTINGS_PATH}/general`;
const SIDEBAR_OPEN_KEY = 'aiWorkspace:sidebarOpen';

const isSettingsPath = (pathname: string) =>
  pathname === SETTINGS_PATH || pathname.startsWith(`${SETTINGS_PATH}/`);

const readSidebarOpen = (): boolean => {
  try {
    return localStorage.getItem(SIDEBAR_OPEN_KEY) !== 'false';
  } catch {
    return true;
  }
};

export const AppShell: React.FC = () => {
  const [slots, setSlots] = React.useState<AppLayoutSlots>({});
  const { isAiWorkspace = false, setIsAiWorkspace } = useAppContext();

  const ctxValue = React.useMemo(() => ({ setSlots }), []);
  const location = useLocation();
  const navigate = useNavigate();
  // Home has no top bar, so its page area also gets the top bar's 37px
  // (36px bar + 1px border) that Main's height normally leaves out.
  const isOnHome = location.pathname === '/app';

  // The conversations of the AI workspace; nothing is loaded while the IDE
  // is shown.
  const workspace = useAiWorkspace(isAiWorkspace);
  // What the main area of the workspace shows.
  const [view, setViewState] = React.useState<WorkspaceView>('chat');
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
  // The list of settings pages and the way back are in the sidebar: the
  // settings bring it back when it was hidden (something in the chat can
  // open them), so that they are never a page without a way around. Hiding
  // it again afterwards works as always; what is remembered is not touched.
  React.useEffect(() => {
    if (view === 'settings') setIsWorkspaceSidebarOpen(true);
  }, [view]);
  // Where the chat puts the controls of its header: in the top bar.
  const [headerSlot, setHeaderSlot] = React.useState<HTMLElement | null>(null);

  const route = `${location.pathname}${location.search}`;
  const shownRouteRef = React.useRef(route);
  // Where the IDE was when the workspace opened the settings: closing them
  // (or going to the IDE from them) puts it back there.
  const returnRouteRef = React.useRef<string | null>(null);
  // A route the workspace went to itself (the way back from the settings).
  const ownRouteRef = React.useRef<string | null>(null);
  const isAiWorkspaceRef = React.useRef(isAiWorkspace);
  isAiWorkspaceRef.current = isAiWorkspace;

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
  }, [route, location.pathname, setIsAiWorkspace, setView]);

  // Leaving the workspace, however that was asked for (its bar, the
  // command palette): the IDE is where it was before the workspace opened
  // the settings, and the workspace starts on the conversation next time.
  const wasAiWorkspaceRef = React.useRef(isAiWorkspace);
  React.useEffect(() => {
    if (wasAiWorkspaceRef.current === isAiWorkspace) return;
    wasAiWorkspaceRef.current = isAiWorkspace;
    if (isAiWorkspace) return;
    const back = returnRouteRef.current;
    returnRouteRef.current = null;
    const wasOnSettings = viewRef.current === 'settings';
    setView('chat');
    if (wasOnSettings && back && back !== shownRouteRef.current) {
      ownRouteRef.current = back;
      navigate(back);
    }
  }, [isAiWorkspace, navigate, setView]);

  const openSettings = () => {
    returnRouteRef.current = route;
    setView('settings');
    // On a settings page already (the IDE was left there): that page.
    if (!isSettingsPath(location.pathname)) navigate(FIRST_SETTINGS_ROUTE);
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

  const isSettingsShown = isAiWorkspace && view === 'settings';
  // In the AI workspace the screens stay mounted and are only hidden: what
  // is open in them (unsaved editors, results) is still there on the way
  // back, and the assistant's tools keep reaching the open documents.
  const screensDisplay = isAiWorkspace && !isSettingsShown ? 'none' : undefined;

  let trail: string[] = [];
  if (view === 'plugins') trail = ['Plugins'];
  else if (view === 'settings') trail = ['Settings'];
  else {
    trail = [workspace.project?.name, workspace.selectedSession?.title].filter(
      (part): part is string => Boolean(part),
    );
  }

  return (
    <AppLayoutContext.Provider value={ctxValue}>
      <Root>
        <CssBaseline />
        {isAiWorkspace && (
          <WorkspaceTopBar
            isSidebarOpen={isWorkspaceSidebarOpen}
            onToggleSidebar={toggleWorkspaceSidebar}
            trail={trail}
            onHeaderSlot={setHeaderSlot}
            isChatShown={view === 'chat'}
            onOpenIde={() => setIsAiWorkspace?.(false)}
          />
        )}
        <Box sx={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
          <Box sx={{ display: isAiWorkspace ? 'none' : 'contents' }}>
            <Sidebar
              content={slots.sidebarContent}
              panelHeaderLeft={slots.panelHeaderLeft}
              panelTitle={slots.panelTitle}
            />
          </Box>
          {isAiWorkspace && isWorkspaceSidebarOpen && (
            <WorkspaceSidebar
              workspace={workspace}
              view={view}
              onShowChat={() => {
                if (viewRef.current === 'settings') closeSettings();
                else setView('chat');
              }}
              onOpenPlugins={() => setView('plugins')}
              onOpenSettings={openSettings}
              onCloseSettings={closeSettings}
              settingsContent={slots.sidebarContent}
            />
          )}
          <ContentColumn
            // The workspace's bar is above this row, not inside the column.
            style={isAiWorkspace ? { height: 'calc(100vh - 61px)' } : undefined}
          >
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
                aria-label="AI workspace"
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
        </Box>
        <StatusBar />
      </Root>
    </AppLayoutContext.Provider>
  );
};
