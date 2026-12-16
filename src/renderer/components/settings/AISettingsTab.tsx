import React from 'react';
import {
  Box,
  Switch,
  Select,
  MenuItem,
  FormControl,
  TextField,
  CircularProgress,
  Tooltip,
  IconButton,
} from '@mui/material';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import ArticleIcon from '@mui/icons-material/Article';
import LanguageIcon from '@mui/icons-material/Language';
import PsychologyIcon from '@mui/icons-material/Psychology';
import PatchIcon from '@mui/icons-material/MergeType';
import StorageIcon from '@mui/icons-material/Storage';
import ChatBubbleOutline from '@mui/icons-material/ChatBubbleOutline';
import Tune from '@mui/icons-material/Tune';
import ScheduleOutlined from '@mui/icons-material/ScheduleOutlined';
import SettingsOutlined from '@mui/icons-material/SettingsOutlined';
import BuildOutlined from '@mui/icons-material/BuildOutlined';
import {
  useGetAISettings,
  useSaveAISettings,
  useGetAISettingsFilePath,
} from '../../controllers/aiSettings.controller';
import { useListAgentTools } from '../../controllers/agent.controller';
import type { AISettingsConfig } from '../../../types/backend';
import { SettingsRow, SettingsSection, SettingsStack } from './SettingsLayout';

// ─── Types ───────────────────────────────────────────────────────────────────

interface ToolItem {
  id: string;
  label: string;
  description: string;
  icon: React.ReactNode;
  planned?: boolean;
}

// ─── Tools ────────────────────────────────────────────────────────────────────
// Available = what Studio and the extensions registered (asked from the
//             main process, so a new toolset shows without a change here)
// Planned   = roadmap from Plan 28 (MCP, Skills, database, cloud)

// A tool that only reads, and one that changes something.
const toolIcon = (readOnly: boolean): React.ReactNode =>
  readOnly ? (
    <ArticleIcon sx={{ fontSize: 16 }} />
  ) : (
    <BuildOutlined sx={{ fontSize: 16 }} />
  );

const PLANNED_TOOLS: ToolItem[] = [
  // ── Planned — MCP Servers (Plan 28a, Wk 5-6) ──────────────────────────────
  {
    id: 'mcp_rosetta',
    label: 'mcp_rosetta',
    description:
      'Rosetta CLI MCP server — schema translation and connector operations',
    icon: <StorageIcon sx={{ fontSize: 16 }} />,
    planned: true,
  },
  {
    id: 'mcp_dbt',
    label: 'mcp_dbt',
    description:
      'dbt MCP server — project metadata, lineage, and manifest queries',
    icon: <StorageIcon sx={{ fontSize: 16 }} />,
    planned: true,
  },
  {
    id: 'mcp_duckdb',
    label: 'mcp_duckdb',
    description:
      'DuckDB MCP server — SQL queries against DuckLake and local databases',
    icon: <StorageIcon sx={{ fontSize: 16 }} />,
    planned: true,
  },

  // ── Planned — Skills (Plan 28b, Wk 6-7) ───────────────────────────────────
  {
    id: 'loadSkill',
    label: 'loadSkill',
    description:
      'Load a SKILL.md file and inject specialised instructions into the agent',
    icon: <PsychologyIcon sx={{ fontSize: 16 }} />,
    planned: true,
  },

  // ── Planned — Data & Cloud ─────────────────────────────────────────────────
  {
    id: 'sql_query',
    label: 'sql_query',
    description: 'Execute a read-only SQL query against a connected database',
    icon: <StorageIcon sx={{ fontSize: 16 }} />,
    planned: true,
  },
  {
    id: 'cloud_storage',
    label: 'cloud_storage',
    description: 'List and read files from S3, Azure Blob, or GCS buckets',
    icon: <LanguageIcon sx={{ fontSize: 16 }} />,
    planned: true,
  },
  {
    id: 'git_ops',
    label: 'git_ops',
    description: 'Stage, commit, diff, and push changes via git',
    icon: <PatchIcon sx={{ fontSize: 16 }} />,
    planned: true,
  },
];

// ─── Main component ───────────────────────────────────────────────────────────

export const AISettingsTab: React.FC = () => {
  const { data: saved, isLoading } = useGetAISettings();
  const { mutate: save } = useSaveAISettings();
  const { data: filePath } = useGetAISettingsFilePath();
  const { data: toolList } = useListAgentTools();
  const availableTools = React.useMemo<ToolItem[]>(
    () =>
      (toolList?.tools ?? []).map((tool) => ({
        id: tool.name,
        label: tool.name,
        description: tool.description,
        icon: toolIcon(tool.readOnly),
      })),
    [toolList],
  );

  // Derive local state from saved config (falls back to defaults while loading)
  const cfg = saved;

  const update = React.useCallback(
    (patch: Partial<Parameters<typeof save>[0]>) => {
      if (!cfg) return;
      save({ ...cfg, ...patch });
    },
    [cfg, save],
  );

  const updateChat = (key: keyof AISettingsConfig['chat'], value: boolean) => {
    if (!cfg) return;
    update({ chat: { ...cfg.chat, [key]: value } });
  };

  const updateConfig = (
    key: keyof AISettingsConfig['configuration'],
    value: boolean | string,
  ) => {
    if (!cfg) return;
    update({ configuration: { ...cfg.configuration, [key]: value } });
  };

  const updateAdvanced = (
    key: keyof AISettingsConfig['advanced'],
    value: number,
  ) => {
    if (!cfg) return;
    update({ advanced: { ...cfg.advanced, [key]: value } });
  };

  const toggleTool = (id: string) => {
    if (!cfg) return;
    // A tool is on unless it is saved as `false`.
    update({ tools: { ...cfg.tools, [id]: cfg.tools[id] === false } });
  };

  if (isLoading || !cfg) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
        <CircularProgress size={24} />
      </Box>
    );
  }

  const toolRow = (tool: ToolItem) => (
    <SettingsRow
      key={tool.id}
      label={
        <Box
          component="span"
          sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}
        >
          <Box
            component="span"
            sx={{ color: 'text.secondary', display: 'flex' }}
          >
            {tool.icon}
          </Box>
          {tool.label}
        </Box>
      }
      description={tool.description}
    >
      <Switch
        size="small"
        disabled={tool.planned}
        checked={!tool.planned && cfg.tools[tool.id] !== false}
        onChange={() => toggleTool(tool.id)}
      />
    </SettingsRow>
  );

  return (
    <SettingsStack>
      <SettingsSection title="Chat" icon={<ChatBubbleOutline />}>
        <SettingsRow
          label="Stream Responses"
          description="Display AI responses as they are generated in real time."
        >
          <Switch
            checked={cfg.chat.streamResponses}
            onChange={(e) => updateChat('streamResponses', e.target.checked)}
            size="small"
          />
        </SettingsRow>
        <SettingsRow
          label="Auto-Include File Context"
          description="Automatically include the active file as context when sending messages."
        >
          <Switch
            checked={cfg.chat.autoIncludeFileContext}
            onChange={(e) =>
              updateChat('autoIncludeFileContext', e.target.checked)
            }
            size="small"
          />
        </SettingsRow>
        <SettingsRow
          label="Show Token Count"
          description="Display estimated token usage for each conversation."
        >
          <Switch
            checked={cfg.chat.showTokenCount}
            onChange={(e) => updateChat('showTokenCount', e.target.checked)}
            size="small"
          />
        </SettingsRow>
        <SettingsRow
          label="Auto-Scroll to Latest"
          description="Automatically scroll to the latest message as responses stream in."
        >
          <Switch
            checked={cfg.chat.autoScrollToLatest}
            onChange={(e) => updateChat('autoScrollToLatest', e.target.checked)}
            size="small"
          />
        </SettingsRow>
      </SettingsSection>

      <SettingsSection
        title="Tools"
        icon={<Tune />}
        description="Tools available to the AI agent. Implemented tools are active now; planned tools are on the roadmap."
      >
        {availableTools.map(toolRow)}
      </SettingsSection>

      <SettingsSection title="Planned tools" icon={<ScheduleOutlined />}>
        {PLANNED_TOOLS.map(toolRow)}
      </SettingsSection>

      <SettingsSection title="Configuration" icon={<SettingsOutlined />}>
        <SettingsRow
          label="Allow AI in Background"
          description="Allow the AI agent to continue running when you switch conversations."
        >
          <Switch
            checked={cfg.configuration.allowAIInBackground}
            onChange={(e) =>
              updateConfig('allowAIInBackground', e.target.checked)
            }
            size="small"
          />
        </SettingsRow>
        <SettingsRow
          label="Auto Execution"
          description="Control whether the AI can auto-execute terminal commands."
        >
          <FormControl size="small" sx={{ minWidth: 140 }}>
            <Select
              value={cfg.configuration.autoExecution}
              onChange={(e) => updateConfig('autoExecution', e.target.value)}
              sx={{ fontSize: 13 }}
            >
              <MenuItem value="disabled">Disabled</MenuItem>
              <MenuItem value="allowlist">Allowlist</MenuItem>
              <MenuItem value="auto">Auto</MenuItem>
              <MenuItem value="turbo">Turbo</MenuItem>
            </Select>
          </FormControl>
        </SettingsRow>
        <SettingsRow
          label="Auto-Continue"
          description="Automatically continue the AI response when it reaches its per-response limit."
        >
          <Switch
            checked={cfg.configuration.autoContinue}
            onChange={(e) => updateConfig('autoContinue', e.target.checked)}
            size="small"
          />
        </SettingsRow>
        <SettingsRow
          label="Auto-Generate Memories"
          description="Autonomously generate memories to remember important context across sessions."
        >
          <Switch
            checked={cfg.configuration.autoGenerateMemories}
            onChange={(e) =>
              updateConfig('autoGenerateMemories', e.target.checked)
            }
            size="small"
          />
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title="Advanced" icon={<BuildOutlined />}>
        <SettingsRow
          label="Max Workspace File Count"
          description="Maximum number of files the AI will index for workspace context. Set 0 for unlimited."
        >
          <TextField
            size="small"
            value={cfg.advanced.maxWorkspaceFileCount}
            onChange={(e) =>
              updateAdvanced('maxWorkspaceFileCount', Number(e.target.value))
            }
            sx={{ width: 100 }}
            inputProps={{ inputMode: 'numeric' }}
          />
        </SettingsRow>
        {filePath && (
          <SettingsRow label="Config file" description={filePath}>
            <Tooltip title="Open config file in editor">
              <IconButton
                size="small"
                onClick={() =>
                  window.electron.ipcRenderer.invoke(
                    'utils:open-path',
                    filePath,
                  )
                }
              >
                <OpenInNewIcon sx={{ fontSize: 16 }} />
              </IconButton>
            </Tooltip>
          </SettingsRow>
        )}
      </SettingsSection>
    </SettingsStack>
  );
};
