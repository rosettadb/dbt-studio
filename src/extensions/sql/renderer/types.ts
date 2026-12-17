import type { QueryResponseType } from '../../../extensionApi/studio/types';

// SQL Tab types for connection-based SQL tool
export type SqlTabId = string;

export interface SqlTabState {
  id: SqlTabId;
  connectionId: string;
  connectionName: string;
  connectionType: string;
  query: string;
  results?: any;
  isModified: boolean;
  isLoading: boolean;
  error?: string;
  /**
   * Set on a tab that shows a schema view (the ER diagram is one) in place
   * of the editor: which view, and the schema it was opened for. `opens`
   * counts the times it was picked again, so each pick starts the view
   * fresh on that schema.
   */
  schemaView?: { viewId: string; schema: string; opens?: number };
}

export interface SqlPendingCloseState {
  tabId: SqlTabId;
  tab: SqlTabState;
}

export type QueryHistoryType = {
  id: string;
  query: string;
  executedAt: Date;
  results?: QueryResponseType;
  // Project-based fields (optional for backwards compatibility)
  projectId?: string;
  projectName?: string;
  // Connection-based fields (new)
  connectionId?: string;
  connectionName?: string;
  // DuckLake-specific fields (new)
  isDuckLake?: boolean;
  instanceId?: string;
};
