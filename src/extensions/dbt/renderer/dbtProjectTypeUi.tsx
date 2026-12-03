import React from 'react';
import type { ProjectTypeUi } from '../../../extensionApi/renderer';
import { ProjectDbtSplitButton } from '../../../extensionApi/studio/dbtRunMenu';
import { icons } from '../../../extensionApi/studio/icons';
import type { Project } from '../../../extensionApi/studio/types';

// The coloured dbt logo as a plain <img> (the Home "dbt" card uses the same
// file), so it needs no fetch and reads in light and dark themes.
const DbtIcon: React.FC<{ size?: number }> = ({ size = 20 }) => (
  <img
    src={icons.dbtTm}
    alt="dbt"
    style={{ width: size, height: size, objectFit: 'contain' }}
  />
);

// A wrapper, not the component itself, so the reference is read at render
// time.
const DbtTopMenuActions: React.FC<{ project: Project }> = ({ project }) => (
  <ProjectDbtSplitButton project={project} />
);

/** A dbt project in the UI: the dbt logo and the dbt run menu in the top bar. */
export const dbtProjectTypeUi: ProjectTypeUi = {
  Icon: DbtIcon,
  TopMenuActions: DbtTopMenuActions,
};
