import React, {
  useState,
  useCallback,
  useMemo,
  useEffect,
  useContext,
  useRef,
} from 'react';
import SplitPane, { Pane } from 'split-pane-react';
import 'split-pane-react/esm/themes/default.css';
import {
  Box,
  Button,
  CircularProgress,
  useTheme,
  Typography,
  TextField,
  InputAdornment,
  IconButton,
  Tooltip,
  useMediaQuery,
  Dialog,
  Tabs,
  Tab,
} from '@mui/material';
import {
  TableChart,
  Refresh,
  FilterList,
  Code as CodeTabIcon,
} from '@mui/icons-material';
import { toast } from 'react-toastify';
import { useNavigate, useLocation } from 'react-router-dom';
import { isDuckLakeType } from '../../../extensionApi/studio/ducklakeShared';
import {
  connectorsServices,
  DuckLakeService,
} from '../../../extensionApi/studio/services';
import { QueryResultStore } from './queryResultStore';
import {
  answerSqlEditorRequest,
  registerQueryResultBridge,
} from './editorBridge.service';
import {
  appendStatement,
  SQL_RUN_RESULT_CHANNEL,
} from '../shared/editorBridge';
import type { SqlEditorOpenRequest } from './sqlChatWidgets';
import type { QueryResultSnapshot } from '../../../extensionApi/studio/types';
import { useLocalStorage } from '../../../extensionApi/studio/hooks';
import { ConnectionInput, Table } from '../../../extensionApi/studio/types';
import { QueryHistoryType } from './types';
import { AppLayout } from '../../../extensionApi/studio/layout';
import { useRunAction } from '../../../extensionApi/studio/runActions';
import { utils } from '../../../extensionApi/studio/helpers';
import { SchemaViewContainer, SchemaViewGrid } from './screenStyles';
import {
  buildConnectionDropdownItems,
  ErrorMessage,
  PanelHeaderDropdown,
} from '../../../extensionApi/studio/components';
import { SqlEditor } from './sqlEditor';
import type { SqlEditorHandle } from './sqlEditor';
import { useSchemaTreeContextMenu } from '../../../extensionApi/studio/schemaTreeContextMenu';
import type { SchemaTreeNodeRef } from '../../../extensionApi/studio/schemaTreeContextMenu';
import {
  buildRenameColumnStatement,
  buildRenameTableStatement,
  isViewType,
} from '../../../extensionApi/studio/schemaObjectSql';
import { ChatWindow } from '../../../extensionApi/studio/chat';
import type { ChatWindowProps } from '../../../extensionApi/studio/chat';
import { QueryResult } from './queryResult';
import { getConnectionInput } from '../../../extensionApi/studio/helpersUtils';
import { SqlTabManager } from './sqlTabs';
import {
  STUDIO_WORKSPACES,
  useSchemaViews,
  useWorkspaceTabs,
  type WorkspaceTabProps,
} from '../../../extensionApi/renderer';
import useSqlTabManager, {
  findSchemaViewTabsToClose,
} from './useSqlTabManager';
import {
  useGetConnectionById,
  useGetConnections,
  useDuckLakeInstances,
  useRenameDuckLakeTable,
  useRenameDuckLakeColumn,
} from '../../../extensionApi/studio/controllers';
import { SchemaTreeViewerWithSchema } from '../../../extensionApi/studio/schemaTreeViewer';
import { SavedQueriesList } from './sqlEditor/SavedQueriesList';
import { SqlEditorActions } from './sqlEditor/SqlEditorActions';
import { AppContext } from '../../../extensionApi/studio/context';
import {
  generateDuckLakeCompletions,
  mergeCompletions,
} from '../../../extensionApi/studio/duckLakeCompletions';
import { ipc } from './ipc';

const QUERY_HISTORY_KEY = 'query_history_key';
const EMPTY_ARRAY: Table[] = [];
const CHAT_MIN_WIDTH = 280;
// The side panel's own tabs: Data and Queries. Contributed tabs come after.
const OWN_SIDEBAR_TABS = 2;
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

const Sql = () => {
  const theme = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const { selectedProject, projects, isChatOpen, setIsChatOpen } =
    useContext(AppContext);
  const tabManager = useSqlTabManager();
  const { data: connections = [], isLoading: isLoadingConnections } =
    useGetConnections();
  const {
    data: duckLakeInstances = [],
    isLoading: isLoadingDuckLakeInstances,
    refetch: refetchDuckLakeInstances,
  } = useDuckLakeInstances();
  // The side panel has two tabs of its own (0: Data, 1: Queries); the tabs
  // other extensions contributed follow them.
  const [sidebarTab, setSidebarTab] = useState(0);
  const contributedTabs = useWorkspaceTabs(STUDIO_WORKSPACES.sql);
  const activeContributedTab =
    sidebarTab >= OWN_SIDEBAR_TABS
      ? contributedTabs[sidebarTab - OWN_SIDEBAR_TABS]
      : undefined;

  // Open a contributed tab when navigated here with state { tab: '<id>' }
  useEffect(() => {
    const state = location.state as { tab?: unknown } | null;
    const index = contributedTabs.findIndex((tab) => tab.id === state?.tab);
    if (index >= 0) {
      setSidebarTab(OWN_SIDEBAR_TABS + index);
      // Clear the state so a back-navigation doesn't re-trigger
      navigate(location.pathname, { replace: true, state: {} });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A contributed tab that went away (its extension was switched off) falls
  // back to the Data tab.
  useEffect(() => {
    if (sidebarTab >= OWN_SIDEBAR_TABS + contributedTabs.length) {
      setSidebarTab(0);
    }
  }, [sidebarTab, contributedTabs.length]);

  // What each contributed tab keeps while the screen is open, by tab id.
  const [contributedTabState, setContributedTabState] = useState<
    Record<string, unknown>
  >({});
  const [filter, setFilter] = useState('');
  const {
    tabs,
    activeTabId,
    activeTab,
    openConnectionTab,
    switchTab,
    closeTab,
    closeTabs,
    closeTabsToLeft,
    closeTabsToRight,
    closeOtherTabs,
    closeAllTabs,
    updateTabQuery,
    updateTabResults,
    setTabLoading,
    setTabError,
    markTabSaved,
    reorderTabs,
    openSchemaViewTab,
    setSchemaViewTabSchema,
  } = tabManager;
  // The editor tab of the open connection: the open tab itself, or, while a
  // schema view tab (the ER diagram is one) is in front, the connection's
  // SQL tab. Its editor stays mounted behind the view, so queries, results
  // and the Data tree's actions keep going to it.
  const editorTab = activeTab?.schemaView
    ? tabs.find(
        (tab) => !tab.schemaView && tab.connectionId === activeTab.connectionId,
      )
    : activeTab;
  const editorTabId = editorTab?.id ?? null;

  // Extract only stable connection-identity fields from the active tab.
  // Using the whole `activeTab` object as a dependency would cause connectionInput
  // to be recalculated on every keystroke (query text) and every query run
  // (isLoading / results), which cascades into schema re-loading and sidebar spinner flashes.
  const activeConnectionId = activeTab?.connectionId;
  const activeConnectionName = activeTab?.connectionName;
  const activeConnectionDisplayName = useMemo(() => {
    if (!activeConnectionId) return undefined;

    if (activeConnectionId.startsWith('ducklake-')) {
      const instanceId = activeConnectionId.replace('ducklake-', '');
      const instance = duckLakeInstances.find((inst) => inst.id === instanceId);
      return instance?.name ?? activeConnectionName;
    }

    const connection = connections.find(
      (conn) => conn.id === activeConnectionId,
    );
    return connection?.connection.name ?? activeConnectionName;
  }, [
    activeConnectionId,
    activeConnectionName,
    connections,
    duckLakeInstances,
  ]);

  // Reset the contributed tabs when switching connections to prevent
  // showing something from the previous connection
  useEffect(() => {
    setContributedTabState({});
  }, [activeConnectionId]);

  const activeContributedState = activeContributedTab
    ? (contributedTabState[activeContributedTab.id] ?? null)
    : null;
  const contributedTabProps: WorkspaceTabProps | undefined =
    activeContributedTab && {
      connectionId: activeConnectionId ?? null,
      connectionName: activeConnectionDisplayName,
      state: activeContributedState,
      setState: (next) =>
        setContributedTabState((previous) => ({
          ...previous,
          [activeContributedTab.id]: next,
        })),
    };
  // The assistant follows the selected tab: the SQL one, or the one a
  // contributed tab asks for.
  const assistant: { scope: string; pageId?: string } =
    activeContributedTab?.assistant?.(activeContributedState) ?? {
      scope: 'sql',
    };

  // Check if active connection is DuckLake
  const isDuckLakeConnection =
    activeConnectionId?.startsWith('ducklake-') || false;

  // Get active connection
  const { data: activeConnection, isLoading: isLoadingConnection } =
    useGetConnectionById(activeConnectionId);

  // Schema state for active tab
  const [tabSchemas, setTabSchemas] = useState<Record<string, Table[]>>({});
  // Every schema of a connection, also empty ones (sent only by DuckDB)
  const [tabSchemaNames, setTabSchemaNames] = useState<
    Record<string, string[] | undefined>
  >({});
  const [loadingSchemas, setLoadingSchemas] = useState<Record<string, boolean>>(
    {},
  );

  const [queryHistory, setQueryHistory] = useLocalStorage<QueryHistoryType[]>(
    QUERY_HISTORY_KEY,
    JSON.stringify([]),
  );
  const [sizes, setSizes] = useState<[number, number]>([
    window.innerHeight - 440,
    440,
  ]);
  const [tabExecutions, setTabExecutions] = useState<
    Record<string, { id: string; sql: string }>
  >({});

  const CHAT_WIDTH_KEY = 'sql-chat-width';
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

  // Get connection input for active tab.
  // Depends only on stable connection-identity primitives, NOT the whole activeTab object,
  // to avoid re-running every time the query text or loading/result state changes.
  const connectionInput = useMemo(() => {
    // Handle DuckLake instances
    if (activeConnectionId?.startsWith('ducklake-')) {
      const instanceId = activeConnectionId.replace('ducklake-', '');
      const instance = duckLakeInstances.find((inst) => inst.id === instanceId);
      if (instance) {
        return {
          type: 'ducklake',
          name: instance.name,
          instanceId: instance.id,
          catalogType: instance.catalog.type,
          dataPath: instance.dataPath,
          status: instance.status,
        } as any;
      }
      // Even if instance is not found yet (still loading), return a minimal connection object
      // with the instanceId from the tab to prevent "Connection is still loading" errors
      // when navigating back to SQL screen
      return {
        type: 'ducklake',
        name: activeConnectionName || 'DuckLake Instance',
        instanceId,
        status: 'loading',
      } as any;
    }

    // Handle regular database connections
    if (!activeConnection || activeConnection.id !== activeConnectionId) {
      return undefined;
    }
    return getConnectionInput(activeConnection);
  }, [
    activeConnection,
    activeConnectionId,
    activeConnectionName,
    duckLakeInstances,
    isLoadingDuckLakeInstances,
  ]);

  // Get schema for active tab — use stable id primitive, not whole tab object
  const activeSchema =
    (activeConnectionId ? tabSchemas[activeConnectionId] : undefined) ||
    EMPTY_ARRAY;
  // The tree shows these schemas even without tables. While filtering, only
  // names that match stay, the same as tables.
  const activeSchemaNames = useMemo(() => {
    const names = activeConnectionId
      ? tabSchemaNames[activeConnectionId]
      : undefined;
    if (!names || !filter) return names;
    const lowerFilter = filter.toLowerCase();
    return names.filter((name) => name.toLowerCase().includes(lowerFilter));
  }, [activeConnectionId, tabSchemaNames, filter]);
  const isLoadingSchema = activeConnectionId
    ? (loadingSchemas[activeConnectionId] ?? false)
    : false;
  const sqlAgentConnectionId = useMemo<string | undefined>(() => {
    // Return the raw string connection ID — agent tools handle both regular and
    // DuckLake ("ducklake-{instanceId}") formats. Previously this coerced to a
    // number which always returned undefined for string UUID IDs.
    return activeConnectionId ?? undefined;
  }, [activeConnectionId]);

  // Store DuckLake completions and schema
  const [duckLakeCompletions, setDuckLakeCompletions] = useState<any[]>([]);
  const [duckLakeSchema, setDuckLakeSchema] = useState<any>(null);
  const [duckLakeSchemaLoading, setDuckLakeSchemaLoading] =
    useState<boolean>(false);
  const [duckLakeSchemaError, setDuckLakeSchemaError] = useState<string | null>(
    null,
  );

  const duckLakeCompletionsRequestSeq = useRef(0);
  const activeDuckLakeInstanceIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (activeConnectionId?.startsWith('ducklake-')) {
      activeDuckLakeInstanceIdRef.current = activeConnectionId.replace(
        'ducklake-',
        '',
      );
    } else {
      activeDuckLakeInstanceIdRef.current = null;
    }
  }, [activeConnectionId]);

  // DuckLake connection lifecycle management
  // Acquire connection when DuckLake connection becomes active, release on unmount or connection change
  useEffect(() => {
    if (!isDuckLakeConnection || !activeConnectionId) {
      return () => {
        /* empty */
      };
    }

    const instanceId = activeConnectionId.replace('ducklake-', '');
    let disposed = false;
    let acquired = false;

    DuckLakeService.acquireConnection(instanceId)
      .then(() => {
        acquired = true;
        if (disposed) {
          return DuckLakeService.releaseConnection(instanceId);
        }

        return undefined;
      })
      .catch(() => {
        /* empty */

        return undefined;
      });

    // Cleanup: release connection when component unmounts or connection changes
    return () => {
      disposed = true;
      if (acquired) {
        DuckLakeService.releaseConnection(instanceId).catch(() => {
          /* empty */
        });
      }
    };
  }, [isDuckLakeConnection, activeConnectionId]);

  // Convert DuckLake schema to Table[] format for SchemaTreeViewerWithSchema
  const duckLakeTables = useMemo(() => {
    if (!duckLakeSchema || !duckLakeSchema.schemas) return [];

    const tables: Table[] = [];
    duckLakeSchema.schemas.forEach((schema: any) => {
      if (schema.tables) {
        schema.tables.forEach((table: any) => {
          tables.push({
            name: table.name,
            type: table.type || 'TABLE',
            schema: schema.name || 'main',
            columns:
              table.columns?.map((col: any) => ({
                name: col.name,
                typeName: col.type || 'UNKNOWN', // Map 'type' to 'typeName'
                ordinalPosition: col.position || 0,
                primaryKeySequenceId: 0,
                columnDisplaySize: 0,
                scale: 0,
                precision: 0,
                columnProperties: [],
                autoincrement: false,
                primaryKey: false,
                foreignKeys: [],
              })) || [],
          });
        });
      }
    });

    return tables;
  }, [duckLakeSchema]);

  const duckLakeSchemaNames = useMemo(() => {
    if (!duckLakeSchema || !duckLakeSchema.schemas) return [];
    return duckLakeSchema.schemas.map((s: any) => s.name);
  }, [duckLakeSchema]);

  // Generate completions from schema
  const completions = useMemo(() => {
    const baseCompletions = activeSchema
      ? utils.generateMonacoCompletions(activeSchema)
      : [];

    // Merge with DuckLake completions if available
    if (duckLakeCompletions.length > 0) {
      return mergeCompletions(baseCompletions, duckLakeCompletions);
    }

    return baseCompletions;
  }, [activeSchema, duckLakeCompletions]);

  const loadDuckLakeCompletions = useCallback(async () => {
    const requestSeq = duckLakeCompletionsRequestSeq.current + 1;
    duckLakeCompletionsRequestSeq.current = requestSeq;

    if (!activeConnectionId || !activeConnectionId.startsWith('ducklake-')) {
      setDuckLakeCompletions([]);
      setDuckLakeSchema(null);
      setDuckLakeSchemaLoading(false);
      setDuckLakeSchemaError(null);
      return;
    }

    const instanceId = activeConnectionId.replace('ducklake-', '');
    const requestedInstanceId = instanceId;

    const isStale = () =>
      requestSeq !== duckLakeCompletionsRequestSeq.current ||
      activeDuckLakeInstanceIdRef.current !== requestedInstanceId;

    if (!instanceId) {
      setDuckLakeCompletions([]);
      setDuckLakeSchema(null);
      setDuckLakeSchemaLoading(false);
      setDuckLakeSchemaError('Missing DuckLake instance id');
      return;
    }

    setDuckLakeSchemaLoading(true);
    setDuckLakeSchemaError(null);
    try {
      const schema = await DuckLakeService.extractSchema(instanceId);
      if (isStale()) {
        return;
      }

      const duckLakeItems = generateDuckLakeCompletions(schema);
      if (isStale()) {
        return;
      }

      setDuckLakeCompletions(duckLakeItems);
      setDuckLakeSchema(schema);
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('[SQL Screen] Failed to load DuckLake completions:', error);

      if (!isStale()) {
        setDuckLakeCompletions([]);
        setDuckLakeSchema(null);
        setDuckLakeSchemaError('Failed to load DuckLake schema');
      }
    } finally {
      if (!isStale()) {
        setDuckLakeSchemaLoading(false);
      }
    }
  }, [activeConnectionId]);

  // Load DuckLake completions when connection changes
  useEffect(() => {
    loadDuckLakeCompletions();
  }, [loadDuckLakeCompletions]);

  // Fetch schema for a connection
  const fetchSchemaForConnection = useCallback(
    async (connectionId: string) => {
      if (loadingSchemas[connectionId]) return;

      // Skip regular schema loading for DuckLake connections
      // DuckLake schema is loaded via extractSchema in loadDuckLakeCompletions
      if (connectionId.startsWith('ducklake-')) {
        // Mark as loaded (empty schema) to prevent loading state
        setTabSchemas((prev) => ({ ...prev, [connectionId]: [] }));
        setLoadingSchemas((prev) => ({ ...prev, [connectionId]: false }));
        return;
      }

      setLoadingSchemas((prev) => ({ ...prev, [connectionId]: true }));
      setTabSchemaNames((prev) => ({ ...prev, [connectionId]: undefined }));
      try {
        const result =
          await connectorsServices.extractSchemaFromConnection(connectionId);
        if (result.error) {
          // eslint-disable-next-line no-console
          console.error('Failed to fetch schema:', result.error);
          toast.error(`Failed to fetch schema: ${result.error}`);
          setTabSchemas((prev) => ({ ...prev, [connectionId]: [] }));
        } else {
          setTabSchemas((prev) => ({ ...prev, [connectionId]: result.tables }));
          setTabSchemaNames((prev) => ({
            ...prev,
            [connectionId]: result.schemas,
          }));
        }
      } catch (error: any) {
        // eslint-disable-next-line no-console
        console.error('Failed to fetch schema:', error);
        toast.error(
          `Failed to fetch schema: ${error?.message ?? 'Unknown error'}`,
        );
        setTabSchemas((prev) => ({ ...prev, [connectionId]: [] }));
      } finally {
        setLoadingSchemas((prev) => ({ ...prev, [connectionId]: false }));
      }
    },
    [loadingSchemas],
  );

  // Fetch schema when the active connection changes.
  // Uses activeConnectionId (stable primitive) instead of activeTab (whole object)
  // so this effect doesn't run on every keystroke or query result update.
  useEffect(() => {
    if (
      activeConnectionId &&
      !tabSchemas[activeConnectionId] &&
      !loadingSchemas[activeConnectionId]
    ) {
      fetchSchemaForConnection(activeConnectionId);
    }
  }, [
    activeConnectionId,
    tabSchemas,
    loadingSchemas,
    fetchSchemaForConnection,
  ]);

  // Handle connection selection from sidebar
  const handleConnectionSelect = useCallback(
    async (connection: { id: string; name: string; type: string }) => {
      await openConnectionTab(connection);
    },
    [openConnectionTab],
  );

  // Handle query change
  const handleQueryChange = useCallback(
    (query: string) => {
      if (editorTabId) {
        updateTabQuery(editorTabId, query);
      }
    },
    [editorTabId, updateTabQuery],
  );

  const handleQuerySaved = useCallback(() => {
    if (editorTabId) {
      markTabSaved(editorTabId);
    }
  }, [editorTabId, markTabSaved]);

  // Handle query results — also captures a snapshot for the AI Agent
  const handleQueryResults = useCallback(
    (results: any) => {
      if (!editorTabId) return;
      updateTabResults(editorTabId, results);

      // Only DDL/DML commands are labeled as commands; a successful SELECT
      // with no rows still carries a field list and should render as empty.
      const isCommand =
        !!results?.isCommand ||
        results?.commandType === 'DDL' ||
        results?.commandType === 'DML';

      const snapshot: QueryResultSnapshot = isCommand
        ? {
            status: 'command',
            columns: [],
            rows: [],
            totalRowCount: results?.rowCount ?? 0,
            duration: results?.duration,
            commandType: results?.commandType,
            rowsAffected: results?.rowCount,
            tabId: editorTabId,
            sql:
              (results as any)?.originalSql ?? tabExecutions[editorTabId]?.sql,
          }
        : {
            status:
              results?.data && results.data.length > 0 ? 'success' : 'empty',
            columns: results?.fields?.map((f: any) => f.name) ?? [],
            rows: results?.data ?? [],
            totalRowCount: results?.rowCount ?? results?.data?.length ?? 0,
            duration: results?.duration,
            sql:
              (results as any)?.originalSql ?? tabExecutions[editorTabId]?.sql,
            tabId: editorTabId,
          };
      QueryResultStore.set(editorTabId, snapshot);
      // Push result to main process so studio_sql_get_agent_run_result can read it.
      // Include pushedAt so the main process can detect freshness vs. stale pushes.
      const pushedAt = Date.now();
      ipc.invoke(SQL_RUN_RESULT_CHANNEL, {
        snapshot,
        pushedAt,
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editorTabId, updateTabResults, tabExecutions],
  );

  // Handle query loading state
  const handleSetLoadingQuery = useCallback(
    (loading: boolean) => {
      if (editorTabId) {
        setTabLoading(editorTabId, loading);
      }
    },
    [editorTabId, setTabLoading],
  );

  // Handle query error — also captures an error snapshot for the AI Agent
  const handleSetError = useCallback(
    (error: any) => {
      if (!editorTabId) return;

      const errorMessage =
        typeof error === 'string'
          ? error
          : (error?.message ?? String(error ?? 'Unknown error'));
      setTabError(editorTabId, error == null ? undefined : errorMessage);

      const errorSnapshot: QueryResultSnapshot = {
        status: 'error',
        columns: [],
        rows: [],
        totalRowCount: 0,
        error: errorMessage,
        tabId: editorTabId,
      };
      QueryResultStore.set(editorTabId, errorSnapshot);
      // Only push genuine errors to main — skip null/undefined clears that would
      // produce a false 'Unknown error' and race with the real execution result.
      if (error != null) {
        const pushedAt = Date.now();
        ipc.invoke(SQL_RUN_RESULT_CHANNEL, {
          snapshot: errorSnapshot,
          pushedAt,
        });
      }
    },
    [editorTabId, setTabError],
  );

  // While the screen is mounted, the AI agents can read its result pane
  // (QueryResultStore) through the extension's bridge.
  useEffect(() => {
    const cleanup = registerQueryResultBridge();
    return cleanup;
  }, []);

  const handleCancelQuery = async () => {
    const execution = editorTabId ? tabExecutions[editorTabId] : null;
    if (execution) {
      try {
        await connectorsServices.cancelQuery(execution.id);
        toast.info('Query execution cancelled');
      } catch (e) {
        toast.error('Failed to cancel query');
      } finally {
        if (editorTabId) {
          setTabExecutions((prev) => {
            const updated = { ...prev };
            delete updated[editorTabId];
            return updated;
          });
          setTabLoading(editorTabId, false);
        }
      }
    }
  };

  const handleRefreshSchema = useCallback(() => {
    if (activeConnectionId) {
      // Clear cached schema and refetch
      setTabSchemas((prev) => {
        const updated = { ...prev };
        delete updated[activeConnectionId];
        return updated;
      });
      fetchSchemaForConnection(activeConnectionId);

      if (isDuckLakeConnection) {
        loadDuckLakeCompletions();
        refetchDuckLakeInstances();
      }
    }
  }, [
    activeConnectionId,
    isDuckLakeConnection,
    fetchSchemaForConnection,
    loadDuckLakeCompletions,
    refetchDuckLakeInstances,
  ]);

  // --- Data tree → editor interactions (context menu) ---
  const sqlEditorRef = useRef<SqlEditorHandle>(null);
  const renameDuckLakeTable = useRenameDuckLakeTable();
  const renameDuckLakeColumn = useRenameDuckLakeColumn();

  // Schema views (the ER diagram is one) open in tabs of their own.
  // Anything that writes into the editor or shows results first goes to the
  // connection's editor tab, or it would happen out of sight.
  const schemaViews = useSchemaViews(STUDIO_WORKSPACES.sql);
  const showEditorTab = useCallback(() => {
    if (editorTabId && editorTabId !== activeTabId) switchTab(editorTabId);
  }, [editorTabId, activeTabId, switchTab]);
  // Schema view tabs whose view went away or whose SQL tab was closed are
  // closed, all at once so a tab that is left gets selected.
  useEffect(() => {
    const goneTabIds = findSchemaViewTabsToClose(
      tabs,
      schemaViews.map((view) => view.id),
    );
    if (goneTabIds.length > 0) closeTabs(goneTabIds);
  }, [tabs, schemaViews, closeTabs]);

  // Opened from a chat ("Open in SQL Editor") with `state.open`: the tab of
  // that connection, with the statement added to its SQL when it is not in
  // it yet. What the user has in the editor is never replaced.
  const openRequest = (location.state as { open?: SqlEditorOpenRequest } | null)
    ?.open;
  const { isHydrated: areTabsHydrated, getTabByConnectionId } = tabManager;
  useEffect(() => {
    const requested = openRequest?.connectionId;
    if (!requested || !areTabsHydrated) return;

    const isDuckLake = requested.startsWith('ducklake-');
    const instance = isDuckLake
      ? duckLakeInstances.find((inst) => `ducklake-${inst.id}` === requested)
      : undefined;
    const connection = isDuckLake
      ? undefined
      : connections.find((conn) => conn.id === requested);
    let target: { id: string; name: string; type: string } | undefined;
    if (instance) {
      target = { id: requested, name: instance.name, type: 'ducklake' };
    } else if (connection) {
      target = {
        id: connection.id,
        name: connection.connection.name,
        type: connection.connection.type,
      };
    }
    if (!target) {
      // Still loading: the effect runs again when the list is there.
      if (isDuckLake ? isLoadingDuckLakeInstances : isLoadingConnections) {
        return;
      }
      toast.info('The connection of this query is no longer there.');
      navigate(location.pathname, { replace: true, state: {} });
      return;
    }

    // Handled once: a back-navigation does not open it again.
    navigate(location.pathname, { replace: true, state: {} });
    const sql = openRequest.sql?.trim();
    const { id: connectionId } = target;
    (async () => {
      const tabId = await openConnectionTab(target);
      if (!sql) return;
      // The mounted editor of the connection holds what the user typed;
      // without one (the tab is new, or was not the one on show) the SQL
      // of the tab is what the editor is about to show.
      const shown = await answerSqlEditorRequest({
        op: 'show',
        connectionId,
        args: { sql },
      });
      if (shown.open) return;
      const current =
        getTabByConnectionId(connectionId)?.query ??
        (await connectorsServices
          .getConnectionQuery(connectionId)
          .catch(() => ''));
      const next = appendStatement(current ?? '', sql);
      if (next === current) return;
      updateTabQuery(tabId, next);
      connectorsServices
        .updateConnectionQuery(connectionId, next)
        .catch(() => undefined);
    })().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    openRequest,
    areTabsHydrated,
    connections,
    duckLakeInstances,
    isLoadingConnections,
    isLoadingDuckLakeInstances,
  ]);
  const shownSchemaView = activeTab?.schemaView
    ? schemaViews.find((view) => view.id === activeTab.schemaView?.viewId)
    : undefined;
  const activeConnectionType = activeTab?.connectionType;
  const schemaActions = useMemo(
    () =>
      schemaViews.map((view) => ({
        id: view.id,
        label: view.label,
        icon: view.icon,
        onSelect: (schema: string) => {
          if (!activeConnectionId || !activeConnectionType) return;
          openSchemaViewTab(
            {
              id: activeConnectionId,
              name: activeConnectionName ?? '',
              type: activeConnectionType,
            },
            { viewId: view.id, schema },
          );
        },
      })),
    [
      schemaViews,
      activeConnectionId,
      activeConnectionName,
      activeConnectionType,
      openSchemaViewTab,
    ],
  );

  const handleSchemaInsertText = useCallback(
    (text: string, options: { asStatement: boolean }) => {
      showEditorTab();
      if (!sqlEditorRef.current?.insertText(text, options)) {
        toast.info('Open a SQL editor tab to insert text');
      }
    },
    [showEditorTab],
  );

  const handleSchemaPreview = useCallback(
    (sql: string) => {
      showEditorTab();
      if (!sqlEditorRef.current) {
        toast.info('Open a SQL editor tab to preview data');
        return;
      }
      sqlEditorRef.current.runQuery(sql);
    },
    [showEditorTab],
  );

  // DuckLake tables (not views) in the default schema can be renamed through
  // the existing IPC. Everything else gets an ALTER statement inserted for the
  // user to review and run — the tree never executes DDL on external databases.
  const canRenameNatively = useCallback(
    (node: SchemaTreeNodeRef) =>
      isDuckLakeConnection &&
      !!(connectionInput as any)?.instanceId &&
      !isViewType(node.tableType) &&
      (!node.schema || node.schema === 'main'),
    [isDuckLakeConnection, connectionInput],
  );

  const describeSchemaRename = useCallback(
    (node: SchemaTreeNodeRef) =>
      canRenameNatively(node)
        ? 'The object is renamed immediately in this DuckLake instance.'
        : 'A rename statement is inserted into the editor for you to review and run.',
    [canRenameNatively],
  );

  const handleSchemaRename = useCallback(
    (node: SchemaTreeNodeRef, newName: string) => {
      if (!node.table) return;

      if (canRenameNatively(node)) {
        const instanceId = (connectionInput as any).instanceId as string;
        if (node.kind === 'column' && node.column) {
          renameDuckLakeColumn.mutate(
            {
              instanceId,
              tableName: node.table,
              oldColumnName: node.column,
              newColumnName: newName,
            },
            { onSuccess: handleRefreshSchema },
          );
        } else {
          renameDuckLakeTable.mutate(
            { instanceId, oldName: node.table, newName },
            { onSuccess: handleRefreshSchema },
          );
        }
        return;
      }

      const ref = {
        schema: node.schema ?? '',
        name: node.table,
        type: node.tableType,
      };
      const sql =
        node.kind === 'column' && node.column
          ? buildRenameColumnStatement(
              ref,
              node.column,
              newName,
              connectionInput?.type,
            )
          : buildRenameTableStatement(ref, newName, connectionInput?.type);

      showEditorTab();
      if (sqlEditorRef.current?.insertText(sql, { asStatement: true })) {
        toast.info('Rename statement inserted. Review it, then run it.');
      } else {
        toast.info('Open a SQL editor tab to insert the rename statement');
      }
    },
    [
      canRenameNatively,
      connectionInput,
      renameDuckLakeColumn,
      renameDuckLakeTable,
      handleRefreshSchema,
      showEditorTab,
    ],
  );

  // Every schema for a schema view, not the tree's filtered list.
  let allSchemaNames: string[] | undefined;
  if (isDuckLakeConnection) {
    allSchemaNames = duckLakeSchemaNames;
  } else if (activeConnectionId) {
    allSchemaNames = tabSchemaNames[activeConnectionId];
  }

  const { onContextMenu: handleSchemaContextMenu, menu: schemaContextMenu } =
    useSchemaTreeContextMenu({
      connectionType: connectionInput?.type,
      onInsertText: handleSchemaInsertText,
      onPreviewSql: handleSchemaPreview,
      onRename: handleSchemaRename,
      describeRename: describeSchemaRename,
      onRefresh: handleRefreshSchema,
      schemaActions,
    });

  const renderSash = () => (
    <Box
      sx={{
        height: '4px',
        backgroundColor: theme.palette.divider,
        cursor: 'row-resize',
        width: '100%',
      }}
    />
  );

  // Check if we have results or error to show
  const hasResults = editorTab?.results;
  const hasError = editorTab?.error;
  const isLoading = editorTab?.isLoading;

  // The open tab's query on the Run button of the top bar: Run sends the
  // whole editor, and while it runs the button is Stop. Nothing is
  // registered while a contributed tab, or no connection, is in front.
  useRunAction(
    activeTab &&
      !activeTab.schemaView &&
      connectionInput &&
      !activeContributedTab
      ? {
          id: 'sql.run',
          label: 'Run',
          run: () => sqlEditorRef.current?.runAll(),
          stop: handleCancelQuery,
          isRunning: Boolean(isLoading),
          tooltip: 'Run all queries in this tab',
        }
      : null,
  );

  return (
    <AppLayout
      data-testid="sql-editor-screen"
      panelHeaderLeft={
        <PanelHeaderDropdown
          data-testid="sql-connection-select"
          items={buildConnectionDropdownItems(
            connections,
            duckLakeInstances,
            projects,
            selectedProject?.id,
          )}
          value={activeTab?.connectionId}
          onSelect={(value) => {
            if (value.startsWith('ducklake-')) {
              const instance = duckLakeInstances.find(
                (inst) => `ducklake-${inst.id}` === value,
              );
              if (instance) {
                handleConnectionSelect({
                  id: value,
                  name: instance.name,
                  type: 'ducklake',
                });
              }
              return;
            }
            const conn = connections.find((c) => c.id === value);
            if (conn) {
              handleConnectionSelect({
                id: conn.id,
                name: conn.connection.name,
                type: conn.connection.type,
              });
            }
          }}
          // A restored DuckLake tab keeps its saved name until the instance
          // list has loaded
          placeholder={
            (isDuckLakeConnection && activeConnectionDisplayName) ||
            'Select Connection'
          }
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
          <Box
            sx={{
              borderBottom: 1,
              borderColor: 'divider',
              bgcolor: theme.palette.mode === 'dark' ? '#1e1e1e' : '#f5f5f5',
            }}
          >
            <Tabs
              value={sidebarTab}
              onChange={(e: React.SyntheticEvent, newValue: number) =>
                setSidebarTab(newValue)
              }
              variant="fullWidth"
              sx={{ minHeight: 36 }}
            >
              <Tab
                icon={<TableChart sx={{ fontSize: 16 }} />}
                iconPosition="start"
                label="Data"
                sx={{
                  minHeight: 36,
                  textTransform: 'none',
                  py: 0,
                  fontSize: '0.8rem',
                }}
              />
              <Tab
                icon={<CodeTabIcon sx={{ fontSize: 16 }} />}
                iconPosition="start"
                label="Queries"
                sx={{
                  minHeight: 36,
                  textTransform: 'none',
                  py: 0,
                  fontSize: '0.8rem',
                }}
              />
              {contributedTabs.map((tab) => (
                <Tab
                  key={tab.id}
                  icon={<tab.icon sx={{ fontSize: 16 }} />}
                  iconPosition="start"
                  label={tab.label}
                  sx={{
                    minHeight: 36,
                    textTransform: 'none',
                    py: 0,
                    fontSize: '0.8rem',
                  }}
                />
              ))}
            </Tabs>
          </Box>

          {sidebarTab === 0 && (
            <>
              {/* Search Field */}
              <Box
                sx={{
                  p: '8px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 1,
                  bgcolor:
                    theme.palette.mode === 'dark' ? '#1e1e1e' : '#f5f5f5',
                  borderBottom: `1px solid ${theme.palette.divider}`,
                }}
              >
                <TextField
                  fullWidth
                  size="small"
                  placeholder="Filter"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  InputProps={{
                    endAdornment: (
                      <InputAdornment position="end">
                        <FilterList
                          sx={{ fontSize: 16, color: 'text.disabled' }}
                        />
                      </InputAdornment>
                    ),
                    sx: {
                      height: 28,
                      fontSize: '0.8rem',
                      bgcolor: theme.palette.background.paper,
                      '& .MuiOutlinedInput-notchedOutline': {
                        borderColor: theme.palette.divider,
                      },
                      '&:hover .MuiOutlinedInput-notchedOutline': {
                        borderColor: theme.palette.divider,
                      },
                      borderRadius: '4px',
                    },
                  }}
                />
                <Tooltip title="Refresh Schema">
                  <span>
                    <IconButton
                      size="small"
                      onClick={handleRefreshSchema}
                      disabled={!activeTab}
                      sx={{
                        width: 28,
                        height: 28,
                        p: 0.5,
                        bgcolor: 'transparent',
                        '&:hover': { bgcolor: 'rgba(0,0,0,0.05)' },
                      }}
                    >
                      <Refresh sx={{ fontSize: 18 }} />
                    </IconButton>
                  </span>
                </Tooltip>
              </Box>

              <Box
                sx={{
                  flex: 1,
                  overflow: 'hidden',
                  bgcolor:
                    theme.palette.mode === 'dark' ? '#1e1e1e' : '#f5f5f5',
                }}
              >
                <SchemaViewContainer
                  style={{
                    width: '100%',
                    background: 'transparent',
                  }}
                >
                  <SchemaViewGrid>
                    {activeTab &&
                      connectionInput &&
                      isDuckLakeConnection &&
                      (!duckLakeSchemaLoading && duckLakeSchema === null ? (
                        <Box
                          sx={{
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                            height: '100%',
                            color: 'text.secondary',
                            p: 2,
                            textAlign: 'center',
                          }}
                        >
                          <Typography variant="body2" color="text.secondary">
                            {duckLakeSchemaError || 'No Schema available'}
                          </Typography>
                          <Button
                            size="small"
                            variant="outlined"
                            startIcon={<Refresh />}
                            onClick={handleRefreshSchema}
                            sx={{ mt: 2 }}
                          >
                            Retry
                          </Button>
                        </Box>
                      ) : (
                        <SchemaTreeViewerWithSchema
                          databaseName={
                            connectionInput.name || 'DuckLake Instance'
                          }
                          type="ducklake"
                          schema={duckLakeTables}
                          schemaNames={duckLakeSchemaNames}
                          isLoading={duckLakeSchemaLoading}
                          filter={filter}
                          connectionId={activeConnectionId}
                          draggable
                          onContextMenu={handleSchemaContextMenu}
                          schemaActions={schemaActions}
                        />
                      ))}
                    {activeTab && connectionInput && !isDuckLakeConnection && (
                      <SchemaTreeViewerWithSchema
                        databaseName={String(
                          (connectionInput as any)?.database ??
                            activeConnection?.connection.name ??
                            'Database',
                        )}
                        type={connectionInput.type}
                        schema={activeSchema}
                        schemaNames={activeSchemaNames}
                        isLoading={isLoadingSchema}
                        filter={filter}
                        connectionId={activeConnectionId}
                        draggable
                        onContextMenu={handleSchemaContextMenu}
                        schemaActions={schemaActions}
                      />
                    )}
                    {!activeTab && (
                      <Box
                        sx={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                          height: '100%',
                          color: 'text.secondary',
                          p: 2,
                          textAlign: 'center',
                        }}
                      >
                        <TableChart
                          sx={{ fontSize: 48, opacity: 0.3, mb: 1 }}
                        />
                        <Typography variant="body2" color="text.secondary">
                          Select a connection to view schema
                        </Typography>
                      </Box>
                    )}
                  </SchemaViewGrid>
                </SchemaViewContainer>
              </Box>
            </>
          )}

          {sidebarTab === 1 && (
            <Box sx={{ flex: 1, overflow: 'hidden', display: 'flex' }}>
              <SavedQueriesList
                connectionId={activeConnectionId}
                onOpenQuery={(query) => {
                  if (editorTabId) {
                    showEditorTab();
                    updateTabQuery(editorTabId, query);
                  } else if (activeTab) {
                    // A schema view tab whose connection has no SQL tab.
                    openConnectionTab({
                      id: activeTab.connectionId,
                      name: activeTab.connectionName,
                      type: activeTab.connectionType,
                    })
                      .then((tabId) => updateTabQuery(tabId, query))
                      .catch(() => undefined);
                  }
                }}
              />
            </Box>
          )}

          {activeContributedTab && contributedTabProps && (
            <Box sx={{ flex: 1, overflow: 'hidden' }}>
              {/* eslint-disable-next-line react/jsx-props-no-spreading */}
              <activeContributedTab.Sidebar {...contributedTabProps} />
            </Box>
          )}
          {schemaContextMenu}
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
            {(() => {
              if (activeContributedTab && contributedTabProps) {
                return (
                  <Box
                    sx={{
                      flex: 1,
                      minHeight: 0,
                      display: 'flex',
                      flexDirection: 'column',
                    }}
                  >
                    {/* eslint-disable-next-line react/jsx-props-no-spreading */}
                    <activeContributedTab.Main {...contributedTabProps} />
                  </Box>
                );
              }

              return (
                <>
                  {/* Tab Bar */}
                  <SqlTabManager
                    tabs={tabs}
                    activeTabId={activeTabId}
                    onSelect={switchTab}
                    onClose={closeTab}
                    onCloseOthers={closeOtherTabs}
                    onCloseToLeft={closeTabsToLeft}
                    onCloseToRight={closeTabsToRight}
                    onCloseAll={closeAllTabs}
                    onReorder={reorderTabs}
                    schemaViews={schemaViews}
                    actions={
                      activeTab &&
                      !activeTab.schemaView && (
                        <SqlEditorActions
                          key={activeTab.id}
                          connectionId={activeTab.connectionId}
                          query={activeTab.query}
                          queryHistory={queryHistory}
                          onQuerySelect={(query) => {
                            updateTabQuery(activeTab.id, query);
                            connectorsServices
                              .updateConnectionQuery(
                                activeTab.connectionId,
                                query,
                              )
                              .then(() => markTabSaved(activeTab.id))
                              .catch(() => {});
                          }}
                        />
                      )
                    }
                  />

                  {/* Main Content */}
                  <Box sx={{ flex: 1, overflow: 'hidden' }}>
                    {!activeTab && (
                      <Box
                        sx={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                          height: '100%',
                          color: 'text.secondary',
                        }}
                      >
                        <TableChart
                          sx={{ fontSize: 64, opacity: 0.3, mb: 2 }}
                        />
                        <Typography
                          variant="h6"
                          color="text.secondary"
                          sx={{ mb: 1 }}
                        >
                          No Connection Selected
                        </Typography>
                        <Typography variant="body2" color="text.secondary">
                          Select a connection from the sidebar to start querying
                        </Typography>
                      </Box>
                    )}

                    {activeTab && !connectionInput && (
                      <Box
                        sx={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                          height: '100%',
                          color: 'text.secondary',
                          gap: 1,
                        }}
                      >
                        <CircularProgress size={28} />
                        <Typography variant="body2" color="text.secondary">
                          Loading connection...
                        </Typography>
                      </Box>
                    )}

                    {activeTab &&
                      connectionInput &&
                      isDuckLakeConnection &&
                      (connectionInput as any)?.status === 'loading' &&
                      !isLoadingDuckLakeInstances && (
                        <Box
                          sx={{
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                            height: '100%',
                            color: 'text.secondary',
                            gap: 2,
                            p: 3,
                            textAlign: 'center',
                          }}
                        >
                          <Typography variant="h6" color="text.secondary">
                            Connection Not Found
                          </Typography>
                          <Typography variant="body2" color="text.secondary">
                            The DuckLake instance &quot;
                            {activeTab.connectionName}
                            &quot; could not be found. It may have been deleted
                            or is no longer available.
                          </Typography>
                          <Button
                            variant="outlined"
                            size="small"
                            onClick={() => refetchDuckLakeInstances()}
                          >
                            Retry Loading
                          </Button>
                        </Box>
                      )}

                    {activeTab?.schemaView &&
                      connectionInput &&
                      activeConnectionId &&
                      shownSchemaView && (
                        <shownSchemaView.Component
                          // Each tab, and each pick of it again, starts the
                          // view fresh on the tab's schema.
                          key={`${activeTab.id}:${activeTab.schemaView.opens ?? 0}`}
                          connectionId={activeConnectionId}
                          connectionName={activeConnectionDisplayName}
                          schema={activeTab.schemaView.schema}
                          tables={
                            isDuckLakeConnection ? duckLakeTables : activeSchema
                          }
                          schemaNames={allSchemaNames}
                          // While a refresh runs the tables are empty; the
                          // view shows loading, not "no tables".
                          isLoading={
                            isDuckLakeConnection
                              ? duckLakeSchemaLoading
                              : isLoadingSchema
                          }
                          // A failed DuckLake load shows its error, not "no
                          // tables".
                          error={
                            isDuckLakeConnection ? duckLakeSchemaError : null
                          }
                          onClose={() => closeTab(activeTab.id)}
                          onSchemaChange={(schema) =>
                            setSchemaViewTabSchema(activeTab.id, schema)
                          }
                        />
                      )}

                    {/* Hidden, not removed, while a schema view tab is in front,
                        so the query, its undo history and a running query
                        survive. */}
                    <Box
                      sx={{
                        height: '100%',
                        display: activeTab?.schemaView ? 'none' : 'block',
                      }}
                    >
                      {editorTab &&
                        connectionInput &&
                        (hasResults || hasError || isLoading ? (
                          <SplitPane
                            split="horizontal"
                            sizes={sizes}
                            onChange={(newSizes) =>
                              setSizes(newSizes as [number, number])
                            }
                            sashRender={renderSash}
                          >
                            <Box
                              data-testid="sql-editor-pane"
                              sx={{ height: '100%' }}
                            >
                              <SqlEditor
                                key={editorTabId}
                                ref={sqlEditorRef}
                                completions={completions}
                                schemaTables={
                                  isDuckLakeConnection
                                    ? duckLakeTables
                                    : activeSchema
                                }
                                connectionInput={
                                  connectionInput as ConnectionInput
                                }
                                connectionId={editorTab.connectionId}
                                initialQuery={editorTab.query}
                                queryHistory={queryHistory}
                                setQueryHistory={setQueryHistory}
                                setLoadingQuery={handleSetLoadingQuery}
                                setQueryResults={handleQueryResults}
                                setError={handleSetError}
                                onQueryChange={handleQueryChange}
                                onQuerySaved={handleQuerySaved}
                                onQueryStart={(id, query) => {
                                  if (editorTabId) {
                                    setTabExecutions((prev) => ({
                                      ...prev,
                                      [editorTabId]: { id, sql: query },
                                    }));
                                  }
                                }}
                                onQuerySuccess={handleRefreshSchema}
                                isLoading={isLoadingConnection}
                              />
                            </Box>

                            <Box
                              sx={{
                                height: '100%',
                                padding: 1,
                                minHeight: 0,
                                overflow: 'hidden',
                                background: theme.palette.background.paper,
                              }}
                            >
                              {isLoading && (
                                <Box
                                  sx={{
                                    display: 'flex',
                                    flexDirection: 'column',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    height: '100%',
                                    gap: 2,
                                  }}
                                >
                                  <CircularProgress size={50} />
                                </Box>
                              )}
                              {!isLoading && hasError && (
                                <ErrorMessage
                                  title="Query Failed"
                                  description={editorTab.error}
                                  query={
                                    editorTabId
                                      ? tabExecutions[editorTabId]?.sql
                                      : undefined
                                  }
                                />
                              )}
                              {!isLoading && !hasError && hasResults && (
                                <QueryResult
                                  results={editorTab.results}
                                  exportContext={{
                                    connectionType: connectionInput.type,
                                    connectionId: editorTab.connectionId,
                                    duckLakeInstanceId: isDuckLakeType(
                                      connectionInput.type,
                                    )
                                      ? (connectionInput as any).instanceId
                                      : undefined,
                                    duckLakeReady: isDuckLakeType(
                                      connectionInput.type,
                                    )
                                      ? (connectionInput as any).status !==
                                          'loading' &&
                                        (connectionInput as any).status !==
                                          'connecting'
                                      : undefined,
                                    originalSql:
                                      (editorTab.results as any)?.originalSql ??
                                      editorTab.query,
                                  }}
                                />
                              )}
                            </Box>
                          </SplitPane>
                        ) : (
                          <Box
                            data-testid="sql-editor-pane"
                            sx={{ height: '100%' }}
                          >
                            <SqlEditor
                              key={editorTabId}
                              ref={sqlEditorRef}
                              completions={completions}
                              schemaTables={
                                isDuckLakeConnection
                                  ? duckLakeTables
                                  : activeSchema
                              }
                              connectionInput={
                                connectionInput as ConnectionInput
                              }
                              connectionId={editorTab.connectionId}
                              initialQuery={editorTab.query}
                              queryHistory={queryHistory}
                              setQueryHistory={setQueryHistory}
                              setLoadingQuery={handleSetLoadingQuery}
                              setQueryResults={handleQueryResults}
                              setError={handleSetError}
                              onQueryChange={handleQueryChange}
                              onQuerySaved={handleQuerySaved}
                              onQueryStart={(id, query) => {
                                if (editorTabId) {
                                  setTabExecutions((prev) => ({
                                    ...prev,
                                    [editorTabId]: { id, sql: query },
                                  }));
                                }
                              }}
                              onQuerySuccess={handleRefreshSchema}
                              isLoading={isLoadingConnection}
                            />
                          </Box>
                        ))}
                    </Box>
                  </Box>
                </>
              );
            })()}
          </Box>
        </Pane>
        <Pane minSize={CHAT_MIN_WIDTH}>
          <Box
            id="sql-ai-chat-panel"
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
                key={`${assistant.scope}-${sqlAgentConnectionId ?? 'none'}-${assistant.pageId ?? 'none'}`}
                scope={assistant.scope as ChatWindowProps['scope']}
                connectionId={sqlAgentConnectionId}
                pageId={assistant.pageId}
                projectId={
                  selectedProject?.id ? Number(selectedProject.id) : null
                }
                onClose={() => setIsChatOpen?.(false)}
              />
            )}
          </Box>
        </Pane>
      </SplitPane>

      {/* Mobile AI Chat Drawer */}
      {isNarrow && (
        <Dialog
          fullScreen
          open={!!isChatOpen}
          onClose={() => setIsChatOpen?.(false)}
        >
          <Box
            sx={{
              height: '100%',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <ChatWindow
              key={`${assistant.scope}-mobile-${sqlAgentConnectionId ?? 'none'}-${assistant.pageId ?? 'none'}`}
              scope={assistant.scope as ChatWindowProps['scope']}
              connectionId={sqlAgentConnectionId}
              pageId={assistant.pageId}
              projectId={
                selectedProject?.id ? Number(selectedProject.id) : null
              }
              onClose={() => setIsChatOpen?.(false)}
            />
          </Box>
        </Dialog>
      )}
    </AppLayout>
  );
};

export default Sql;
