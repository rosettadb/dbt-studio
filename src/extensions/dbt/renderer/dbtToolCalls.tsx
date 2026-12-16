import React from 'react';
import { Box } from '@mui/material';
import FolderOpenIcon from '@mui/icons-material/FolderOpen';
import DescriptionIcon from '@mui/icons-material/Description';
import TerminalIcon from '@mui/icons-material/Terminal';
import type {
  ChatToolCall,
  ChatToolCallRenderer,
} from '../../../extensionApi/renderer';
import {
  ChatToolCode,
  fileReadToolDisplay,
  fileWriteToolDisplay,
  toolCallLabel,
} from '../../../extensionApi/studio/chatToolCallDisplay';

/**
 * How the chat shows the calls of the dbt tools the main half gives the
 * project agent (`dbtAgentProfile`): reading and writing models, listing
 * them, the dbt log and running a dbt command.
 */

const iconSx = { color: 'text.secondary' } as const;
const terminalSx = {
  bgcolor: '#1e1e1e',
  overflowX: 'auto',
  maxHeight: 300,
  fontSize: '0.8rem',
} as const;

// `dbt run --select my_model`, as the tool was asked to run it.
const dbtCommandOf = (call: ChatToolCall): string => {
  const cmd = (call.args.command || call.args.cliCommand || '') as string;
  const select = call.args.select ? ` --select ${call.args.select}` : '';
  return `dbt ${cmd}${select}`;
};

export const dbtToolCalls: ChatToolCallRenderer[] = [
  // A model is a project file: shown like Studio's own file tools.
  { id: 'dbt.read-model', tools: ['readDbtModel'], ...fileReadToolDisplay },
  { id: 'dbt.write-model', tools: ['writeDbtModel'], ...fileWriteToolDisplay },
  {
    id: 'dbt.list-models',
    tools: ['listDbtModels'],
    kind: 'read',
    summary: () => ({
      icon: <FolderOpenIcon fontSize="small" sx={iconSx} />,
      label: 'Listed models',
    }),
    renderArguments: (call) => (
      <Box>Filter: {call.args.filter ? `"${call.args.filter}"` : 'None'}</Box>
    ),
    renderResult: (call) => {
      const result = call.result as any;
      if (!(result.models && Array.isArray(result.models))) return undefined;
      return (
        <Box>
          Found {result.count || result.models.length} models:
          <Box
            component="ul"
            sx={{ mt: 0.5, mb: 0, pl: 2, maxHeight: 150, overflowY: 'auto' }}
          >
            {result.models.map((model: string, idx: number) => (
              // eslint-disable-next-line react/no-array-index-key
              <li key={idx}>{model}</li>
            ))}
          </Box>
        </Box>
      );
    },
  },
  {
    id: 'dbt.logs',
    tools: ['getDbtLogs'],
    kind: 'read',
    summary: () => ({
      icon: <DescriptionIcon fontSize="small" sx={iconSx} />,
      label: 'Read dbt logs',
    }),
    renderArguments: (call) => (
      <Box>Requested {(call.args.lines as number) || 'default'} lines</Box>
    ),
    renderResult: (call) => {
      const result = call.result as any;
      if (!result.content) return undefined;
      return (
        <Box>
          <Box sx={{ mb: 1, fontSize: '0.8rem', opacity: 0.8 }}>
            Returned {result.returnedLines} lines from log
          </Box>
          <ChatToolCode
            code={result.content}
            preSx={{ ...terminalSx, color: '#d4d4d4' }}
          />
        </Box>
      );
    },
  },
  {
    id: 'dbt.run-command',
    tools: ['studio_cli_run_dbt', 'runDbtCommand'],
    kind: 'run',
    summary: (call) => {
      const fullCmd = dbtCommandOf(call);
      const truncatedCommand =
        fullCmd.substring(0, 50) + (fullCmd.length > 50 ? '...' : '');
      return {
        icon: <TerminalIcon fontSize="small" sx={iconSx} />,
        label: toolCallLabel(call, {
          done: `Ran ${truncatedCommand}`,
          error: `Failed ${truncatedCommand}`,
          running: `Running ${truncatedCommand}`,
        }),
      };
    },
    renderArguments: (call) => (
      <Box
        sx={{
          fontFamily: 'monospace',
          bgcolor: 'background.default',
          p: 1,
          borderRadius: 1,
        }}
      >
        {dbtCommandOf(call)}
      </Box>
    ),
    renderResult: (call) => {
      const result = call.result as any;
      const output =
        result.output ||
        result.data?.output ||
        result.stdout ||
        result.data?.stdout;
      const isSuccess = result.success !== false && result.ok !== false;
      const errorMsg = result.error || result.data?.error;

      return (
        <Box>
          {!isSuccess && errorMsg && (
            <Box sx={{ color: 'error.main', mb: 1, fontSize: '0.85rem' }}>
              ❌ {errorMsg}
            </Box>
          )}
          {output && (
            <ChatToolCode
              code={output}
              preSx={{
                ...terminalSx,
                color: isSuccess ? '#d4d4d4' : '#ff8080',
              }}
            />
          )}
        </Box>
      );
    },
  },
];
