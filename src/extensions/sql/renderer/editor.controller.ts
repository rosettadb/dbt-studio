import { useEffect, useRef } from 'react';
import { registerSqlEditorBridge } from './editorBridge.service';

/**
 * Makes the editor of a connection reachable for the AI agents while it is
 * mounted (and `enabled`).
 */
export const useSqlEditorBridge = (params: {
  enabled: boolean;
  /** The connection of the tab the editor is in. */
  connectionId?: string;
  getContent: () => string;
  setContent: (content: string) => void;
  runQuery?: (query?: string) => void;
}) => {
  const { enabled, connectionId, getContent, setContent, runQuery } = params;

  // Use a ref to store the latest versions of unstable function props
  const callbacksRef = useRef({
    getContent,
    setContent,
    runQuery,
  });

  // Update the ref whenever the props change
  useEffect(() => {
    callbacksRef.current = { getContent, setContent, runQuery };
  }, [getContent, setContent, runQuery]);

  useEffect(() => {
    if (!enabled || !connectionId) return undefined;

    // Register with wrappers that read from the latest ref
    const unregister = registerSqlEditorBridge(connectionId, {
      getContent: () => callbacksRef.current.getContent(),
      setContent: (content) => callbacksRef.current.setContent(content),
      runQuery: runQuery
        ? (query?: string) => {
            if (callbacksRef.current.runQuery) {
              callbacksRef.current.runQuery(query);
            }
          }
        : undefined,
    });

    return () => {
      unregister();
    };
  }, [enabled, connectionId, !!runQuery]);
};
