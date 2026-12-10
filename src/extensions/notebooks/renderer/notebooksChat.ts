import HistoryEduIcon from '@mui/icons-material/HistoryEdu';
import BugReportIcon from '@mui/icons-material/BugReport';
import ExploreIcon from '@mui/icons-material/Explore';
import type { ChatScope } from '../../../extensionApi/renderer';

/** How the assistant of the Notebooks screen presents itself. */
export const notebooksChatScope: ChatScope = {
  id: 'notebooks',
  badge: {
    label: 'NOTEBOOKS',
    color: '#7b1fa2',
    tooltip: ({ projectId }) =>
      projectId
        ? 'Notebooks — notebook + connection + dbt project tools active'
        : 'Notebooks — notebook + connection tools (no dbt project linked)',
  },
  // The agent works on the open notebook of the picked connection.
  disabledReason: ({ connectionId, notebookId }) => {
    if (!connectionId) return 'Select a connection to start AI Agent';
    if (!notebookId) return 'Select a notebook to start AI Agent';
    return null;
  },
  emptyState: {
    title: 'Notebook Agent Ready',
    subtitle:
      'Write and run Python and SQL cells with context from your notebook and connection.',
    bullets: [
      {
        text: 'Write Python and SQL cells from a goal',
        icon: HistoryEduIcon,
      },
      {
        text: 'Explain and fix failing cells',
        icon: BugReportIcon,
      },
      {
        text: 'Explore DataFrames and variables in memory',
        icon: ExploreIcon,
      },
    ],
  },
};
