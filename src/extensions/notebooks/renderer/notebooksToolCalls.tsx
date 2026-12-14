import React from 'react';
import { Box } from '@mui/material';
import type {
  ChatToolCall,
  ChatToolCallRenderer,
} from '../../../extensionApi/renderer';
import {
  ChatToolCode,
  ChatToolIcon,
  toolCallLabel,
  type ChatToolIconKind,
} from '../../../extensionApi/studio/chatToolCallDisplay';

/**
 * How the chat shows the calls of the notebook tools (`notebooksToolset.ts`
 * of the main half): a line that says what was done in the notebook, with
 * the icon of what the cell holds.
 */

export type NotebookCellKind = 'sql' | 'python' | 'markdown';

const CELL_NAMES: Record<NotebookCellKind, string> = {
  sql: 'SQL',
  python: 'Python',
  markdown: 'Markdown',
};

const dataOf = (call: ChatToolCall): Record<string, any> | undefined => {
  const data = (call.result as { data?: unknown } | undefined)?.data;
  return data && typeof data === 'object'
    ? (data as Record<string, any>)
    : undefined;
};

/**
 * What the cell of a call holds, as far as the call says: the `cellType` of
 * a Python notebook's tools, the type a result reports, or SQL when the
 * call has the `content` of a SQL notebook's cell.
 */
export const notebookCellKindOf = (
  call: ChatToolCall,
): NotebookCellKind | undefined => {
  const type = call.args.cellType ?? dataOf(call)?.type;
  if (type === 'code') return 'python';
  if (type === 'sql' || type === 'markdown') return type;
  return typeof call.args.content === 'string' ? 'sql' : undefined;
};

/** The source a call gave a cell: `source` (Python notebook) or `content`. */
export const notebookCellSourceOf = (
  call: ChatToolCall,
): string | undefined => {
  const source = call.args.source ?? call.args.content;
  return typeof source === 'string' ? source : undefined;
};

const cellIcon = (call: ChatToolCall, fallback: ChatToolIconKind) => (
  <ChatToolIcon kind={notebookCellKindOf(call) ?? fallback} />
);

/** "SQL cell", "Python cell", or "cell" when the call does not say. */
const cellName = (call: ChatToolCall): string => {
  const kind = notebookCellKindOf(call);
  return kind ? `${CELL_NAMES[kind]} cell` : 'cell';
};

const renderCellSource = (call: ChatToolCall) => {
  const source = notebookCellSourceOf(call);
  if (!source) return undefined;
  return (
    <ChatToolCode
      code={source}
      language={notebookCellKindOf(call) ?? 'text'}
      highlight
      preSx={{ overflowX: 'auto', maxHeight: 200 }}
    />
  );
};

const listSx = { mt: 0.5, mb: 0, pl: 2, maxHeight: 150, overflowY: 'auto' };

export const notebookToolCalls: ChatToolCallRenderer[] = [
  {
    id: 'notebooks.list',
    tools: ['notebooks_list'],
    kind: 'read',
    summary: (call) => ({
      icon: <ChatToolIcon kind="notebook" />,
      label: toolCallLabel(call, {
        done: 'Listed notebooks',
        error: 'Failed listing notebooks',
        running: 'Listing notebooks',
      }),
    }),
    renderResult: (call) => {
      const groups = dataOf(call)?.connections;
      if (!Array.isArray(groups)) return undefined;
      const notebooks = groups.flatMap((group: any) =>
        Array.isArray(group?.notebooks)
          ? group.notebooks.map((notebook: any) => ({
              id: `${group.connectionId}/${notebook.id}`,
              text: `${notebook.name} (${notebook.kind ?? 'sql'}) — ${group.connectionName}`,
            }))
          : [],
      );
      return (
        <Box>
          Found {notebooks.length} notebook(s):
          <Box component="ul" sx={listSx}>
            {notebooks.map((notebook) => (
              <li key={notebook.id}>{notebook.text}</li>
            ))}
          </Box>
        </Box>
      );
    },
  },
  {
    id: 'notebooks.create',
    tools: ['notebooks_create'],
    kind: 'write',
    summary: (call) => {
      const name = String(dataOf(call)?.name ?? call.args.name ?? '');
      return {
        icon: <ChatToolIcon kind="notebook" />,
        label: toolCallLabel(call, {
          done: `Created notebook ${name}`,
          error: `Failed creating notebook ${name}`,
          running: `Creating notebook ${name}`,
        }),
      };
    },
  },
  {
    id: 'notebooks.state',
    tools: ['notebooks_get_state'],
    kind: 'read',
    summary: (call) => {
      const data = dataOf(call);
      const name = String(data?.name ?? data?.notebookName ?? '');
      return {
        icon: <ChatToolIcon kind="notebook" />,
        label: toolCallLabel(call, {
          done: name ? `Read notebook ${name}` : 'Read notebook',
          error: 'Failed reading notebook',
          running: 'Reading notebook',
        }),
      };
    },
  },
  {
    id: 'notebooks.cell-read',
    tools: ['notebooks_cell_read'],
    kind: 'read',
    summary: (call) => ({
      icon: cellIcon(call, 'notebook'),
      label: toolCallLabel(call, {
        done: `Read ${cellName(call)}`,
        error: 'Failed reading cell',
        running: 'Reading cell',
      }),
    }),
  },
  {
    id: 'notebooks.cell-result',
    tools: ['notebooks_cell_result'],
    kind: 'read',
    summary: (call) => ({
      icon: cellIcon(call, 'notebook'),
      label: toolCallLabel(call, {
        done: `Read result of ${cellName(call)}`,
        error: 'Failed reading cell result',
        running: 'Reading cell result',
      }),
    }),
  },
  {
    id: 'notebooks.variables',
    tools: ['notebooks_variables'],
    kind: 'read',
    summary: (call) => {
      const name = call.args.name ? ` ${String(call.args.name)}` : 's';
      return {
        icon: <ChatToolIcon kind="python" />,
        label: toolCallLabel(call, {
          done: `Inspected variable${name}`,
          error: `Failed inspecting variable${name}`,
          running: `Inspecting variable${name}`,
        }),
      };
    },
  },
  {
    id: 'notebooks.packages-list',
    tools: ['notebooks_packages_list'],
    kind: 'read',
    summary: (call) => ({
      icon: <ChatToolIcon kind="package" />,
      label: toolCallLabel(call, {
        done: 'Listed packages',
        error: 'Failed listing packages',
        running: 'Listing packages',
      }),
    }),
  },
  {
    id: 'notebooks.cell-add',
    tools: ['notebooks_cell_add'],
    kind: 'write',
    summary: (call) => ({
      icon: cellIcon(call, 'notebook'),
      label: toolCallLabel(call, {
        done: `Added ${cellName(call)}`,
        error: `Failed adding ${cellName(call)}`,
        running: `Adding ${cellName(call)}`,
      }),
    }),
    renderArguments: renderCellSource,
  },
  {
    id: 'notebooks.cell-update',
    tools: ['notebooks_cell_update'],
    kind: 'write',
    summary: (call) => ({
      icon: cellIcon(call, 'notebook'),
      label: toolCallLabel(call, {
        done: `Updated ${cellName(call)}`,
        error: `Failed updating ${cellName(call)}`,
        running: `Updating ${cellName(call)}`,
      }),
    }),
    renderArguments: renderCellSource,
  },
  {
    id: 'notebooks.cell-run',
    tools: ['notebooks_cell_run'],
    kind: 'run',
    summary: (call) => ({
      icon: cellIcon(call, 'notebook'),
      label: toolCallLabel(call, {
        done:
          dataOf(call)?.finished === false
            ? `Started ${cellName(call)}`
            : `Ran ${cellName(call)}`,
        error: `Failed running ${cellName(call)}`,
        running: `Running ${cellName(call)}`,
      }),
    }),
  },
  {
    id: 'notebooks.packages-install',
    tools: ['notebooks_packages_install'],
    kind: 'run',
    summary: (call) => {
      const packages = Array.isArray(call.args.packages)
        ? call.args.packages.join(', ')
        : 'packages';
      return {
        icon: <ChatToolIcon kind="package" />,
        label: toolCallLabel(call, {
          done: `Installed ${packages}`,
          error: `Failed installing ${packages}`,
          running: `Installing ${packages}`,
        }),
      };
    },
  },
];
