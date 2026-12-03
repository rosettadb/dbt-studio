import React from 'react';
import { LineageModal } from './LineageModal';
import { LineageView } from './LineageView';
import { useCurrentModelId } from './lineage.controller';
import { useTabs } from '../../../../extensionApi/studio/tabs';
import type {
  TerminalPanelContext,
  TerminalPanelDefinition,
} from '../../../../extensionApi/renderer';
import { projectTypeOf } from '../../../../extensionApi/studio/projectTypes';

const isSqlModel = (filePath?: string) =>
  !!filePath && filePath.toLowerCase().split('.').pop() === 'sql';

const LineagePanel: React.FC<TerminalPanelContext> = ({ project }) => {
  const { activeFilePath } = useTabs();
  const [expanded, setExpanded] = React.useState(false);
  return (
    <>
      <LineageView
        projectId={project.id}
        filePath={activeFilePath}
        onExpandClick={() => setExpanded(true)}
      />
      <LineageModal
        isOpen={expanded}
        onClose={() => setExpanded(false)}
        projectId={project.id}
        filePath={activeFilePath}
      />
    </>
  );
};

export const lineagePanel: TerminalPanelDefinition = {
  id: 'lineage',
  label: 'LINEAGE',
  useState: ({ project }) => {
    const { activeFilePath } = useTabs();
    // dbt lineage; a .sql file in a project without dbt isn't a model
    const executable =
      projectTypeOf(project).capabilities.lineage && isSqlModel(activeFilePath);
    const { data, isLoading, isError } = useCurrentModelId(
      { projectId: project.id, filePath: activeFilePath },
      { enabled: !!project.id && !!activeFilePath && executable },
    );
    // Stay visible while the model lookup is in flight so the tab doesn't
    // flicker away and back on every file switch.
    return {
      visible: executable && (Boolean(data?.modelId) || isLoading || isError),
    };
  },
  Component: LineagePanel,
};
