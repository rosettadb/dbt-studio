import React from 'react';
import { useGetConnections } from '../../../../../extensionApi/studio/controllers';
import { isDuckLakeType } from '../../../../../extensionApi/studio/ducklakeShared';

// The connection a project's plain .sql files run against, picked in the
// sidebar's Data section. The sidebar and the SQL file editor both read it,
// so it lives in one shared store (saved in localStorage) instead of
// per-component state. The key is from when the dbt extension had the
// section; renaming it would drop every project's pick.
const STORAGE_KEY = 'dbt.projectSqlConnections';
const listeners = new Set<() => void>();

// Parsed again only when the saved text changes, so a render does not
// parse it.
let savedText: string | null = null;
let pickedConnections: Record<string, string> = {};
const readPickedConnections = (): Record<string, string> => {
  const text = localStorage.getItem(STORAGE_KEY);
  if (text !== savedText) {
    savedText = text;
    try {
      pickedConnections = JSON.parse(text || '{}');
    } catch {
      pickedConnections = {};
    }
  }
  return pickedConnections;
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
      pickedConnections = {
        ...readPickedConnections(),
        [projectId]: connectionId,
      };
      // Saving is best-effort: when storage is full the pick still holds
      // for this session, as the unchanged saved text keeps it in memory
      try {
        const text = JSON.stringify(pickedConnections);
        localStorage.setItem(STORAGE_KEY, text);
        savedText = text;
      } catch {
        // Kept in memory only
      }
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
  const connection = connections?.find((c) => c.id === connectionId)
    ?.connection as { type: string; instanceId?: string } | undefined;
  const connectionType = connection?.type;
  // Where the connection's tables are read from. A DuckLake connection's
  // tables come from its instance; queries still run on the saved
  // connection.
  const schemaSourceId =
    connection && isDuckLakeType(connection.type)
      ? `ducklake-${connection.instanceId}`
      : connectionId;
  return [
    connectionId,
    setConnectionId,
    connectionType,
    schemaSourceId,
  ] as const;
};
