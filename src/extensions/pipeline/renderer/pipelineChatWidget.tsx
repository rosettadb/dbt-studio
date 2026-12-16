import React from 'react';
import { Box, Button, Typography } from '@mui/material';
import AccountTreeOutlinedIcon from '@mui/icons-material/AccountTreeOutlined';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import ViewSidebarOutlinedIcon from '@mui/icons-material/ViewSidebarOutlined';
import type {
  ChatToolCall,
  ChatToolWidget,
  ChatToolWidgetProps,
} from '../../../extensionApi/renderer';
import {
  ChatCodeCard,
  useChatPreview,
  useOpenFileInIde,
  type ChatCodeCardAction,
} from '../../../extensionApi/studio/chatWidgets';
import { PipelineView } from './PipelineView';
import { resolveProjectMutationPath } from './pipelineToolResults';

/**
 * The card of a pipeline in the full-window chat (scope `studio`), under
 * the calls that read or wrote a pipeline file: which pipeline it is, its
 * graph in the side panel, and the way to the file in the project screen.
 *
 * The graph is the pipeline as the call had it (what the assistant read,
 * or what it wrote), drawn read-only: a pipeline is changed and run in the
 * project screen. The card never shows the YAML itself, like the rows of
 * the pipeline tools.
 */

const STUDIO_SCOPE = 'studio';

const WRITE_TOOLS = ['studio_pipeline_generate', 'studio_pipeline_update'];

/** The pipeline a finished call read or wrote, or null. */
export const pipelineOfCall = (
  call: ChatToolCall,
): { relativePath: string; content: string; written: boolean } | null => {
  const result = call.result as Record<string, unknown> | undefined;
  if (!result || result.success !== true) return null;
  const written = WRITE_TOOLS.includes(call.toolName);
  // A read comes back with the YAML; a write was given it.
  const content = written ? call.args.content : result.content;
  const relativePath = result.path ?? call.args.path;
  if (typeof content !== 'string' || typeof relativePath !== 'string') {
    return null;
  }
  return { relativePath, content, written };
};

const PipelineCard: React.FC<ChatToolWidgetProps> = ({ call, projectPath }) => {
  const pipeline = React.useMemo(() => pipelineOfCall(call), [call]);
  const preview = useChatPreview(call.id);
  const openFileInIde = useOpenFileInIde(projectPath);
  if (!pipeline) return null;

  const filePath = projectPath
    ? resolveProjectMutationPath(projectPath, pipeline.relativePath)
    : null;
  const open = filePath ? () => openFileInIde(filePath) : undefined;

  const actions: ChatCodeCardAction[] = [
    ...(preview.available
      ? [
          {
            id: 'side-panel',
            label: preview.isShown
              ? 'Close in the side panel'
              : 'Open in the side panel',
            icon: <ViewSidebarOutlinedIcon />,
            active: preview.isShown,
            onClick: preview.toggle,
          },
        ]
      : []),
    ...(open
      ? [
          {
            id: 'open-in-ide',
            label: 'Open in IDE',
            icon: <OpenInNewIcon />,
            onClick: open,
          },
        ]
      : []),
  ];

  const inPanel = (
    <Box
      data-testid="pipeline-chat-graph"
      sx={{
        height: '100%',
        minHeight: 420,
        display: 'flex',
        flexDirection: 'column',
        gap: 1,
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Typography
          variant="caption"
          color="text.secondary"
          noWrap
          sx={{ flex: 1, minWidth: 0 }}
        >
          {pipeline.written
            ? `${pipeline.relativePath} · as the assistant wrote it`
            : `${pipeline.relativePath} · as the assistant read it`}
        </Typography>
        {open && (
          <Button size="small" startIcon={<OpenInNewIcon />} onClick={open}>
            Open in IDE
          </Button>
        )}
      </Box>
      <Box
        sx={{
          flex: 1,
          minHeight: 0,
          border: '1px solid',
          borderColor: 'divider',
          borderRadius: 1,
          overflow: 'hidden',
        }}
      >
        <PipelineView content={pipeline.content} />
      </Box>
    </Box>
  );

  return (
    <ChatCodeCard
      icon={<AccountTreeOutlinedIcon sx={{ fontSize: 14 }} />}
      title="Pipeline"
      subtitle={pipeline.relativePath}
      actions={actions}
    >
      {preview.place(null, inPanel)}
      {preview.isShown && (
        <Box sx={{ p: 1 }}>
          <Typography variant="caption" color="text.secondary" role="status">
            The pipeline is in the side panel.
          </Typography>
        </Box>
      )}
    </ChatCodeCard>
  );
};

/** The card of a pipeline, under the calls that read or wrote one. */
export const pipelineChatWidget: ChatToolWidget = {
  id: 'pipeline.graph-card',
  tools: ['studio_pipeline_read', ...WRITE_TOOLS],
  when: ({ scope }) => scope === STUDIO_SCOPE,
  Component: PipelineCard,
};
