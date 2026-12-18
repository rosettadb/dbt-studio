import AutoStoriesIcon from '@mui/icons-material/AutoStories';
import type {
  DashboardCard,
  NavigationItem,
} from '../../../extensionApi/renderer';
import { NotebooksIcon } from '../../../extensionApi/studio/sidebarIcons';
import {
  openRequestToSearch,
  useNotebookAgentWork,
} from './agentNotebookWork';

/** Route of the Notebooks screen. */
export const NOTEBOOKS_SCREEN_PATH = '/app/notebooks';

// Where the sidebar entry goes: the notebook the assistant last worked on,
// at that cell, until the user opened it; else the screen as it was left.
const useNotebooksTargetPath = (): string => {
  const work = useNotebookAgentWork();
  return work
    ? `${NOTEBOOKS_SCREEN_PATH}?${openRequestToSearch(work)}`
    : NOTEBOOKS_SCREEN_PATH;
};

// The Notebooks entry in the sidebar: fourth, between the SQL Editor (300)
// and Object Explorer (500).
export const notebooksNavigationItem: NavigationItem = {
  id: 'notebooks',
  path: NOTEBOOKS_SCREEN_PATH,
  label: 'Notebooks',
  description: 'Explore data in SQL and Python notebooks',
  icon: NotebooksIcon,
  testId: 'nav-item-notebooks',
  order: 400,
  useTargetPath: useNotebooksTargetPath,
};

// The Notebook card on Home: second, between Projects (100) and the SQL
// Editor (300).
export const notebooksDashboardCard: DashboardCard = {
  id: 'notebook',
  order: 200,
  title: 'Notebook',
  category: 'Analytics',
  description:
    'Create interactive notebooks for data exploration and analysis.',
  icon: AutoStoriesIcon,
  path: NOTEBOOKS_SCREEN_PATH,
};
