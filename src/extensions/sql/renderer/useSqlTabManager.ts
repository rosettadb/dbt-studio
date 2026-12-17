import React from 'react';
import { v4 as uuidV4 } from 'uuid';
import type { SqlTabId, SqlTabState, SqlPendingCloseState } from './types';
import {
  getConnectionQuery,
  updateConnectionQuery,
} from '../../../extensionApi/studio/connectorsService';

import { QueryResultStore } from './queryResultStore';

const STORAGE_KEY = 'dbt-studio:sql-tabs';

/**
 * The schema view tabs to close: their view went away (its extension was
 * switched off), or their connection has no SQL tab left, so nothing can run.
 */
export const findSchemaViewTabsToClose = (
  tabs: ReadonlyArray<SqlTabState>,
  schemaViewIds: ReadonlyArray<string>,
): SqlTabId[] =>
  tabs
    .filter(
      (tab) =>
        tab.schemaView &&
        (!schemaViewIds.includes(tab.schemaView.viewId) ||
          !tabs.some(
            (other) =>
              !other.schemaView && other.connectionId === tab.connectionId,
          )),
    )
    .map((tab) => tab.id);

/**
 * Whether `tab` is the SQL tab a schema view tab `target` needs: "close
 * others" and "close to the left/right" on a schema view tab keep it, or the
 * schema view tab would be closed with it.
 */
const isSqlTabOf = (target: SqlTabState | undefined, tab: SqlTabState) =>
  !!target?.schemaView &&
  !tab.schemaView &&
  tab.connectionId === target.connectionId;

type PersistedSqlTabsState = {
  tabs: SqlTabState[];
  activeTabId: SqlTabId | null;
};

const readPersistedState = (): PersistedSqlTabsState | null => {
  if (typeof window === 'undefined') {
    return null;
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return null;
    }

    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed?.tabs)) {
      return null;
    }

    return {
      tabs: parsed.tabs as SqlTabState[],
      activeTabId:
        typeof parsed.activeTabId === 'string' || parsed.activeTabId === null
          ? parsed.activeTabId
          : null,
    };
  } catch (error) {
    // eslint-disable-next-line no-console
    console.warn('Failed to read persisted SQL tabs state', error);
    return null;
  }
};

const persistState = (tabs: SqlTabState[], activeTabId: SqlTabId | null) => {
  if (typeof window === 'undefined') {
    return;
  }

  if (tabs.length === 0) {
    window.localStorage.removeItem(STORAGE_KEY);
    return;
  }

  // Don't persist results (they can be large)
  const tabsWithoutResults = tabs.map((tab) => ({
    ...tab,
    results: undefined,
    isLoading: false,
    error: undefined,
  }));

  const payload: PersistedSqlTabsState = {
    tabs: tabsWithoutResults,
    activeTabId,
  };

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch (error) {
    // eslint-disable-next-line no-console
    console.warn('Failed to persist SQL tabs state', error);
  }
};

const clearPersistedState = () => {
  if (typeof window === 'undefined') {
    return;
  }
  window.localStorage.removeItem(STORAGE_KEY);
};

export interface UseSqlTabManagerReturn {
  tabs: SqlTabState[];
  activeTabId: SqlTabId | null;
  activeTab: SqlTabState | undefined;
  isHydrated: boolean;
  openConnectionTab: (connection: {
    id: string;
    name: string;
    type: string;
  }) => Promise<SqlTabId>;
  /** Names a schema view tab after the schema its view now shows. */
  setSchemaViewTabSchema: (tabId: SqlTabId, schema: string) => void;
  /** Opens the tab of a schema view, or goes to it when it is open. */
  openSchemaViewTab: (
    connection: { id: string; name: string; type: string },
    schemaView: { viewId: string; schema: string },
  ) => SqlTabId;
  switchTab: (tabId: SqlTabId) => void;
  closeTab: (tabId: SqlTabId) => void;
  /** Closes these tabs at once; the open tab, if closed, moves to the nearest one left. */
  closeTabs: (tabIds: ReadonlyArray<SqlTabId>) => void;
  closeTabsToLeft: (tabId: SqlTabId) => void;
  closeTabsToRight: (tabId: SqlTabId) => void;
  closeOtherTabs: (tabId: SqlTabId) => void;
  closeAllTabs: () => void;
  updateTabQuery: (tabId: SqlTabId, query: string) => void;
  updateTabResults: (tabId: SqlTabId, results: any) => void;
  setTabLoading: (tabId: SqlTabId, isLoading: boolean) => void;
  setTabError: (tabId: SqlTabId, error?: string) => void;
  markTabSaved: (tabId: SqlTabId) => void;
  reorderTabs: (fromIndex: number, toIndex: number) => void;
  reset: () => void;
  getTabByConnectionId: (connectionId: string) => SqlTabState | undefined;
  // Unsaved changes dialog support
  pendingClose: SqlPendingCloseState | null;
  onSaveAndClose: (tabId: SqlTabId) => Promise<void>;
  onDiscardAndClose: (tabId: SqlTabId) => void;
  onCancelClose: () => void;
}

const useSqlTabManager = (): UseSqlTabManagerReturn => {
  const [tabs, setTabs] = React.useState<SqlTabState[]>([]);
  const [activeTabId, setActiveTabId] = React.useState<SqlTabId | null>(null);
  const [isHydrated, setIsHydrated] = React.useState(false);
  const [pendingClose, setPendingClose] =
    React.useState<SqlPendingCloseState | null>(null);
  const tabsRef = React.useRef<SqlTabState[]>(tabs);

  React.useEffect(() => {
    tabsRef.current = tabs;
  }, [tabs]);

  // Hydrate from localStorage on mount
  React.useEffect(() => {
    const persisted = readPersistedState();

    if (persisted) {
      setTabs(persisted.tabs);
      const hasValidActiveTab = persisted.tabs.some(
        (tab) => tab.id === persisted.activeTabId,
      );
      setActiveTabId(
        hasValidActiveTab
          ? persisted.activeTabId
          : (persisted.tabs[0]?.id ?? null),
      );
    }

    setIsHydrated(true);
  }, []);

  // Persist on changes
  React.useEffect(() => {
    if (!isHydrated) {
      return;
    }
    persistState(tabs, activeTabId);
  }, [tabs, activeTabId, isHydrated]);

  const switchTab = React.useCallback((tabId: SqlTabId) => {
    setActiveTabId(tabId);
  }, []);

  const performClose = React.useCallback(
    (tabId: SqlTabId) => {
      // Clear stored results for this tab to prevent memory leaks
      QueryResultStore.clear(tabId);

      setTabs((current) => {
        const index = current.findIndex((tab) => tab.id === tabId);
        if (index === -1) {
          return current;
        }
        const updated = [
          ...current.slice(0, index),
          ...current.slice(index + 1),
        ];
        if (activeTabId === tabId) {
          const nextTab = updated[index] || updated[index - 1];
          setActiveTabId(nextTab ? nextTab.id : null);
        }
        return updated;
      });
    },
    [activeTabId],
  );

  const closeTab = React.useCallback(
    (tabId: SqlTabId) => {
      performClose(tabId);
    },
    [performClose],
  );

  const closeTabs = React.useCallback(
    (tabIds: ReadonlyArray<SqlTabId>) => {
      tabIds.forEach((tabId) => QueryResultStore.clear(tabId));
      setTabs((current) => {
        const isClosed = (tab: SqlTabState) => tabIds.includes(tab.id);
        if (activeTabId && tabIds.includes(activeTabId)) {
          const index = current.findIndex((tab) => tab.id === activeTabId);
          const nextTab =
            current.slice(index + 1).find((tab) => !isClosed(tab)) ??
            current
              .slice(0, index)
              .reverse()
              .find((tab) => !isClosed(tab));
          setActiveTabId(nextTab ? nextTab.id : null);
        }
        return current.filter((tab) => !isClosed(tab));
      });
    },
    [activeTabId],
  );

  const closeTabsToLeft = React.useCallback(
    (tabId: SqlTabId) => {
      setTabs((current) => {
        const index = current.findIndex((t) => t.id === tabId);
        if (index <= 0) return current;
        const toRemove = current
          .slice(0, index)
          .filter((t) => !isSqlTabOf(current[index], t));
        toRemove.forEach((t) => QueryResultStore.clear(t.id));
        const remaining = current.filter((t) => !toRemove.includes(t));
        if (activeTabId && toRemove.some((t) => t.id === activeTabId)) {
          setActiveTabId(tabId);
        }
        return remaining;
      });
    },
    [activeTabId],
  );

  const closeTabsToRight = React.useCallback(
    (tabId: SqlTabId) => {
      setTabs((current) => {
        const index = current.findIndex((t) => t.id === tabId);
        if (index === -1 || index === current.length - 1) return current;
        const toRemove = current
          .slice(index + 1)
          .filter((t) => !isSqlTabOf(current[index], t));
        toRemove.forEach((t) => QueryResultStore.clear(t.id));
        const remaining = current.filter((t) => !toRemove.includes(t));
        if (activeTabId && toRemove.some((t) => t.id === activeTabId)) {
          setActiveTabId(tabId);
        }
        return remaining;
      });
    },
    [activeTabId],
  );

  const closeOtherTabs = React.useCallback((tabId: SqlTabId) => {
    setTabs((current) => {
      const target = current.find((t) => t.id === tabId);
      const toRemove = current.filter(
        (t) => t.id !== tabId && !isSqlTabOf(target, t),
      );
      toRemove.forEach((t) => QueryResultStore.clear(t.id));
      return current.filter((t) => !toRemove.includes(t));
    });
    setActiveTabId(tabId);
  }, []);

  const closeAllTabs = React.useCallback(() => {
    tabsRef.current.forEach((t) => QueryResultStore.clear(t.id));
    setTabs([]);
    setActiveTabId(null);
  }, []);

  const updateTab = React.useCallback(
    (tabId: SqlTabId, updater: (tab: SqlTabState) => SqlTabState) => {
      setTabs((current) =>
        current.map((tab) => (tab.id === tabId ? updater(tab) : tab)),
      );
    },
    [],
  );

  const updateTabQuery = React.useCallback(
    (tabId: SqlTabId, query: string) => {
      updateTab(tabId, (tab) => ({
        ...tab,
        query,
        isModified: true,
      }));
    },
    [updateTab],
  );

  const updateTabResults = React.useCallback(
    (tabId: SqlTabId, results: any) => {
      updateTab(tabId, (tab) => ({
        ...tab,
        results,
        isLoading: false,
        error: undefined,
      }));
    },
    [updateTab],
  );

  const setTabLoading = React.useCallback(
    (tabId: SqlTabId, isLoading: boolean) => {
      updateTab(tabId, (tab) => ({
        ...tab,
        isLoading,
        error: isLoading ? undefined : tab.error,
      }));
    },
    [updateTab],
  );

  const setTabError = React.useCallback(
    (tabId: SqlTabId, error?: string) => {
      updateTab(tabId, (tab) => ({
        ...tab,
        error,
        isLoading: false,
      }));
    },
    [updateTab],
  );

  const markTabSaved = React.useCallback(
    (tabId: SqlTabId) => {
      updateTab(tabId, (tab) => ({ ...tab, isModified: false }));
    },
    [updateTab],
  );

  const reorderTabs = React.useCallback(
    (fromIndex: number, toIndex: number) => {
      setTabs((current) => {
        if (
          fromIndex < 0 ||
          toIndex < 0 ||
          fromIndex >= current.length ||
          toIndex >= current.length
        ) {
          return current;
        }
        const updated = [...current];
        const [moved] = updated.splice(fromIndex, 1);
        updated.splice(toIndex, 0, moved);
        return updated;
      });
    },
    [],
  );

  const reset = React.useCallback(() => {
    QueryResultStore.clearAll();
    setTabs([]);
    setActiveTabId(null);
    clearPersistedState();
  }, []);

  const getTabByConnectionId = React.useCallback(
    (connectionId: string) =>
      tabsRef.current.find(
        (tab) => tab.connectionId === connectionId && !tab.schemaView,
      ),
    [],
  );

  const openConnectionTab = React.useCallback(
    async (connection: {
      id: string;
      name: string;
      type: string;
    }): Promise<SqlTabId> => {
      // Check if tab already exists for this connection
      const existingTab = tabsRef.current.find(
        (tab) => tab.connectionId === connection.id && !tab.schemaView,
      );

      if (existingTab) {
        setActiveTabId(existingTab.id);
        return existingTab.id;
      }

      // Create new tab
      const id = uuidV4();
      let savedQuery = '';

      // Try to load saved query for this connection
      try {
        savedQuery = await getConnectionQuery(connection.id);
      } catch {
        // Ignore errors loading saved query
      }

      const newTab: SqlTabState = {
        id,
        connectionId: connection.id,
        connectionName: connection.name,
        connectionType: connection.type,
        query: savedQuery,
        isModified: false,
        isLoading: false,
      };

      setTabs((current) => {
        const updated = [...current, newTab];
        tabsRef.current = updated;
        return updated;
      });

      setActiveTabId(id);
      return id;
    },
    [],
  );

  const openSchemaViewTab = React.useCallback(
    (
      connection: { id: string; name: string; type: string },
      schemaView: { viewId: string; schema: string },
    ): SqlTabId => {
      const existingTab = tabsRef.current.find(
        (tab) =>
          tab.connectionId === connection.id &&
          tab.schemaView?.viewId === schemaView.viewId &&
          tab.schemaView.schema === schemaView.schema,
      );
      if (existingTab?.schemaView) {
        const reopened: SqlTabState = {
          ...existingTab,
          schemaView: {
            ...existingTab.schemaView,
            opens: (existingTab.schemaView.opens ?? 0) + 1,
          },
        };
        setTabs((current) => {
          const updated = current.map((tab) =>
            tab.id === existingTab.id ? reopened : tab,
          );
          tabsRef.current = updated;
          return updated;
        });
        setActiveTabId(existingTab.id);
        return existingTab.id;
      }

      const newTab: SqlTabState = {
        id: uuidV4(),
        connectionId: connection.id,
        connectionName: connection.name,
        connectionType: connection.type,
        query: '',
        isModified: false,
        isLoading: false,
        schemaView,
      };
      setTabs((current) => {
        const updated = [...current, newTab];
        tabsRef.current = updated;
        return updated;
      });
      setActiveTabId(newTab.id);
      return newTab.id;
    },
    [],
  );

  const setSchemaViewTabSchema = React.useCallback(
    (tabId: SqlTabId, schema: string) => {
      updateTab(tabId, (tab) =>
        tab.schemaView
          ? { ...tab, schemaView: { ...tab.schemaView, schema } }
          : tab,
      );
    },
    [updateTab],
  );

  // Unsaved changes dialog handlers
  const onSaveAndClose = React.useCallback(
    async (tabId: SqlTabId) => {
      const tab = tabsRef.current.find((t) => t.id === tabId);
      if (!tab) {
        setPendingClose(null);
        return;
      }

      try {
        // Save the query
        await updateConnectionQuery(tab.connectionId, tab.query);

        // Mark as saved
        markTabSaved(tabId);

        // Close the tab
        performClose(tabId);

        // Clear pending close
        setPendingClose(null);
      } catch (error: any) {
        // If save fails, keep the dialog open and show error
        setTabError(tabId, error?.message || 'Failed to save query');
      }
    },
    [performClose, markTabSaved, setTabError],
  );

  const onDiscardAndClose = React.useCallback(
    (tabId: SqlTabId) => {
      performClose(tabId);
      setPendingClose(null);
    },
    [performClose],
  );

  const onCancelClose = React.useCallback(() => {
    setPendingClose(null);
  }, []);

  const activeTab = React.useMemo(
    () => tabs.find((tab) => tab.id === activeTabId),
    [tabs, activeTabId],
  );

  return {
    tabs,
    activeTabId,
    activeTab,
    isHydrated,
    openConnectionTab,
    openSchemaViewTab,
    setSchemaViewTabSchema,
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
    reset,
    getTabByConnectionId,
    pendingClose,
    onSaveAndClose,
    onDiscardAndClose,
    onCancelClose,
  };
};

export default useSqlTabManager;
