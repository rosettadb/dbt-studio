import React from 'react';
import { Box } from '@mui/material';
import FolderOpenIcon from '@mui/icons-material/FolderOpen';
import type {
  ChatToolCall,
  ChatToolCallRenderer,
} from '../../../extensionApi/renderer';
import { toolCallLabel } from '../../../extensionApi/studio/chatToolCallDisplay';
import { FileTypeBadge } from '../../../extensionApi/studio/fileTypeIcon';
import { path } from '../../../extensionApi/studio/path';
import {
  PIPELINE_MUTATION_TOOL_NAMES,
  PIPELINE_READ_TOOL_NAMES,
  pipelineFileChange,
} from './pipelineToolResults';

/**
 * How the chat shows the calls of the pipeline tools the main half gives
 * the project agent (`pipelineToolset`). The rows never show the YAML of a
 * pipeline or its content hash: a pipeline can hold values the chat should
 * not repeat, so the raw result is left out too.
 */

const PIPELINE_DISPLAY_LIMIT = 20;
const PIPELINE_DIAGNOSTIC_LIMIT = 5;

const pipelinePath = (value: unknown): string =>
  typeof value === 'string' ? value : 'pipeline';

// The first line only: the lines after it quote the YAML source.
const pipelineDiagnosticMessage = (value: unknown): string =>
  String(value ?? 'Pipeline warning')
    .split(/\r?\n/u, 1)[0]
    .slice(0, 300);

const renderPipelineDiagnostics = (values: unknown) => {
  if (!Array.isArray(values) || values.length === 0) return null;
  return (
    <Box component="ul" sx={{ mt: 0.5, mb: 0, pl: 2 }}>
      {values.slice(0, PIPELINE_DIAGNOSTIC_LIMIT).map((item, index) => {
        const diagnostic =
          typeof item === 'string'
            ? { message: item }
            : (item as Record<string, unknown>);
        return (
          // eslint-disable-next-line react/no-array-index-key
          <li key={`${String(diagnostic.path ?? '')}-${index}`}>
            {pipelineDiagnosticMessage(
              diagnostic.message ?? diagnostic.code ?? 'Pipeline warning',
            )}
          </li>
        );
      })}
      {values.length > PIPELINE_DIAGNOSTIC_LIMIT && (
        <li>More diagnostics omitted</li>
      )}
    </Box>
  );
};

const isList = (call: ChatToolCall) => call.toolName === 'studio_pipeline_list';
const isGenerate = (call: ChatToolCall) =>
  call.toolName === 'studio_pipeline_generate';

/** `studio_pipeline_list` and `studio_pipeline_read`. */
export const pipelineReadToolCalls: ChatToolCallRenderer = {
  id: 'pipeline.read',
  tools: PIPELINE_READ_TOOL_NAMES,
  kind: 'read',
  hideRawResult: true,
  summary: (call) => ({
    icon: <FolderOpenIcon fontSize="small" sx={{ color: 'text.secondary' }} />,
    label: toolCallLabel(call, {
      done: isList(call) ? 'Listed pipelines' : 'Read pipeline',
      error: isList(call)
        ? 'Failed listing pipelines'
        : 'Failed reading pipeline',
      running: isList(call) ? 'Listing pipelines' : 'Reading pipeline',
    }),
  }),
  renderArguments: (call) =>
    isList(call) ? (
      <Box>List project pipelines</Box>
    ) : (
      <Box>Pipeline: {pipelinePath(call.args.path)}</Box>
    ),
  renderResult: (call) => {
    const result = call.result as any;
    if (isList(call)) {
      if (!(result.success && Array.isArray(result.pipelines))) {
        return undefined;
      }
      return (
        <Box>
          Found {result.count ?? result.pipelines.length} pipeline(s)
          <Box component="ul" sx={{ mt: 0.5, mb: 0, pl: 2 }}>
            {result.pipelines
              .slice(0, PIPELINE_DISPLAY_LIMIT)
              .map((pipeline: any) => (
                <li key={pipeline.path}>{pipelinePath(pipeline.path)}</li>
              ))}
            {(result.truncated ||
              result.pipelines.length > PIPELINE_DISPLAY_LIMIT) && (
              <li>More pipelines omitted</li>
            )}
          </Box>
        </Box>
      );
    }
    if (!result.success) return undefined;
    return (
      <Box>
        Read {pipelinePath(result.path)} ({result.bytes ?? 0} bytes) —{' '}
        {result.valid ? 'valid' : 'invalid'}
        {renderPipelineDiagnostics(result.issues)}
        {renderPipelineDiagnostics(result.warnings)}
      </Box>
    );
  },
};

/** `studio_pipeline_generate` and `studio_pipeline_update`. */
export const pipelineWriteToolCalls: ChatToolCallRenderer = {
  id: 'pipeline.write',
  tools: PIPELINE_MUTATION_TOOL_NAMES,
  kind: 'write',
  hideRawResult: true,
  summary: (call) => {
    const resultPath = (call.result as any)?.path;
    const requestedPath =
      typeof call.args?.path === 'string' ? call.args.path : '';
    const filename =
      path.basename(String(resultPath || requestedPath)) || 'pipeline';
    return {
      icon: <FileTypeBadge filename={filename} />,
      label: toolCallLabel(call, {
        done: `${isGenerate(call) ? 'Created' : 'Updated'} ${filename}`,
        error: `Failed ${isGenerate(call) ? 'creating' : 'updating'} ${filename}`,
        running: `${isGenerate(call) ? 'Creating' : 'Updating'} ${filename}`,
      }),
    };
  },
  renderArguments: (call) => (
    <Box>
      {isGenerate(call) ? 'Generate' : 'Update'} pipeline:{' '}
      {pipelinePath(call.args.path)}
    </Box>
  ),
  renderResult: (call) => {
    const result = call.result as any;
    if (result.success) {
      return (
        <Box>
          {result.created ? 'Created' : 'Updated'} {pipelinePath(result.path)} (
          {result.bytesWritten ?? 0} bytes)
          {renderPipelineDiagnostics(result.warnings)}
        </Box>
      );
    }
    if (result.error) {
      return (
        <Box sx={{ color: 'error.main' }}>
          {result.stale ? 'Pipeline changed since it was read. ' : ''}
          {String(result.error)}
          {renderPipelineDiagnostics(result.issues)}
        </Box>
      );
    }
    return undefined;
  },
  fileChange: pipelineFileChange,
};
