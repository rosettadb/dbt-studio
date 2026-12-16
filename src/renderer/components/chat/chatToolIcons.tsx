import React from 'react';
import TerminalIcon from '@mui/icons-material/Terminal';
import MenuBookOutlinedIcon from '@mui/icons-material/MenuBookOutlined';
import NotesIcon from '@mui/icons-material/Notes';
import DescriptionIcon from '@mui/icons-material/Description';
import FolderOpenIcon from '@mui/icons-material/FolderOpen';
import SettingsEthernetIcon from '@mui/icons-material/SettingsEthernet';
import CloudIcon from '@mui/icons-material/Cloud';
import BarChartIcon from '@mui/icons-material/BarChart';
import DashboardOutlinedIcon from '@mui/icons-material/DashboardOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import KeyOutlinedIcon from '@mui/icons-material/KeyOutlined';
import PsychologyOutlinedIcon from '@mui/icons-material/PsychologyOutlined';
import ExtensionIcon from '@mui/icons-material/Extension';
import { DatabaseCylinderIcon } from '../icon/DatabaseCylinderIcon';
import { PythonMonoIcon } from '../icon/PythonMonoIcon';
import { FileTypeBadge } from '../../utils/fileTypeIcon';

/**
 * What a tool call is about, for the icon of its line. One kind has one
 * icon in every chat, whoever owns the tool.
 */
export type ChatToolIconKind =
  | 'sql'
  | 'python'
  | 'shell'
  | 'markdown'
  | 'notebook'
  | 'file'
  | 'folder'
  | 'database'
  | 'connection'
  | 'cloud'
  | 'chart'
  | 'page'
  | 'package'
  | 'secret'
  | 'memory'
  | 'toolset';

const MUI_ICONS: Record<
  Exclude<ChatToolIconKind, 'sql'>,
  React.ComponentType<any>
> = {
  python: PythonMonoIcon,
  shell: TerminalIcon,
  markdown: NotesIcon,
  notebook: MenuBookOutlinedIcon,
  file: DescriptionIcon,
  folder: FolderOpenIcon,
  database: DatabaseCylinderIcon,
  connection: SettingsEthernetIcon,
  cloud: CloudIcon,
  chart: BarChartIcon,
  page: DashboardOutlinedIcon,
  package: Inventory2OutlinedIcon,
  secret: KeyOutlinedIcon,
  memory: PsychologyOutlinedIcon,
  toolset: ExtensionIcon,
};

/** The icon of a kind of tool call, in the size of a tool call's line. */
export const ChatToolIcon: React.FC<{ kind: ChatToolIconKind }> = ({
  kind,
}) => {
  // SQL shows as the badge `.sql` files have in the same lines.
  if (kind === 'sql') return <FileTypeBadge filename="query.sql" />;
  const Icon = MUI_ICONS[kind];
  return <Icon sx={{ fontSize: '1rem', color: 'text.secondary' }} />;
};
