import React from 'react';
import { ChatSqlCard } from './ChatSqlCard';
import { parseQueryResultText } from './queryResultWidget';
import type { ChatToolCall, ChatToolWidgetProps } from './contributions/types';

/** The statement of a call of a SQL tool: `sql`, or `content` of the editor. */
export const sqlOfToolCall = (call: ChatToolCall): string | undefined => {
  const sql = call.args.sql ?? call.args.content;
  return typeof sql === 'string' && sql.trim() ? sql : undefined;
};

/**
 * The connection a call of a SQL tool worked on, as the SQL Editor names
 * its tabs: the id the call named or its result reports, or
 * `ducklake-<instance>` for a DuckLake instance. Undefined when the call
 * does not say (a conversation from before the tools reported it).
 */
export const connectionIdOfToolCall = (
  call: ChatToolCall,
): string | undefined => {
  const meta = (call.result as { meta?: Record<string, unknown> } | undefined)
    ?.meta;
  const named = call.args.connectionId ?? meta?.connectionId;
  if (typeof named === 'string' && named.trim()) return named.trim();
  const instance = call.args.instanceId ?? meta?.instanceId;
  return typeof instance === 'string' && instance.trim()
    ? `ducklake-${instance.trim()}`
    : undefined;
};

/**
 * The connection the chat can run a statement on itself. A DuckLake
 * instance is not one: its statements run through the SQL Editor, which
 * holds the instance open.
 */
export const runnableConnectionId = (
  connectionId: string | undefined,
): string | undefined =>
  connectionId && !connectionId.startsWith('ducklake-')
    ? connectionId
    : undefined;

/** The rows a call of a SQL tool came back with, or null. */
export const tableOfToolCall = (call: ChatToolCall) =>
  parseQueryResultText((call.result as { output?: unknown })?.output);

/**
 * A query of the assistant as a card under its call: the statement, Run,
 * and the rows it came back with. The full-window chat has no SQL Editor
 * next to it, so the conversation shows them.
 */
export const SqlQueryToolWidget: React.FC<ChatToolWidgetProps> = ({ call }) => {
  const sql = sqlOfToolCall(call);
  const table = React.useMemo(() => tableOfToolCall(call), [call]);
  if (!sql) return null;
  return (
    <ChatSqlCard
      cardKey={call.id}
      sql={sql}
      connectionId={runnableConnectionId(connectionIdOfToolCall(call))}
      initialTable={table}
    />
  );
};
