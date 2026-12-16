import React from 'react';
import { useQuery } from 'react-query';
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
import { projectsServices } from '../../../extensionApi/studio/services';
import { LineageView } from './lineage/LineageView';

/**
 * The card of a dbt model in the full-window chat (scope `studio`), under
 * the calls that read or wrote a model: which model it is, its lineage in
 * the side panel (the graph, the depth, the details and columns of a
 * model, as the LINEAGE panel of the project screen has them), and the way
 * to the file in the project screen.
 */

const STUDIO_SCOPE = 'studio';

/**
 * The model file a finished call read or wrote, or undefined. The dbt
 * tools answer a failure with `{ error }` and no `success: false`, which
 * the chat does not take for a failed call: the card asks for the success.
 */
export const modelFileOfCall = (call: ChatToolCall): string | undefined => {
  const result = call.result as Record<string, unknown> | undefined;
  if (!result || result.success !== true) return undefined;
  const filePath = result.filePath ?? call.args.filePath;
  return typeof filePath === 'string' && /\.sql$/iu.test(filePath)
    ? filePath
    : undefined;
};

/** The path of a file as the project names it. */
const inProject = (filePath: string, projectPath?: string): string => {
  if (!projectPath || !filePath.startsWith(projectPath)) return filePath;
  return filePath.slice(projectPath.length).replace(/^[\\/]+/u, '');
};

/**
 * The id of the conversation's project as Studio stores it. The chat names
 * the project by its folder (and by a number); the lineage of a model is
 * asked for by the stored id. Null when Studio has no project there.
 */
const useProjectIdOf = (projectPath: string | undefined, enabled: boolean) =>
  useQuery(
    ['dbt.chat.projectId', projectPath],
    async () =>
      (await projectsServices.getProjects()).find(
        (project) => project.path === projectPath,
      )?.id ?? null,
    { enabled: enabled && Boolean(projectPath), staleTime: 60_000 },
  );

const ModelCard: React.FC<ChatToolWidgetProps> = ({ call, projectPath }) => {
  const filePath = React.useMemo(() => modelFileOfCall(call), [call]);
  const preview = useChatPreview(call.id);
  const openFileInIde = useOpenFileInIde(projectPath);
  // Asked only once the card is in the panel: the lineage is shown there.
  const { data: projectId, isLoading } = useProjectIdOf(
    projectPath,
    Boolean(filePath) && preview.isShown,
  );
  if (!filePath) return null;

  const name = inProject(filePath, projectPath);
  const open = () => openFileInIde(filePath);

  const actions: ChatCodeCardAction[] = [
    ...(preview.available && projectPath
      ? [
          {
            id: 'side-panel',
            label: preview.isShown
              ? 'Close in the side panel'
              : 'Show the lineage in the side panel',
            icon: <ViewSidebarOutlinedIcon />,
            active: preview.isShown,
            onClick: preview.toggle,
          },
        ]
      : []),
    {
      id: 'open-in-ide',
      label: 'Open in IDE',
      icon: <OpenInNewIcon />,
      onClick: open,
    },
  ];

  const inPanel = (
    <Box
      data-testid="dbt-chat-lineage"
      sx={{
        height: '100%',
        minHeight: 480,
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
          {`Lineage · ${name}`}
        </Typography>
        <Button size="small" startIcon={<OpenInNewIcon />} onClick={open}>
          Open in IDE
        </Button>
      </Box>
      {projectId ? (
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
          <LineageView stacked projectId={projectId} filePath={filePath} />
        </Box>
      ) : (
        <Typography variant="caption" color="text.secondary" role="status">
          {isLoading
            ? 'Loading…'
            : 'The project of this conversation is not in Studio any more.'}
        </Typography>
      )}
    </Box>
  );

  return (
    <ChatCodeCard
      icon={<AccountTreeOutlinedIcon sx={{ fontSize: 14 }} />}
      title="dbt model"
      subtitle={name}
      actions={actions}
    >
      {preview.place(null, inPanel)}
      {preview.isShown && (
        <Box sx={{ p: 1 }}>
          <Typography variant="caption" color="text.secondary" role="status">
            The lineage is in the side panel.
          </Typography>
        </Box>
      )}
    </ChatCodeCard>
  );
};

/** The card of a model, under the calls that read or wrote one. */
export const dbtModelChatWidget: ChatToolWidget = {
  id: 'dbt.model-card',
  tools: ['readDbtModel', 'writeDbtModel'],
  when: ({ scope }) => scope === STUDIO_SCOPE,
  Component: ModelCard,
};
