import FolderIcon from '@mui/icons-material/Folder';
import {
  STUDIO_SLOTS,
  type ExtensionRendererApi,
  type ExtensionRendererModule,
} from '../../../extensionApi/renderer';
import { rosettaLayerMenuItems } from './layers/layerMenuItems';
import { layerStore } from './layers/layerStore';
import { RosettaLayerOverlays } from './layers/RosettaLayerOverlays';
import { RosettaSettingsPage } from './RosettaSettingsPage';
import { rosettaStatusBarItem } from './RosettaStatusBarItem';

/** UI half of the Rosetta CLI extension. */
const activate = (api: ExtensionRendererApi): void => {
  api.statusBar.addItem(rosettaStatusBarItem);

  // `rosetta ...` typed into the CONSOLE panel runs the installed CLI in
  // the project's rosetta folder.
  api.console.addCommand({
    id: 'rosetta',
    order: 100,
    resolve: (typed, { project, settings }) =>
      `cd "${project.path}/rosetta" && ${typed.replace('rosetta', `"${settings?.rosettaPath}"`)}`,
  });

  // Raw, Staging and Incremental layer at the top of the project run menu,
  // and their dialogs.
  rosettaLayerMenuItems.forEach((item) => api.projectMenu.addItem(item));
  api.slots.add(STUDIO_SLOTS.projectOverlays, {
    id: 'rosetta-cli.layer-dialogs',
    Component: RosettaLayerOverlays,
  });

  // Between Python (200) and DuckDB (400) in the Plugins group.
  api.settings.addPage({
    id: 'rosetta',
    label: 'Rosetta CLI',
    description: 'Rosetta CLI versions and installation.',
    icon: FolderIcon,
    category: 'Plugins',
    order: 300,
    Component: RosettaSettingsPage,
  });
};

const deactivate = (): void => {
  layerStore.reset();
};

export const rosettaCliRenderer: ExtensionRendererModule = {
  activate,
  deactivate,
};
