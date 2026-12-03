import FolderIcon from '@mui/icons-material/Folder';
import type {
  ExtensionRendererApi,
  ExtensionRendererModule,
} from '../../../extensionApi/renderer';
import { RosettaSettingsPage } from './RosettaSettingsPage';
import { rosettaStatusBarItem } from './RosettaStatusBarItem';

/** UI half of the Rosetta CLI extension. */
const activate = (api: ExtensionRendererApi): void => {
  api.statusBar.addItem(rosettaStatusBarItem);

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

export const rosettaCliRenderer: ExtensionRendererModule = { activate };
