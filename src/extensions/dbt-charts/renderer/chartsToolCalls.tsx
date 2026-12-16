import React from 'react';
import type { ChatToolCallRenderer } from '../../../extensionApi/renderer';
import {
  ChatToolIcon,
  toolCallLabel,
} from '../../../extensionApi/studio/chatToolCallDisplay';

/**
 * How the chat shows the calls of the dbt Charts tools (`charts.tools.ts`
 * of the main half).
 */

const boardOf = (path: unknown): string =>
  String(path ?? '')
    .split('/')
    .pop() || 'board';

export const chartsToolCalls: ChatToolCallRenderer[] = [
  {
    id: 'dbt-charts.validate',
    tools: ['studio_charts_validate'],
    kind: 'read',
    summary: (call) => {
      const board = boardOf(call.args.path);
      return {
        icon: <ChatToolIcon kind="chart" />,
        label: toolCallLabel(call, {
          done: `Validated chart board ${board}`,
          error: `Failed validating chart board ${board}`,
          running: `Validating chart board ${board}`,
        }),
      };
    },
  },
  {
    id: 'dbt-charts.refresh-preview',
    tools: ['studio_charts_refresh_preview'],
    kind: 'read',
    summary: (call) => {
      const board = boardOf(call.args.path);
      return {
        icon: <ChatToolIcon kind="chart" />,
        label: toolCallLabel(call, {
          done: `Refreshed the preview of ${board}`,
          error: `Failed refreshing the preview of ${board}`,
          running: `Refreshing the preview of ${board}`,
        }),
      };
    },
  },
];
