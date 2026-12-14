import React from 'react';
import type {
  ChatCodeBlockProps,
  ChatCodeBlockRenderer,
  ChatToolWidget,
  ChatToolWidgetProps,
} from '../../../extensionApi/renderer';
import {
  connectionIdOfToolCall,
  runnableConnectionId,
  sqlOfToolCall,
  tableOfToolCall,
  useOpenInIde,
} from '../../../extensionApi/studio/chatWidgets';
import {
  useDuckLakeInstances,
  useGetConnections,
} from '../../../extensionApi/studio/controllers';
import type { SupportedConnectionTypes } from '../../../extensionApi/studio/types';
import { SqlChatCard } from './SqlChatCard';

/**
 * What the SQL Editor adds to the full-window chat (scope `studio`): its
 * own card of a query (the statement, Run, and in the side panel a small
 * SQL Editor with the full result) for the calls of the SQL tools and for
 * the SQL an answer shows in a code block.
 */

/** The scope of the full-window chat. */
const STUDIO_SCOPE = 'studio';

export const SQL_EDITOR_PATH = '/app/sql';

/**
 * What the SQL Editor is asked to open when a chat sends the user there
 * (`location.state.open`): the tab of a connection, with a statement added
 * to its SQL when it is not in it yet.
 */
export interface SqlEditorOpenRequest {
  /** A connection id, or `ducklake-<instance id>`. */
  connectionId: string;
  sql?: string;
}

/**
 * A connection (or DuckLake instance) as the user knows it: its name, and
 * for a connection what kind it is. Empty for one that is gone.
 */
const useChatConnection = (
  connectionId?: string,
): { name?: string; type?: SupportedConnectionTypes } => {
  const { data: connections = [] } = useGetConnections();
  const { data: instances = [] } = useDuckLakeInstances();
  if (!connectionId) return {};
  if (connectionId.startsWith('ducklake-')) {
    return {
      name: instances.find(
        (instance) => `ducklake-${instance.id}` === connectionId,
      )?.name,
    };
  }
  const found = connections.find(
    (connection) => connection.id === connectionId,
  )?.connection;
  return { name: found?.name, type: found?.type };
};

/** Opens a statement in the SQL Editor, in the tab of its connection. */
const useOpenInSqlEditor = (
  connectionId: string | undefined,
): ((sql: string) => void) | undefined => {
  const openInIde = useOpenInIde();
  return React.useMemo(
    () =>
      connectionId
        ? (sql: string) => {
            const open: SqlEditorOpenRequest = { connectionId, sql };
            openInIde(SQL_EDITOR_PATH, { open });
          }
        : undefined,
    [connectionId, openInIde],
  );
};

const SqlToolCallCard: React.FC<ChatToolWidgetProps> = ({ call }) => {
  const sql = sqlOfToolCall(call);
  const connectionId = connectionIdOfToolCall(call);
  const connection = useChatConnection(connectionId);
  const openInSqlEditor = useOpenInSqlEditor(connectionId);
  const table = React.useMemo(() => tableOfToolCall(call), [call]);
  if (!sql) return null;
  return (
    <SqlChatCard
      cardKey={call.id}
      sql={sql}
      connectionName={connection.name}
      connectionId={runnableConnectionId(connectionId)}
      connectionType={connection.type}
      initialTable={table}
      openInSqlEditor={openInSqlEditor}
    />
  );
};

/**
 * The card of a query of the assistant, in place of Studio's own (which
 * has no way to the SQL Editor): the query tools, and the tool that writes
 * into the open editor.
 */
export const sqlToolCallWidget: ChatToolWidget = {
  id: 'sql.query-card',
  order: 100,
  tools: ['studio_sql_query', 'studio_ducklake_query', 'studio_monaco_update'],
  when: ({ scope }) => scope === STUDIO_SCOPE,
  Component: SqlToolCallCard,
};

const SqlCodeBlockCard: React.FC<ChatCodeBlockProps> = ({
  code,
  filename,
  lastConnectionId,
}) => {
  // A block has no id of its own; this one holds while it is on screen.
  const cardKey = React.useId();
  // The connection is the one the conversation last worked on: the card
  // says which, so Run is never a guess for the user. One that is gone
  // leaves the statement only.
  const connection = useChatConnection(lastConnectionId);
  const known = connection.name ? lastConnectionId : undefined;
  const openInSqlEditor = useOpenInSqlEditor(known);
  return (
    <SqlChatCard
      cardKey={cardKey}
      title={filename ?? 'SQL'}
      connectionName={connection.name}
      connectionId={runnableConnectionId(known)}
      connectionType={connection.type}
      openInSqlEditor={openInSqlEditor}
      sql={code}
    />
  );
};

/**
 * SQL an answer of the full-window chat shows in a code block, as a card
 * with Run and "Open in SQL Editor". Both go to the connection the
 * conversation last worked on; a conversation that used none yet gets the
 * statement with Copy only.
 */
export const sqlCodeBlockRenderer: ChatCodeBlockRenderer = {
  id: 'sql.code-block',
  languages: ['sql'],
  when: ({ scope }) => scope === STUDIO_SCOPE,
  Component: SqlCodeBlockCard,
};
