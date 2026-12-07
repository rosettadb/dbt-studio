import type { QueryResponseType } from '../../../types/backend';

export type ProjectQueryResultsTab =
  | 'preview'
  | 'sql'
  | 'history'
  | 'bookmarks';

export interface ProjectQueryHistoryItem {
  id: string;
  projectId: string;
  projectName: string;
  filePath?: string;
  modelName?: string;
  rawSql: string;
  compiledSql?: string;
  executedAt: string;
  durationMs?: number;
  limit: number;
  resultsPreview?: QueryResponseType;
  rowCount?: number;
  status: 'success' | 'error';
  errorMessage?: string;
}

export interface ProjectQueryBookmark {
  id: string;
  name: string;
  tags: string[];
  projectId: string;
  projectName: string;
  filePath?: string;
  modelName?: string;
  rawSql: string;
  compiledSql?: string;
  createdAt: string;
}

export interface ProjectQueryPreviewPayload {
  projectId: string;
  projectName: string;
  filePath?: string;
  modelName?: string;
  rawSql: string;
  compiledSql?: string;
  result?: QueryResponseType;
  durationMs?: number;
  errorMessage?: string;
  /** Run from a plain SQL file: the panel shows only the result. */
  fromPlainSqlFile?: boolean;
  /**
   * A newer run started before this one finished: it only goes into
   * History, so the panel keeps showing the newer run.
   */
  supersededByNewerRun?: boolean;
}

export interface ProjectQueryPanelState {
  activeTab: ProjectQueryResultsTab;
  limit: number;
  isRunning: boolean;
  result?: QueryResponseType;
  error?: string;
  rawSql?: string;
  compiledSql?: string;
  filePath?: string;
  modelName?: string;
  lastDurationMs?: number;
  /** The last run came from a plain SQL file: show only its result. */
  fromPlainSqlFile?: boolean;
  history: ProjectQueryHistoryItem[];
  bookmarks: ProjectQueryBookmark[];
}
