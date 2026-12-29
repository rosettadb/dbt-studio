import React from 'react';
import { Box } from '@mui/material';
import CodeIcon from '@mui/icons-material/Code';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline';
import AutoFixHighIcon from '@mui/icons-material/AutoFixHigh';
import type {
  ChatScope,
  ChatToolCallRenderer,
} from '../../../extensionApi/renderer';
import {
  ChatToolCode,
  ChatToolDuration,
  ChatToolIcon,
  toolCallLabel,
} from '../../../extensionApi/studio/chatToolCallDisplay';

/** How the assistant of the SQL Editor presents itself. */
export const sqlChatScope: ChatScope = {
  id: 'sql',
  badge: {
    label: 'SQL',
    color: '#1976d2',
    tooltip: ({ projectId }) =>
      projectId
        ? 'SQL Editor — connection tools + dbt project tools active'
        : 'SQL Editor — connection tools only (no dbt project linked)',
  },
  emptyState: {
    title: 'SQL Agent Ready',
    subtitle:
      'Run queries, inspect schema, and iterate faster with connection-aware assistance.',
    bullets: [
      {
        text: 'Write and refine SQL for the active connection',
        icon: CodeIcon,
      },
      {
        text: 'Explain query errors and suggest safe fixes',
        icon: ErrorOutlineIcon,
      },
      {
        text: 'Generate quick exploration queries from plain language',
        icon: AutoFixHighIcon,
      },
    ],
  },
};

/**
 * How the chat shows `studio_monaco_update`, the tool of the SQL agent that
 * writes into the open SQL editor (`monaco.tools.ts` of the main half).
 */
export const sqlEditorToolCalls: ChatToolCallRenderer = {
  id: 'sql.editor-update',
  tools: ['studio_monaco_update'],
  kind: 'write',
  summary: (call) => ({
    icon: <ChatToolIcon kind="sql" />,
    label: toolCallLabel(call, {
      done: 'Updated SQL editor',
      error: 'Failed SQL editor update',
      running: 'Updating SQL editor',
    }),
  }),
  renderArguments: (call) => {
    const code = call.args.sql || call.args.content;
    return code ? (
      <ChatToolCode code={String(code)} language="sql" highlight />
    ) : undefined;
  },
  renderResult: (call) => {
    const result = call.result as any;
    if (!result.data?.applied) return undefined;
    return (
      <Box>
        Successfully updated editor ({result.data.contentLength} characters
        applied).
        <ChatToolDuration verb="Completed" durationMs={result.meta?.duration} />
      </Box>
    );
  },
};

/**
 * How the chat shows `studio_monaco_read`, the tool that reads the SQL of
 * the open SQL editor.
 */
export const sqlEditorReadToolCalls: ChatToolCallRenderer = {
  id: 'sql.editor-read',
  tools: ['studio_monaco_read'],
  kind: 'read',
  summary: (call) => ({
    icon: <ChatToolIcon kind="sql" />,
    label: toolCallLabel(call, {
      done: 'Read SQL editor',
      error: 'Failed reading SQL editor',
      running: 'Reading SQL editor',
    }),
  }),
  renderResult: (call) => {
    const content = (call.result as any)?.data?.content;
    return typeof content === 'string' && content ? (
      <ChatToolCode
        code={content}
        language="sql"
        highlight
        preSx={{ overflowX: 'auto', maxHeight: 200 }}
      />
    ) : undefined;
  },
};
