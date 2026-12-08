import React from 'react';
import { useGetConnections } from '../controllers';
import { isDuckLakeType } from '../../connections/ducklake/ducklake.shared';

// The connection a dbt project's .sql files run against, picked in the
// sidebar's Data section. The sidebar and the SQL file view both read it, so
// it lives in one shared store (saved in localStorage) instead of
// per-component state.
const STORAGE_KEY = 'projectSqlConnections';
const listeners = new Set<() => void>();

const readPickedConnections = (): Record<string, string> => {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
  } catch {
    return {};
  }
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useProjectSqlConnection = (
  projectId: string,
  projectConnectionId?: string,
) => {
  const pickedConnectionId = React.useSyncExternalStore(
    subscribe,
    () => readPickedConnections()[projectId],
  );

  const setConnectionId = React.useCallback(
    (connectionId: string) => {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          ...readPickedConnections(),
          [projectId]: connectionId,
        }),
      );
      listeners.forEach((listener) => listener());
    },
    [projectId],
  );

  // Projects nobody picked for use their own connection, and so does a
  // project whose picked connection has since been deleted. A DuckLake
  // connection is only offered while it is the project's own, so a pick of
  // one stops counting once the project moves to another connection.
  const { data: connections } = useGetConnections(true);
  const pickedStillExists =
    !connections ||
    connections.some(
      (c) =>
        c.id === pickedConnectionId &&
        (!isDuckLakeType(c.connection.type) || c.id === projectConnectionId),
    );
  const connectionId =
    pickedConnectionId && pickedStillExists
      ? pickedConnectionId
      : projectConnectionId;
  return [connectionId, setConnectionId] as const;
};
