import React, { useContext, useEffect, useMemo, useState } from 'react';
import SplitPane, { Pane } from 'split-pane-react';
import 'split-pane-react/esm/themes/default.css';
import {
  Box,
  Dialog,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import { useNavigate } from 'react-router-dom';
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
import { AnalyticsEditor } from './AnalyticsEditor';
import { AnalyticsPagesGallery } from './bi/gallery/AnalyticsPagesGallery';
import { onOpenAnalyticsPageRequest } from './bi/examples';

/** The connection picked last on this screen, kept across restarts. */
const CONNECTION_STORAGE_KEY = 'dbt-studio:analytics-connection';
const CHAT_WIDTH_KEY = 'analytics-chat-width';
const CHAT_MIN_WIDTH = 280;
const CHAT_DEFAULT_WIDTH = 360;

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

  // A page belongs to one connection: switching connections closes it.
  useEffect(() => {
    setActivePageId(null);
  }, [connectionId]);

  // Opens the copy after "Duplicate to my pages". Subscribed here, not in the
  // side panel, so it works whichever side-panel tab is showing.
  useEffect(() => onOpenAnalyticsPageRequest(setActivePageId), []);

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
      <SplitPane
        split="vertical"
        sizes={isChatOpen && !isNarrow ? verticalSizes : ['100%', 0]}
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
        <Pane minSize={200}>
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
                connectionName={connection?.name}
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
                screenKey="analytics"
                connectionId={connectionId ?? undefined}
                pageId={activePageId ?? undefined}
                projectId={projectId}
                onClose={() => setIsChatOpen?.(false)}
              />
            )}
          </Box>
        </Pane>
      </SplitPane>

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
              screenKey="analytics"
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
