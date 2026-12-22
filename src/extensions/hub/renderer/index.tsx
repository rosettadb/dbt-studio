import React from 'react';
import HubIcon from '@mui/icons-material/Hub';
import type {
  ExtensionRendererApi,
  ExtensionRendererModule,
  NewProjectSource,
} from '../../../extensionApi/renderer';
import { HUB_URL, type HubProduct } from '../shared/hubTypes';
import { createProjectFromHub, getHubProduct } from './hub.service';
import { ipc } from './ipc';

const HubCardIcon: React.FC<{ size?: number }> = ({ size = 20 }) => (
  <HubIcon color="primary" sx={{ fontSize: size }} />
);

const hubNewProjectSource: NewProjectSource<HubProduct> = {
  id: 'hub',
  title: 'From the Hub',
  description:
    'Start from a dataset, pipeline or dbt project on the Rosetta Hub.',
  Icon: HubCardIcon,
  // The window opens links in the user's browser.
  openCatalog: () => {
    window.open(HUB_URL, '_blank');
  },
  stepLabel: 'Product',
  load: getHubProduct,
  nameOf: (product) => product.name,
  projectType: (product) => (product.type === 'dataset' ? 'analytics' : 'dbt'),
  create: (product, { projectPath, connectionId }) =>
    createProjectFromHub({ productId: product.id, projectPath, connectionId }),
};

/**
 * UI half of the Rosetta Hub extension: "From the Hub" in the New Project
 * wizard.
 */
const activate = (api: ExtensionRendererApi): void => {
  ipc.bind(api.ipc);
  api.newProject.addSource(hubNewProjectSource);
};

export const hubRenderer: ExtensionRendererModule = { activate };
