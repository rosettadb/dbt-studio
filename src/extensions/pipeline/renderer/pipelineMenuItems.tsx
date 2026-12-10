import React from 'react';
import { AccountTree } from '@mui/icons-material';
import { toast } from 'react-toastify';
import type { ProjectMenuItem } from '../../../extensionApi/renderer';
import { projectTypeOf } from '../../../extensionApi/studio/projectTypes';
import type { Project } from '../../../extensionApi/studio/types';
import { pipelineRunStore } from './pipelineRunStore';
import { getRunnerInfo } from './pipelineServices';

const PipelineMenuIcon: React.FC = () => <AccountTree sx={{ fontSize: 16 }} />;

// The projects that have pipelines, as for the Create Pipeline button.
const hasPipelines = (project: Project): boolean =>
  projectTypeOf(project).capabilities.pipelines;

// "Run Pipeline" in the dropdown of the project's Run button, when Studio
// runs things on the cloud: pick a pipeline, then run it.
export const pipelineRunOnCloudItem: ProjectMenuItem = {
  id: 'pipeline.run-cloud',
  order: 100,
  name: 'Run Pipeline',
  subTitle: 'Run a pipeline on the cloud',
  icon: PipelineMenuIcon,
  cloudOnly: true,
  dividerBefore: true,
  when: hasPipelines,
  onSelect: () => pipelineRunStore.openSelector('cloud'),
};

// The same for a run on this machine.
export const pipelineRunLocallyItem: ProjectMenuItem = {
  id: 'pipeline.run-local',
  order: 200,
  name: 'Run Pipeline (Local Runner)',
  subTitle: 'Run a pipeline on this machine',
  icon: PipelineMenuIcon,
  localOnly: true,
  dividerBefore: true,
  when: hasPipelines,
  onSelect: async () => {
    if (!(await getRunnerInfo())) {
      toast.info('The local runner is not available on this machine');
      return;
    }
    pipelineRunStore.openSelector('local');
  },
};
