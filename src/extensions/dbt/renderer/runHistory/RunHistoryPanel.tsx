import React from 'react';
import { DbtRunHistoryPanel } from './DbtRunHistoryPanel';
import { useAppContext } from '../../../../extensionApi/studio/hooks';
import type {
  TerminalPanelContext,
  TerminalPanelDefinition,
} from '../../../../extensionApi/renderer';
import { projectTypeOf } from '../../../../extensionApi/studio/projectTypes';

const RunHistoryPanel: React.FC<TerminalPanelContext> = ({ project }) => {
  const { openChatWithMessage } = useAppContext();
  return (
    <DbtRunHistoryPanel
      projectId={project.id}
      onFixWithAI={openChatWithMessage}
    />
  );
};

export const runHistoryPanel: TerminalPanelDefinition = {
  id: 'runHistory',
  label: 'RUN HISTORY',
  // dbt run history; projects without dbt have none
  useState: ({ project }) => ({
    visible: projectTypeOf(project).capabilities.runHistory,
  }),
  Component: RunHistoryPanel,
};
