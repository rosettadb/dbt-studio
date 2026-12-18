import React from 'react';
import { Box } from '@mui/material';
import FolderOpenIcon from '@mui/icons-material/FolderOpen';
import DescriptionIcon from '@mui/icons-material/Description';
import ExtensionIcon from '@mui/icons-material/Extension';
import CloudIcon from '@mui/icons-material/Cloud';
import SettingsEthernetIcon from '@mui/icons-material/SettingsEthernet';
import SearchIcon from '@mui/icons-material/Search';
import StorageIcon from '@mui/icons-material/Storage';
import AccountTreeIcon from '@mui/icons-material/AccountTree';
import LibraryBooksIcon from '@mui/icons-material/LibraryBooks';
import ViewSidebarOutlinedIcon from '@mui/icons-material/ViewSidebarOutlined';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ReactComponent as ProvidersIcon } from '../../../assets/icons/lucide/bot.svg';
import { ReactComponent as SettingsIcon } from '../../../assets/icons/lucide/settings-2.svg';
import { ReactComponent as MCPServersIcon } from '../../../assets/icons/lucide/network.svg';
import { ReactComponent as SkillsIcon } from '../../../assets/icons/lucide/blocks.svg';
import { ReactComponent as MemoriesIcon } from '../../../assets/icons/lucide/brain-circuit.svg';
import { path } from '../../../lib/path';
import {
  ChatToolCode,
  ChatToolDuration,
  fileReadToolDisplay,
  fileWriteToolDisplay,
  toolCallLabel,
} from '../toolCallDisplay';
import { ChatToolIcon } from '../chatToolIcons';
import { CHAT_PREVIEW_PANEL_ID, ChatPreviewPanel } from '../chatPreviewPanel';
import { QueryResultWidget } from '../queryResultWidget';
import { SqlQueryToolWidget } from '../sqlQueryToolWidget';
import { STUDIO_CHAT_SCOPE } from '../../../../types/agentEvents';
import {
  chatHeaderMenuItems,
  chatScopes,
  chatSidePanels,
  chatToolCallRenderers,
  chatToolWidgets,
} from './registry';
import type {
  ChatHeaderMenuItem,
  ChatScope,
  ChatSidePanel,
  ChatToolCallRenderer,
  ChatToolWidget,
} from './types';

/**
 * What Studio itself adds to the chat, through the same registries the
 * extensions use: the entries of the header menu, how the calls of
 * Studio's own tools show (files, SQL, connections, cloud storage, skills),
 * and the full-window chat (scope `studio`) with the widgets of Studio's
 * own tools. The tools of an extension are shown by that extension.
 */

/** Route of a tab of the AI settings page. */
export const aiSettingsPath = (tab: string): string =>
  `/app/settings/ai-providers?tab=${encodeURIComponent(tab)}`;

const settingsMenuItem = (
  id: string,
  order: number,
  label: string,
  tab: string,
  icon: React.ComponentType<any>,
  dividerBefore?: boolean,
): ChatHeaderMenuItem => ({
  id,
  order,
  label,
  icon,
  dividerBefore,
  onSelect: ({ navigate }) => navigate(aiSettingsPath(tab)),
});

const headerMenuItems: ChatHeaderMenuItem[] = [
  settingsMenuItem(
    'studio.ai-providers',
    100,
    'AI Providers',
    'Providers',
    ProvidersIcon,
  ),
  settingsMenuItem(
    'studio.ai-settings',
    200,
    'AI Settings',
    'Settings',
    SettingsIcon,
  ),
  settingsMenuItem(
    'studio.mcp-servers',
    300,
    'MCP Servers',
    'MCP Servers',
    MCPServersIcon,
  ),
  settingsMenuItem('studio.skills', 400, 'Skills', 'Skills', SkillsIcon),
  settingsMenuItem(
    'studio.memories',
    500,
    'Edit Memories',
    'Agent Memory',
    MemoriesIcon,
    true,
  ),
];

const iconSx = { color: 'text.secondary' } as const;

/** Toolset ids start with who owns the set; these say nothing to a user. */
const TOOLSET_ID_PREFIXES = ['studio', 'mcp'];

/**
 * A name for a toolset from its id, for conversations whose `useTools`
 * calls came back without titles: `notebooks.cells` is "Notebooks",
 * `studio.cloud` is "Cloud".
 */
const toolsetNameOfId = (id: string): string => {
  const [owner, ...rest] = id.split('.');
  const words = (
    TOOLSET_ID_PREFIXES.includes(owner) && rest.length > 0
      ? rest.join(' ')
      : owner
  ).replace(/[-_]+/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/**
 * What the toolsets of a `useTools` call are called: the titles the call
 * came back with, or names made from the ids. `asked` gives every set the
 * call named, also the ones there are none of.
 */
const toolsetNamesOf = (
  call: { args: Record<string, unknown>; result?: unknown },
  asked = false,
): string[] => {
  const switchedOn = (call.result as any)?.switchedOn;
  if (!asked && Array.isArray(switchedOn)) {
    return switchedOn.map((toolset: any) =>
      String(toolset?.title || toolsetNameOfId(String(toolset?.id ?? ''))),
    );
  }
  const ids = Array.isArray(call.args.toolsets) ? call.args.toolsets : [];
  const titles = new Map<string, string>(
    Array.isArray(switchedOn)
      ? switchedOn
          .filter((toolset: any) => toolset?.title)
          .map((toolset: any) => [String(toolset.id), String(toolset.title)])
      : [],
  );
  return ids.map((id) => titles.get(String(id)) ?? toolsetNameOfId(String(id)));
};
const listSx = { mt: 0.5, mb: 0, pl: 2, maxHeight: 150, overflowY: 'auto' };

// `kind` is left out where the "Exploring" group of older conversations
// listed the tool (queries and connection tests included).
const toolCallRenderers: ChatToolCallRenderer[] = [
  { id: 'studio.read-file', tools: ['readFile'], ...fileReadToolDisplay },
  { id: 'studio.write-file', tools: ['writeFile'], ...fileWriteToolDisplay },
  {
    id: 'studio.list-directory',
    tools: ['listDirectory'],
    summary: (call) => ({
      icon: <FolderOpenIcon fontSize="small" sx={iconSx} />,
      label: `Listed ${(call.args.directory || call.args.path || '') as string}`,
    }),
    renderArguments: (call) => (
      <Box>
        Directory: {call.args.dirPath as string}
        {call.args.recursive ? ' (recursive)' : null}
      </Box>
    ),
    renderResult: (call) => {
      const result = call.result as any;
      if (!(result.entries && Array.isArray(result.entries))) return undefined;
      return (
        <Box>
          Found {result.count || result.entries.length} items in{' '}
          <b>{result.directory}</b>:
          <Box component="ul" sx={{ ...listSx, maxHeight: 200 }}>
            {result.entries.map((entry: any, idx: number) => (
              // eslint-disable-next-line react/no-array-index-key
              <li key={idx}>
                {entry.type === 'directory' ? '📁 ' : '📄 '}
                {path.basename(entry.path) || entry.path}
              </li>
            ))}
          </Box>
        </Box>
      );
    },
  },
  {
    id: 'studio.path-exists',
    tools: ['pathExists'],
    summary: () => ({
      icon: <SearchIcon fontSize="small" sx={iconSx} />,
      label: 'Checked path',
    }),
    renderArguments: (call) => (
      <Box>Path: {(call.args.path || call.args.filePath) as string}</Box>
    ),
    renderResult: (call) => (
      <Box>
        {(call.result as any).exists
          ? '✅ Path exists'
          : '❌ Path does not exist'}
      </Box>
    ),
  },
  {
    id: 'studio.schema-extract',
    tools: ['studio_ducklake_schema_extract', 'studio_sql_schema_extract'],
    summary: (call) => ({
      icon: <ChatToolIcon kind="database" />,
      label: toolCallLabel(call, {
        done: 'Analyzed database schema',
        error: 'Failed database schema analysis',
        running: 'Analyzing database schema',
      }),
    }),
    renderResult: (call) => {
      const result = call.result as any;
      if (result.data?.schemaCount === undefined) return undefined;
      return (
        <Box>
          Successfully analyzed <b>{result.data.schemaCount}</b> schemas and{' '}
          <b>{result.data.tableCount}</b> tables.
          <ChatToolDuration
            verb="Completed"
            durationMs={result.meta?.duration}
          />
        </Box>
      );
    },
  },
  {
    id: 'studio.sql-query',
    tools: ['studio_ducklake_query', 'studio_sql_query'],
    kind: 'run',
    summary: (call) => ({
      icon: <ChatToolIcon kind="sql" />,
      label: toolCallLabel(call, {
        done: 'Executed SQL query',
        error: 'Failed SQL query',
        running: 'Executing SQL query',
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
      if (!result.message) return undefined;
      return (
        <Box>
          {result.message}
          <ChatToolDuration
            verb="Executed"
            durationMs={result.meta?.duration}
          />
        </Box>
      );
    },
  },
  {
    id: 'studio.load-skill',
    tools: ['loadSkill'],
    summary: (call) => ({
      icon: <ExtensionIcon sx={{ fontSize: '0.9rem', ...iconSx }} />,
      label: toolCallLabel(call, {
        done: `Loaded skill: ${call.args.name}`,
        error: `Failed loading skill: ${call.args.name}`,
        running: `Loading skill: ${call.args.name}`,
      }),
    }),
    renderArguments: (call) => (
      <Box>
        Skill: <b>{call.args.name as string}</b>
      </Box>
    ),
    renderResult: (call) => {
      const result = call.result as any;
      if (result.content) {
        return (
          <Box>
            <Box sx={{ mb: 1, fontSize: '0.85rem', opacity: 0.9 }}>
              ✅ Skill{' '}
              <b>
                {result.skillDirectory
                  ? path.basename(result.skillDirectory)
                  : ''}
              </b>{' '}
              loaded successfully.
            </Box>
            <Box
              sx={{
                '& pre': {
                  m: 0,
                  p: 1,
                  borderRadius: 1,
                  bgcolor: 'background.default',
                  overflowX: 'auto',
                  maxHeight: 250,
                  fontSize: '0.8rem',
                },
              }}
            >
              <Markdown remarkPlugins={[remarkGfm]}>{result.content}</Markdown>
            </Box>
          </Box>
        );
      }
      if (result.error) {
        return <Box sx={{ color: 'error.main' }}>{result.error}</Box>;
      }
      return undefined;
    },
  },
  {
    id: 'studio.read-skill-file',
    tools: ['readSkillFile'],
    summary: (call) => ({
      icon: <ExtensionIcon sx={{ fontSize: '0.9rem', ...iconSx }} />,
      label: toolCallLabel(call, {
        done: `Read ${call.args.path} of skill ${call.args.name}`,
        error: `Failed reading ${call.args.path} of skill ${call.args.name}`,
        running: `Reading ${call.args.path} of skill ${call.args.name}`,
      }),
    }),
    // The text of the file is for the assistant, not for the row.
    hideRawResult: true,
    renderResult: (call) => {
      const result = call.result as any;
      if (result?.error) {
        return <Box sx={{ color: 'error.main' }}>{result.error}</Box>;
      }
      return <Box>{String(result?.content ?? '').length} characters</Box>;
    },
  },
  {
    id: 'studio.read-attachment',
    tools: ['readAttachment'],
    summary: (call) => ({
      icon: <DescriptionIcon fontSize="small" sx={iconSx} />,
      label: toolCallLabel(call, {
        done: `Read more of ${call.args.name}`,
        error: `Failed reading ${call.args.name}`,
        running: `Reading more of ${call.args.name}`,
      }),
    }),
    hideRawResult: true,
    renderResult: (call) => {
      const result = call.result as any;
      if (result?.error) {
        return <Box sx={{ color: 'error.main' }}>{result.error}</Box>;
      }
      const start = Number(result?.offset ?? 0);
      const end = start + String(result?.text ?? '').length;
      return (
        <Box>
          Characters {start} to {end} of {result?.totalCharacters}
        </Box>
      );
    },
  },
  {
    id: 'studio.sql-results',
    tools: ['studio_sql_get_query_results', 'studio_sql_get_agent_run_result'],
    kind: 'read',
    summary: (call) => ({
      icon: <ChatToolIcon kind="sql" />,
      label: toolCallLabel(call, {
        done: 'Read query results',
        error: 'Failed reading query results',
        running: 'Reading query results',
      }),
    }),
  },
  {
    id: 'studio.keystore-placeholder',
    tools: ['studio_keystore_register_placeholder'],
    kind: 'write',
    summary: (call) => {
      const name = String(call.args.name ?? '');
      return {
        icon: <ChatToolIcon kind="secret" />,
        label: toolCallLabel(call, {
          done: `Added keystore placeholder ${name}`,
          error: `Failed adding keystore placeholder ${name}`,
          running: `Adding keystore placeholder ${name}`,
        }),
      };
    },
  },
  {
    id: 'studio.memory-read',
    tools: ['wiki_search', 'wiki_read', 'wiki_status'],
    kind: 'read',
    summary: (call) => {
      if (call.toolName === 'wiki_search') {
        return {
          icon: <ChatToolIcon kind="memory" />,
          label: toolCallLabel(call, {
            done: `Searched memory for "${String(call.args.query ?? '')}"`,
            error: 'Failed searching memory',
            running: 'Searching memory',
          }),
        };
      }
      const checking = call.toolName === 'wiki_status';
      return {
        icon: <ChatToolIcon kind="memory" />,
        label: toolCallLabel(
          call,
          checking
            ? {
                done: 'Checked memory',
                error: 'Failed checking memory',
                running: 'Checking memory',
              }
            : {
                done: 'Read memory page',
                error: 'Failed reading memory page',
                running: 'Reading memory page',
              },
        ),
      };
    },
  },
  {
    id: 'studio.memory-write',
    tools: ['wiki_update', 'wiki_archive'],
    kind: 'write',
    summary: (call) => {
      const archiving = call.toolName === 'wiki_archive';
      return {
        icon: <ChatToolIcon kind="memory" />,
        label: toolCallLabel(
          call,
          archiving
            ? {
                done: 'Archived memory page',
                error: 'Failed archiving memory page',
                running: 'Archiving memory page',
              }
            : {
                done: 'Updated memory',
                error: 'Failed updating memory',
                running: 'Updating memory',
              },
        ),
      };
    },
  },
  {
    id: 'studio.use-tools',
    tools: ['useTools'],
    summary: (call) => {
      const names = toolsetNamesOf(call).join(', ');
      return {
        icon: <ChatToolIcon kind="toolset" />,
        label: toolCallLabel(call, {
          done: names ? `Using ${names}` : 'Found no tools to use',
          error: 'Failed getting tools ready',
          running: names ? `Getting ${names} ready` : 'Getting tools ready',
        }),
      };
    },
    renderArguments: (call) => (
      <Box>Asked for: {toolsetNamesOf(call, true).join(', ')}</Box>
    ),
    renderResult: (call) => {
      const switchedOn = (call.result as any)?.switchedOn;
      if (!Array.isArray(switchedOn)) return undefined;
      const count = switchedOn.reduce(
        (total: number, toolset: any) =>
          total + (Array.isArray(toolset?.tools) ? toolset.tools.length : 0),
        0,
      );
      return (
        <Box>
          {count} more tool(s) can be used from now on in this conversation.
        </Box>
      );
    },
  },
  {
    id: 'studio.projects-list',
    tools: ['studio_projects_list'],
    summary: (call) => ({
      icon: <FolderOpenIcon fontSize="small" sx={iconSx} />,
      label: toolCallLabel(call, {
        done: 'Listed projects',
        error: 'Failed listing projects',
        running: 'Listing projects',
      }),
    }),
    renderArguments: () => <Box>Listing the projects of Studio</Box>,
    renderResult: (call) => {
      const projects = (call.result as any)?.data?.projects;
      if (!Array.isArray(projects)) return undefined;
      return (
        <Box>
          Found {projects.length} project(s):
          <Box component="ul" sx={listSx}>
            {projects.map((project: any) => (
              <li key={project.id}>
                {project.name} ({project.type})
                {project.selected ? ' — selected' : ''}
              </li>
            ))}
          </Box>
        </Box>
      );
    },
  },
  {
    id: 'studio.projects-change',
    tools: ['studio_projects_create', 'studio_projects_select'],
    kind: 'write',
    summary: (call) => {
      const creating = call.toolName === 'studio_projects_create';
      const name =
        ((call.result as any)?.data?.project?.name as string | undefined) ??
        (call.args.name as string | undefined) ??
        '';
      return {
        icon: <FolderOpenIcon fontSize="small" sx={iconSx} />,
        label: toolCallLabel(
          call,
          creating
            ? {
                done: `Created project ${name}`,
                error: `Failed creating project ${name}`,
                running: `Creating project ${name}`,
              }
            : {
                done: `Selected project ${name}`,
                error: 'Failed selecting project',
                running: 'Selecting project',
              },
        ),
      };
    },
    renderResult: (call) => {
      const project = (call.result as any)?.data?.project;
      if (!project) return undefined;
      return (
        <Box>
          {project.name} ({project.type}) at {project.path}
          {project.selected ? ' — selected' : ''}
        </Box>
      );
    },
  },
  {
    id: 'studio.connections-list',
    tools: ['studio_connections_list'],
    summary: (call) => ({
      icon: <SettingsEthernetIcon fontSize="small" sx={iconSx} />,
      label: toolCallLabel(call, {
        done: 'Listed connections',
        error: 'Failed listing connections',
        running: 'Listing connections',
      }),
    }),
    renderArguments: () => <Box>Listing available connections</Box>,
    renderResult: (call) => {
      const result = call.result as any;
      if (!(result.connections && Array.isArray(result.connections))) {
        return undefined;
      }
      return (
        <Box>
          Found {result.connections.length} connection(s):
          <Box component="ul" sx={listSx}>
            {result.connections.map((c: any, i: number) => (
              // eslint-disable-next-line react/no-array-index-key
              <li key={i}>{c.name || c.id}</li>
            ))}
          </Box>
        </Box>
      );
    },
  },
  {
    id: 'studio.connection-test',
    tools: ['studio_connections_test', 'studio_cloud_connection_test'],
    summary: (call) => ({
      icon: <SettingsEthernetIcon fontSize="small" sx={iconSx} />,
      label: toolCallLabel(call, {
        done: 'Tested connection',
        error: 'Failed connection test',
        running: 'Testing connection',
      }),
    }),
    renderArguments: (call) => (
      <Box>
        Connection ID: {(call.args.connectionId || call.args.id) as string}
      </Box>
    ),
    renderResult: (call) => {
      const result = call.result as any;
      return (
        <Box>
          {result.success || result.ok
            ? '✅ Connection successful'
            : `❌ Connection failed: ${result.error || result.message}`}
        </Box>
      );
    },
  },
  {
    id: 'studio.cloud-list-objects',
    tools: ['studio_cloud_list_objects'],
    summary: (call) => ({
      icon: <CloudIcon fontSize="small" sx={iconSx} />,
      label: toolCallLabel(call, {
        done: 'Listed cloud objects',
        error: 'Failed listing cloud objects',
        running: 'Listing cloud objects',
      }),
    }),
    renderArguments: (call) => (
      <Box>
        Bucket: {(call.args.bucket || call.args.path) as string}
        {call.args.prefix ? ` / prefix: ${call.args.prefix}` : null}
      </Box>
    ),
    renderResult: (call) => {
      const result = call.result as any;
      if (!(result.objects && Array.isArray(result.objects))) return undefined;
      return (
        <Box>
          Found {result.objects.length} object(s):
          <Box component="ul" sx={listSx}>
            {result.objects.map((o: any, i: number) => (
              // eslint-disable-next-line react/no-array-index-key
              <li key={i}>{o.key || o.name || o}</li>
            ))}
          </Box>
        </Box>
      );
    },
  },
  {
    id: 'studio.cloud-preview-data',
    tools: ['studio_cloud_preview_data'],
    summary: (call) => ({
      icon: <CloudIcon fontSize="small" sx={iconSx} />,
      label: toolCallLabel(call, {
        done: 'Previewed cloud data',
        error: 'Failed cloud data preview',
        running: 'Previewing cloud data',
      }),
    }),
    renderArguments: (call) => (
      <Box>Previewing: {(call.args.path || call.args.objectKey) as string}</Box>
    ),
    renderResult: (call) => {
      const result = call.result as any;
      if (!(result.rows && Array.isArray(result.rows))) return undefined;
      return <Box>Previewed {result.rows.length} rows of data.</Box>;
    },
  },
];

/** The full-window chat: Studio's own, and usable without anything open. */
const studioChatScope: ChatScope = {
  id: STUDIO_CHAT_SCOPE,
  badge: {
    label: 'Studio',
    color: 'primary.main',
    tooltip: ({ projectPath }) =>
      projectPath
        ? 'Everything in Studio: connections, SQL, notebooks, Analytics pages and the selected project'
        : 'Everything in Studio: connections, SQL, notebooks and Analytics pages (no project is selected)',
  },
  disabledReason: () => null,
  emptyState: {
    title: 'What do you want to do?',
    subtitle: 'Ask for anything in Studio. Results show up here as you go.',
    bullets: [
      {
        text: 'What’s in my database?',
        prompt:
          'Show me the tables in my connection: how many rows each has, what they hold, and how they connect. One summary only.',
        icon: StorageIcon,
      },
      {
        text: 'Explain my projects',
        prompt:
          'Give me one table of my projects with their type and connection name, no IDs. Then explain the project you’re working on: what it does, how its parts fit together, and what could be better. Don’t switch projects.',
        icon: AccountTreeIcon,
      },
      {
        text: 'Make a notebook from my data',
        prompt:
          'Make a new notebook that explores my data using SQL cells: row counts, a few rows of each table, and one query that joins them. Run every cell.',
        icon: LibraryBooksIcon,
      },
    ],
  },
};

/**
 * In the full-window chat a query shows as a card under its call (the
 * statement, Run, its rows) and the rows a result tool read show as a
 * table; next to a screen its own editor and result pane show them.
 */
const toolWidgets: ChatToolWidget[] = [
  {
    id: 'studio.sql-query',
    tools: ['studio_sql_query', 'studio_ducklake_query'],
    when: ({ scope }) => scope === STUDIO_CHAT_SCOPE,
    Component: SqlQueryToolWidget,
  },
  {
    id: 'studio.query-result',
    tools: ['studio_sql_get_agent_run_result', 'studio_sql_get_query_results'],
    when: ({ scope }) => scope === STUDIO_CHAT_SCOPE,
    Component: QueryResultWidget,
  },
];

/**
 * The preview panel of the full-window chat: where a card of the
 * conversation shows its result when the user moves it out of the
 * conversation ("Show the result in the side panel").
 */
const previewSidePanel: ChatSidePanel = {
  id: CHAT_PREVIEW_PANEL_ID,
  order: 100,
  title: 'Preview',
  icon: ViewSidebarOutlinedIcon,
  when: ({ scope }) => scope === STUDIO_CHAT_SCOPE,
  Component: ChatPreviewPanel,
};

chatScopes.add(studioChatScope);
chatSidePanels.add(previewSidePanel);
toolWidgets.forEach((widget) => chatToolWidgets.add(widget));
headerMenuItems.forEach((item) => chatHeaderMenuItems.add(item));
// The items of the left sidebar Studio's own tools work in.
const NAVIGATION_ITEM_OF_RENDERER: Record<string, string> = {
  'studio.read-file': 'project',
  'studio.write-file': 'project',
  'studio.list-directory': 'project',
  'studio.path-exists': 'project',
  'studio.projects-change': 'project',
  'studio.schema-extract': 'sql',
  'studio.sql-query': 'sql',
  'studio.sql-results': 'sql',
  'studio.connections-list': 'connections',
  'studio.connection-test': 'connections',
  'studio.cloud-list-objects': 'cloud-explorer',
  'studio.cloud-preview-data': 'cloud-explorer',
};
toolCallRenderers.forEach((renderer) =>
  chatToolCallRenderers.add({
    ...renderer,
    navigationItemId: NAVIGATION_ITEM_OF_RENDERER[renderer.id],
  }),
);
