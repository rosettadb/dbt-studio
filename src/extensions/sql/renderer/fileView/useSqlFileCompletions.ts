import React from 'react';
import * as monaco from 'monaco-editor';
import { buildModelUri } from '../../../../extensionApi/studio/monacoUri';
import {
  useMonacoAutocomplete,
  useSchemaForConnection,
} from '../../../../extensionApi/studio/hooks';
import {
  clearSqlSchemaCompletions,
  setSqlSchemaCompletions,
} from '../../../../extensionApi/studio/sqlSchemaCompletions';

/**
 * The tables and columns of a connection in the autocomplete of a project's
 * plain `.sql` file, as in the SQL Editor screen: Studio's one completion
 * provider of the `sql` language suggests what each editor published for
 * its Monaco model, and this publishes for the model of `filePath`.
 *
 * `schemaSourceId` is where the tables are read from: the connection
 * picked in the Data section, which loads the same tables, so they are
 * fetched once.
 */
export const useSqlFileCompletions = ({
  projectId,
  filePath,
  enabled,
  schemaSourceId,
}: {
  projectId: string;
  filePath?: string;
  enabled: boolean;
  schemaSourceId?: string;
}) => {
  const { data: schema } = useSchemaForConnection(schemaSourceId);
  const tables = schema?.tables;
  const items = useMonacoAutocomplete(
    tables ?? null,
    schema?.duckLakeSchema ?? null,
  );

  React.useEffect(() => {
    if (!enabled || !filePath) return undefined;
    // Studio's editor made the file's model while it rendered, before this
    // runs.
    const model = monaco.editor.getModel(buildModelUri(projectId, filePath));
    if (!model) return undefined;
    const modelId = model.id;
    setSqlSchemaCompletions(modelId, { items, tables });
    return () => clearSqlSchemaCompletions(modelId);
  }, [projectId, filePath, enabled, items, tables]);
};
