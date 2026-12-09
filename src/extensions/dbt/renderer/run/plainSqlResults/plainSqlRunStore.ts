import React from 'react';
import { toast } from 'react-toastify';
import {
  getConnectionById,
  queryData,
} from '../../../../../extensionApi/studio/connectorsService';
import type {
  Project,
  QueryResponseType,
} from '../../../../../extensionApi/studio/types';

// What the SQL RESULTS panel shows: the last run of a plain .sql file of a
// dbt project. Plain SQL runs as written on the connection picked in the
// Data section, without dbt, so the extension runs it itself.
export type PlainSqlRunState = {
  projectId?: string;
  sql?: string;
  isRunning: boolean;
  result?: QueryResponseType;
  error?: string;
  // Goes up on every run, so the bottom panel brings this tab to the front.
  activity: number;
};

let state: PlainSqlRunState = { isRunning: false, activity: 0 };
// Counts runs, so a slow older run finishing late can be told apart from
// the newest one.
let latestRunId = 0;
const listeners = new Set<() => void>();

const setState = (update: Partial<PlainSqlRunState>) => {
  state = { ...state, ...update };
  listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const usePlainSqlRun = (): PlainSqlRunState =>
  React.useSyncExternalStore(subscribe, () => state);

export const runPlainSql = async ({
  project,
  connectionId,
  sql,
  limit,
}: {
  project: Project;
  connectionId: string;
  sql: string;
  limit?: number;
}) => {
  latestRunId += 1;
  const runId = latestRunId;
  setState({
    projectId: project.id,
    sql,
    isRunning: true,
    result: undefined,
    error: undefined,
    activity: state.activity + 1,
  });

  const startedAt = Date.now();
  let result: QueryResponseType | undefined;
  let error: string | undefined;
  try {
    const connection = await getConnectionById(connectionId);
    if (!connection) throw new Error('Database connection not found');
    result = await queryData({
      connection: connection.connection,
      query: sql,
      projectName: project.name,
      limit,
    });
    if (!result.success) error = result.error || 'Query execution failed';
  } catch (caught) {
    error = caught instanceof Error ? caught.message : 'Unknown error';
  }

  // A newer run started meanwhile: its result is the one on screen.
  if (runId !== latestRunId) return;
  if (error) {
    toast.error(`Query failed: ${error}`);
    setState({ isRunning: false, error });
    return;
  }
  setState({
    isRunning: false,
    result: { ...result!, duration: Date.now() - startedAt },
  });
};
