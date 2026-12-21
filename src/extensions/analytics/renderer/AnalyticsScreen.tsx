import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import SplitPane, { Pane } from 'split-pane-react';
import 'split-pane-react/esm/themes/default.css';
import {
  Box,
  Dialog,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import { useLocation, useNavigate } from 'react-router-dom';
import { AppLayout } from '../../../extensionApi/studio/layout';
import {
  buildConnectionDropdownItems,
  PanelHeaderDropdown,
} from '../../../extensionApi/studio/components';
import { ChatWindow } from '../../../extensionApi/studio/chat';
import { AppContext } from '../../../extensionApi/studio/context';
import { useLocalStorage } from '../../../extensionApi/studio/hooks';
import {
  useDuckLakeInstances,
  useGetConnections,
} from '../../../extensionApi/studio/controllers';
import type { SupportedConnectionTypes } from '../../../extensionApi/studio/types';
import { AnalyticsSidebar } from './AnalyticsSidebar';
import type { AnalyticsOpenRequest } from './analyticsChatWidget';
import {
  forgetAnalyticsAgentWork,
  openRequestFromSearch,
  useAnalyticsAgentWork,
} from './agentAnalyticsWork';
import { AnalyticsEditor } from './AnalyticsEditor';
import { AnalyticsPagesGallery } from './bi/gallery/AnalyticsPagesGallery';

/** The connection picked last on this screen, kept across restarts. */
const CONNECTION_STORAGE_KEY = 'dbt-studio:analytics-connection';
const CHAT_WIDTH_KEY = 'analytics-chat-width';
const CHAT_MIN_WIDTH = 280;
const CHAT_DEFAULT_WIDTH = 360;
/** The page or gallery beside the assistant never gets narrower than this. */
const MAIN_MIN_WIDTH = 200;

const VerticalSash = (_: number, active: boolean) => (
  <div
    style={{
      width: '4px',
      height: '100%',
      cursor: 'col-resize',
      position: 'relative',
      backgroundColor: active ? 'rgba(144,202,249,0.4)' : 'transparent',
      transition: 'background-color 0.15s ease',
    }}
  >
    <div
      style={{
        position: 'absolute',
        left: '50%',
        top: 0,
        bottom: 0,
        width: '2px',
        transform: 'translateX(-50%)',
        backgroundColor: active
          ? 'rgba(144,202,249,0.8)'
          : 'rgba(255,255,255,0.08)',
        transition: 'background-color 0.15s ease',
      }}
    />
  </div>
);

/**
 * The Analytics screen: the Analytics pages of one connection in the side
 * panel, the open page (or the gallery of pages and examples) in the main
 * area, and the Analytics assistant beside it.
 */
const AnalyticsScreen: React.FC = () => {
  const theme = useTheme();
  const navigate = useNavigate();
  const { selectedProject, projects, isChatOpen, setIsChatOpen } =
    useContext(AppContext);
  const { data: connections = [], isSuccess: connectionsLoaded } =
    useGetConnections();
  const { data: duckLakeInstances = [], isSuccess: duckLakeLoaded } =
    useDuckLakeInstances();

  const [storedConnectionId, setConnectionId] = useLocalStorage<string | null>(
    CONNECTION_STORAGE_KEY,
    'null',
  );
  const connectionId = storedConnectionId || null;
  // The Analytics page that is open; null shows the gallery.
  const [activePageId, setActivePageId] = useState<string | null>(null);

  // The picked connection: a database connection or a DuckLake instance
  // (`ducklake-<id>`).
  const connection = useMemo(():
    | { name: string; type: SupportedConnectionTypes }
    | undefined => {
    if (!connectionId) return undefined;
    if (connectionId.startsWith('ducklake-')) {
      const instance = duckLakeInstances.find(
        (item) => `ducklake-${item.id}` === connectionId,
      );
      return instance && { name: instance.name, type: 'ducklake' };
    }
    const conn = connections.find((item) => item.id === connectionId);
    return conn && { name: conn.connection.name, type: conn.connection.type };
  }, [connectionId, connections, duckLakeInstances]);

  // A remembered connection that was deleted since is forgotten, once both
  // lists have loaded.
  useEffect(() => {
    if (!connectionId || !connectionsLoaded || !duckLakeLoaded) return;
    if (!connection) setConnectionId(null);
  }, [
    connectionId,
    connection,
    connectionsLoaded,
    duckLakeLoaded,
    setConnectionId,
  ]);

  // A page belongs to one connection: switching connections closes it,
  // or opens the page the switch was made for (see the open request).
  const pageToOpen = useRef<string | null>(null);
  useEffect(() => {
    setActivePageId(pageToOpen.current);
    pageToOpen.current = null;
  }, [connectionId]);

  // Opened from a chat ("Open in Analytics") with `state.open`: the page on
  // its connection. The connection is switched to first, as picking it
  // does; the page opens once it is the connection of the screen.
  // The sidebar entry asks the same with `?connection=…&page=…` when the
  // assistant worked on a page the user has not opened yet.
  const location = useLocation();
  const openFromAddress = useMemo(
    () => openRequestFromSearch(location.search),
    [location.search],
  );
  const openRequest =
    (location.state as { open?: AnalyticsOpenRequest } | null)?.open ??
    openFromAddress;
  useEffect(() => {
    if (!openRequest?.connectionId || !openRequest.pageId) return;
    if (openRequest.connectionId === connectionId) {
      setActivePageId(openRequest.pageId);
    } else {
      pageToOpen.current = openRequest.pageId;
      setConnectionId(openRequest.connectionId);
    }
    // Handled once: coming back to the screen does not open it again.
    navigate(location.pathname, { replace: true, state: {} });
    // The request is what asks; the connection changing is its outcome.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openRequest]);

  // The page the assistant worked on is open now, however it was opened:
  // the sidebar entry opens this screen as usual again.
  const agentWork = useAnalyticsAgentWork();
  useEffect(() => {
    if (
      agentWork &&
      agentWork.pageId === activePageId &&
      agentWork.connectionId === connectionId
    ) {
      forgetAnalyticsAgentWork(agentWork);
    }
  }, [agentWork, activePageId, connectionId]);

  const [verticalSizes, setVerticalSizes] = useState<(number | string)[]>(
    () => {
      const saved = parseInt(localStorage.getItem(CHAT_WIDTH_KEY) ?? '', 10);
      const initialWidth = Number.isNaN(saved)
        ? CHAT_DEFAULT_WIDTH
        : Math.max(saved, CHAT_MIN_WIDTH);
      return ['auto', initialWidth];
    },
  );

  useEffect(() => {
    const chatWidth = verticalSizes[1];
    if (typeof chatWidth === 'number') {
      localStorage.setItem(CHAT_WIDTH_KEY, String(chatWidth));
    }
  }, [verticalSizes]);

  // The width the page and the assistant share. A saved assistant width wider
  // than that would leave the page no room at all: split-pane-react gives the
  // page 0px rather than honour its minSize.
  const splitBoxRef = useRef<HTMLDivElement>(null);
  const [splitWidth, setSplitWidth] = useState(0);
  useEffect(() => {
    const element = splitBoxRef.current;
    if (!element) return undefined;
    const update = () => setSplitWidth(element.clientWidth);
    update();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const chatSizes = useMemo(() => {
    const chatWidth = verticalSizes[1];
    // 0 until measured
    if (!splitWidth || typeof chatWidth !== 'number') return verticalSizes;
    const available = Math.max(0, splitWidth - MAIN_MIN_WIDTH);
    return ['auto', Math.min(chatWidth, available)];
  }, [verticalSizes, splitWidth]);

  const isNarrow = useMediaQuery('(max-width: 900px)');

  const projectId = selectedProject?.id ? Number(selectedProject.id) : null;
  const chatKey = `${connectionId ?? 'none'}-${activePageId ?? 'none'}`;

  return (
    <AppLayout
      data-testid="analytics-screen"
      panelHeaderLeft={
        <PanelHeaderDropdown
          data-testid="analytics-connection-select"
          items={buildConnectionDropdownItems(
            connections,
            duckLakeInstances,
            projects,
            selectedProject?.id,
          )}
          value={connectionId ?? undefined}
          onSelect={setConnectionId}
          placeholder="Select Connection"
          allLabel="All Connections"
          onAll={() => navigate('/app/connections')}
          addLabel="Add connection"
          onAdd={() => navigate('/app/add-connection')}
        />
      }
      sidebarContent={
        <Box
          sx={{
            display: 'flex',
            flexDirection: 'column',
            height: '100%',
            bgcolor: theme.palette.mode === 'dark' ? '#1e1e1e' : '#f5f5f5',
          }}
        >
          {connectionId ? (
            <Box sx={{ flex: 1, overflow: 'hidden' }}>
              <AnalyticsSidebar
                connectionId={connectionId}
                connectionName={connection?.name}
                connectionType={connection?.type}
                activePageId={activePageId}
                onOpenPage={setActivePageId}
                onDeletePage={(id) => {
                  if (id === activePageId) setActivePageId(null);
                }}
              />
            </Box>
          ) : (
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                p: 2,
                height: '100%',
              }}
            >
              <Typography
                variant="body2"
                color="text.secondary"
                sx={{ textAlign: 'center', whiteSpace: 'normal' }}
              >
                Select a connection to view its Analytics pages
              </Typography>
            </Box>
          )}
        </Box>
      }
    >
      <Box
        ref={splitBoxRef}
        sx={{ height: '100%', width: '100%', minWidth: 0 }}
      >
        <SplitPane
          split="vertical"
          sizes={isChatOpen && !isNarrow ? chatSizes : ['100%', 0]}
          onChange={(newSizes) => {
            if (isChatOpen && !isNarrow) {
              const chatWidth = newSizes[1] as number;
              if (chatWidth < CHAT_MIN_WIDTH) {
                setVerticalSizes(['auto', CHAT_MIN_WIDTH]);
              } else {
                setVerticalSizes(newSizes);
              }
            }
          }}
          sashRender={VerticalSash}
        >
          <Pane minSize={MAIN_MIN_WIDTH}>
            <Box
              sx={{
                height: '100%',
                width: '100%',
                minWidth: 0,
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
              }}
            >
              {activePageId ? (
                <AnalyticsEditor
                  connectionId={connectionId ?? ''}
                  pageId={activePageId}
                />
              ) : (
                <AnalyticsPagesGallery
                  connectionId={connectionId ?? ''}
                  onOpenPage={setActivePageId}
                />
              )}
            </Box>
          </Pane>
          <Pane minSize={CHAT_MIN_WIDTH}>
            <Box
              id="analytics-ai-chat-panel"
              sx={{
                height: '100%',
                borderLeft: '1px solid',
                borderColor: 'divider',
                overflow: 'hidden',
                display: 'flex',
                flexDirection: 'column',
              }}
            >
              {isChatOpen && !isNarrow && (
                <ChatWindow
                  key={`analytics-${chatKey}`}
                  scope="analytics"
                  connectionId={connectionId ?? undefined}
                  pageId={activePageId ?? undefined}
                  projectId={projectId}
                  onClose={() => setIsChatOpen?.(false)}
                />
              )}
            </Box>
          </Pane>
        </SplitPane>
      </Box>

      {/* On narrow windows the assistant opens full screen */}
      {isNarrow && (
        <Dialog
          fullScreen
          open={!!isChatOpen}
          onClose={() => setIsChatOpen?.(false)}
        >
          <Box
            sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}
          >
            <ChatWindow
              key={`analytics-mobile-${chatKey}`}
              scope="analytics"
              connectionId={connectionId ?? undefined}
              pageId={activePageId ?? undefined}
              projectId={projectId}
              onClose={() => setIsChatOpen?.(false)}
            />
          </Box>
        </Dialog>
      )}
    </AppLayout>
  );
};

export default AnalyticsScreen;
