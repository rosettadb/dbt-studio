import type {
  ExtensionRendererApi,
  ExtensionRendererModule,
} from '../../../extensionApi/renderer';
import {
  STUDIO_SLOTS,
  STUDIO_WORKSPACES,
} from '../../../extensionApi/renderer';
import { DataLakeInstanceErDiagram } from './DataLakeInstanceErDiagram';
import { erDiagramSchemaView } from './ErDiagramSchemaView';
import { TableErDiagramTab } from './TableErDiagramTab';

/**
 * UI half of the ER Diagram extension: the diagram of a schema in the SQL
 * Editor, and the ER Diagram tabs of the DataLake instance and table pages.
 */
const activate = (api: ExtensionRendererApi): void => {
  api.schemaViews.add(STUDIO_WORKSPACES.sql, erDiagramSchemaView);
  api.slots.add(STUDIO_SLOTS.dataLakeInstanceErDiagram, {
    id: 'er-diagram',
    Component: DataLakeInstanceErDiagram,
  });
  api.slots.add(STUDIO_SLOTS.dataLakeTableErDiagram, {
    id: 'er-diagram',
    Component: TableErDiagramTab,
  });
};

export const erDiagramRenderer: ExtensionRendererModule = {
  activate,
};
