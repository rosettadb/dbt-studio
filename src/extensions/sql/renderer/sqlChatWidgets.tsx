import React from 'react';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import type {
  ChatCodeBlockProps,
  ChatCodeBlockRenderer,
  ChatToolWidget,
  ChatToolWidgetProps,
} from '../../../extensionApi/renderer';
import {
  ChatSqlCard,
  connectionIdOfToolCall,
  runnableConnectionId,
  sqlOfToolCall,
  tableOfToolCall,
  useOpenInIde,
  type ChatCodeCardAction,
} from '../../../extensionApi/studio/chatWidgets';
import {
  useDuckLakeInstances,
  useGetConnections,
} from '../../../extensionApi/studio/controllers';

/**
 * What the SQL Editor adds to the full-window chat (scope `studio`): the
 * card of a query with "Open in SQL Editor", for the calls of the SQL tools
 * and for the SQL an answer shows in a code block.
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

/** The name of a connection (or DuckLake instance) as the user knows it. */
const useConnectionName = (connectionId?: string): string | undefined => {
  const { data: connections = [] } = useGetConnections();
  const { data: instances = [] } = useDuckLakeInstances();
  if (!connectionId) return undefined;
  if (connectionId.startsWith('ducklake-')) {
    return instances.find(
      (instance) => `ducklake-${instance.id}` === connectionId,
    )?.name;
  }
  return connections.find((connection) => connection.id === connectionId)
    ?.connection.name;
};

/** The "Open in SQL Editor" button of a card, when its connection is known. */
const useOpenInSqlEditor = (
  connectionId: string | undefined,
  sql: string | undefined,
): ChatCodeCardAction[] => {
  const openInIde = useOpenInIde();
  return React.useMemo(
    () =>
      connectionId
        ? [
            {
              id: 'open-in-sql-editor',
              label: 'Open in SQL Editor',
              icon: <OpenInNewIcon />,
              onClick: () => {
                const open: SqlEditorOpenRequest = { connectionId, sql };
                openInIde(SQL_EDITOR_PATH, { open });
              },
            },
          ]
        : [],
    [connectionId, sql, openInIde],
  );
};

const SqlToolCallCard: React.FC<ChatToolWidgetProps> = ({ call }) => {
  const sql = sqlOfToolCall(call);
  const connectionId = connectionIdOfToolCall(call);
  const connectionName = useConnectionName(connectionId);
  const actions = useOpenInSqlEditor(connectionId, sql);
  const table = React.useMemo(() => tableOfToolCall(call), [call]);
  if (!sql) return null;
  return (
    <ChatSqlCard
      cardKey={call.id}
      sql={sql}
      subtitle={connectionName}
      connectionId={runnableConnectionId(connectionId)}
      initialTable={table}
      actions={actions}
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
  const connectionName = useConnectionName(lastConnectionId);
  const actions = useOpenInSqlEditor(lastConnectionId, code);
  return (
    <ChatSqlCard
      cardKey={cardKey}
      title={filename ?? 'SQL'}
      // The connection is the one the conversation last worked on: the
      // card says which, so Run is never a guess for the user.
      subtitle={connectionName}
      connectionId={
        connectionName ? runnableConnectionId(lastConnectionId) : undefined
      }
      actions={connectionName ? actions : []}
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
