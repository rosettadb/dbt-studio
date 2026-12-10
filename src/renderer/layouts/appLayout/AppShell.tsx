import React from 'react';
import { Box, Button, CssBaseline, Typography } from '@mui/material';
import { Outlet, useLocation } from 'react-router-dom';
import { Sidebar, StatusBar, Menu } from '../../components';
import { ChatWindow } from '../../components/chat/ChatWindow';
import { StyledToolbar } from '../../components/menu/styles';
import { useAppContext } from '../../hooks';
import { STUDIO_CHAT_SCOPE } from '../../../types/agentEvents';
import { Content, Main, Root, ContentColumn } from './styles';
import { AppLayoutContext, AppLayoutSlots } from './context';

export const AppShell: React.FC = () => {
  const [slots, setSlots] = React.useState<AppLayoutSlots>({});
  const { isAiWorkspace = false, setIsAiWorkspace } = useAppContext();

  const ctxValue = React.useMemo(() => ({ setSlots }), []);
  const location = useLocation();
  // Home has no top bar, so its page area also gets the top bar's 37px
  // (36px bar + 1px border) that Main's height normally leaves out.
  const isOnHome = location.pathname === '/app';

  // Going to a screen (a link in the chat, a command, a widget that opens
  // something) leaves the AI workspace: the screen is what was asked for.
  const route = `${location.pathname}${location.search}`;
  const shownRouteRef = React.useRef(route);
  React.useEffect(() => {
    if (shownRouteRef.current === route) return;
    shownRouteRef.current = route;
    setIsAiWorkspace?.(false);
  }, [route, setIsAiWorkspace]);

  // In the AI workspace the screens stay mounted and are only hidden: what
  // is open in them (unsaved editors, results) is still there on the way
  // back, and the assistant's tools keep reaching the open documents.
  const screensDisplay = isAiWorkspace ? 'none' : undefined;

  return (
    <AppLayoutContext.Provider value={ctxValue}>
      <Root>
        <CssBaseline />
        <Box sx={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
          <Box sx={{ display: isAiWorkspace ? 'none' : 'contents' }}>
            <Sidebar
              content={slots.sidebarContent}
              panelHeaderLeft={slots.panelHeaderLeft}
              panelTitle={slots.panelTitle}
            />
          </Box>
          <ContentColumn>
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
              <>
                <StyledToolbar variant="dense">
                  <Typography variant="body2" fontWeight={600}>
                    AI workspace
                  </Typography>
                  <Button
                    size="small"
                    variant="outlined"
                    onClick={() => setIsAiWorkspace?.(false)}
                    sx={{
                      height: 24,
                      fontSize: '0.7rem',
                      textTransform: 'none',
                      padding: '2px 8px',
                    }}
                  >
                    Back to screens
                  </Button>
                </StyledToolbar>
                <Box
                  component="main"
                  aria-label="AI workspace"
                  sx={{ flex: 1, minHeight: 0 }}
                >
                  <ChatWindow
                    scope={STUDIO_CHAT_SCOPE}
                    projectId={null}
                    variant="workspace"
                  />
                </Box>
              </>
            )}
          </ContentColumn>
        </Box>
        <StatusBar />
      </Root>
    </AppLayoutContext.Provider>
  );
};
