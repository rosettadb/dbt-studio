import type { ChatScope } from '../../../extensionApi/renderer';

/** How the assistant of the Analytics screen presents itself. */
export const analyticsChatScope: ChatScope = {
  id: 'analytics',
  badge: {
    label: 'ANALYTICS',
    color: '#e65100',
    tooltip: ({ projectId }) =>
      projectId
        ? 'Analytics — page + connection + dbt project tools active'
        : 'Analytics — page + connection tools (no dbt project linked)',
  },
  // The agent works on the open page of the picked connection.
  disabledReason: ({ connectionId, pageId }) => {
    if (!connectionId) return 'Select a connection to start AI Agent';
    if (!pageId) return 'Select an analytics page to start AI Agent';
    return null;
  },
};
