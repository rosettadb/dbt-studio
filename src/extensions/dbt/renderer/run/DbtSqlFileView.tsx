import React from 'react';
import { IconButton, Tooltip } from '@mui/material';
import { AutoAwesome, AutoFixHigh, PlayArrow } from '@mui/icons-material';
import { toast } from 'react-toastify';
import yaml from 'js-yaml';
import type {
  FileViewDefinition,
  FileViewProps,
} from '../../../../extensionApi/renderer';
import { EditorTabs } from '../../../../extensionApi/studio/fileViews';
import { SplitButton } from '../../../../extensionApi/studio/splitButton';
import {
  AiPromptModal,
  NoAiSetModal,
} from '../../../../extensionApi/studio/modals';
import { useTabs } from '../../../../extensionApi/studio/tabs';
import { useQueryResults } from '../../../../extensionApi/studio/queryResults';
import { useAppContext } from '../../../../extensionApi/studio/hooks';
import {
  useGetSettings,
  useSaveFileContent,
} from '../../../../extensionApi/studio/controllers';
import { projectsServices } from '../../../../extensionApi/studio/services';
import { utils } from '../../../../extensionApi/studio/helpers';
import {
  isInside,
  path as nodePath,
  toPosix,
} from '../../../../extensionApi/studio/path';
import { projectTypeOf } from '../../../../extensionApi/studio/projectTypes';
import type { SupportedConnectionTypes } from '../../../../extensionApi/studio/types';
import { AI_PROMPTS } from './aiPrompts';
import { ModelSplitButton } from './ModelSplitButton';
import useDbt from './useDbt';
import { sqlFileKindOf } from './sqlFileKind';
import {
  findEditorOfFile,
  sqlAtCursor,
  useSqlRunArrows,
} from './useSqlRunArrows';
import { runPlainSql } from './plainSqlResults/plainSqlRunStore';
import { useProjectSqlConnection } from '../data/useProjectSqlConnection';
import { getConnectionUi } from '../../../../extensionApi/studio/connectionsRegistry';
import { parseSqlEditorStatements } from '../../../../extensionApi/studio/sqlStatements';

/**
 * A `.sql` file of a dbt project. The same editor as any other file, with
 * what dbt adds: Jinja highlighting, the AI actions and the model's run menu.
 *
 * A file in the project's `models/` or `analyses/` folder is dbt Jinja SQL:
 * the Execute code lenses run it compiled by dbt. Files in `macros/`,
 * `tests/` and `snapshots/` are dbt definitions, not queries, so they get no
 * run controls. Any other `.sql` file is plain SQL, run as written like a
 * database console: the ▶ button runs the selection or the statement at the
 * cursor, and a green arrow in the gutter runs its statement. Plain SQL runs
 * on the connection picked in the sidebar's Data section, and its rows land
 * in the SQL RESULTS panel.
 */
const DbtSqlFileView: React.FC<FileViewProps> = ({ project }) => {
  const {
    activeTab,
    updateTabContentByPath,
    markTabSavedByPath,
    setTabErrorByPath,
  } = useTabs();
  const { execute, state: queryState } = useQueryResults();
  const { data: settings } = useGetSettings();
  const { isAiProviderSet, openChatWithMessage } = useAppContext();
  const { mutate: updateFileContent } = useSaveFileContent();
  // Compiles a model to the SQL the database runs.
  const { compile: dbtCompileModel } = useDbt();

  const filePath = activeTab?.path;
  const fileContent = activeTab?.content;
  const isSqlFile = !!filePath?.endsWith('.sql');
  const sqlFileKind = filePath
    ? sqlFileKindOf(project.path, filePath)
    : 'plain';
  const isPlainSqlFile = isSqlFile && sqlFileKind === 'plain';

  // How dbt compiles the file. A model goes by its name under models/
  // (staging.orders), which the editor passes. Anything else, like an
  // analysis, goes by its file path, which matches only that file even when
  // a model has the same name; it is still shown by its file name.
  const dbtCompileOf = React.useCallback(
    (queryFilePath: string, modelName?: string) => {
      if (
        modelName &&
        isInside(nodePath.join(project.path, 'models'), queryFilePath)
      ) {
        return { modelName, compile: dbtCompileModel };
      }
      // Quoted: the dbt command runs through a shell, where a space or ( in
      // the path would break it apart. cmd on Windows takes double quotes;
      // bash gets single quotes, so a $ or ` in the path stays as written.
      const selector = `path:${toPosix(nodePath.relative(project.path, queryFilePath))}`;
      const fileSelector =
        nodePath.sep === '\\'
          ? `"${selector}"`
          : `'${selector.replace(/'/g, "'\\''")}'`;

      return {
        modelName: nodePath.parse(queryFilePath).name,
        compile: (compileProject: Parameters<typeof dbtCompileModel>[0]) =>
          dbtCompileModel(compileProject, fileSelector),
      };
    },
    [project.path, dbtCompileModel],
  );

  // --- SQL execution from code lenses -----------------------------------
  const handleExecuteQuery = React.useCallback(
    async ({
      sql,
      filePath: queryFilePath,
      modelName,
      compileModel,
    }: {
      sql: string;
      filePath: string;
      modelName?: string;
      compileModel?: boolean;
    }) => {
      if (!settings?.dbtPath && compileModel) {
        toast.info('Please configure dbt path in settings');
        return;
      }
      await execute({
        project,
        filePath: queryFilePath,
        rawSql: sql,
        ...(compileModel
          ? dbtCompileOf(queryFilePath, modelName)
          : { modelName, compile: dbtCompileModel }),
        compileModel,
        limit: queryState.limit,
      });
    },
    [
      execute,
      project,
      settings?.dbtPath,
      queryState.limit,
      dbtCompileModel,
      dbtCompileOf,
    ],
  );

  const handleExecuteCte = React.useCallback(
    async ({
      sql,
      filePath: queryFilePath,
      cteName,
      modelName,
      compileModel,
    }: {
      sql: string;
      filePath: string;
      cteName: string;
      modelName?: string;
      compileModel?: boolean;
    }) => {
      if (!settings?.dbtPath && compileModel) {
        toast.info('Please configure dbt path in settings');
        return;
      }
      await execute({
        project,
        filePath: queryFilePath,
        rawSql: sql,
        querySql: sql,
        ...(compileModel
          ? dbtCompileOf(queryFilePath, modelName)
          : { modelName, compile: dbtCompileModel }),
        label: `CTE ${cteName}`,
        compileModel,
        cteName,
        limit: queryState.limit,
      });
    },
    [
      execute,
      project,
      settings?.dbtPath,
      queryState.limit,
      dbtCompileModel,
      dbtCompileOf,
    ],
  );

  // --- Plain SQL, run as written ----------------------------------------
  const [connectionId, , pickedConnectionType] = useProjectSqlConnection(
    project.id,
    project.connectionId,
  );
  // Some databases split statements their own way (Oracle's PL/SQL blocks)
  const parseStatements =
    getConnectionUi(pickedConnectionType)?.parseEditorStatements ??
    parseSqlEditorStatements;
  const runPlainSqlOnPickedConnection = (sql: string) => {
    if (!sql.trim()) return;
    if (!connectionId) {
      toast.info('Pick a connection in the Data section first');
      return;
    }
    runPlainSql({ project, connectionId, sql, limit: queryState.limit });
  };
  useSqlRunArrows({
    projectId: project.id,
    filePath,
    enabled: isPlainSqlFile,
    parseStatements,
    onRun: runPlainSqlOnPickedConnection,
  });
  const handleRunAtCursor = () => {
    if (!filePath) return;
    // The button sits in this editor's toolbar, so the editor is on screen
    const editor = findEditorOfFile(project.id, filePath);
    if (editor) {
      runPlainSqlOnPickedConnection(sqlAtCursor(editor, parseStatements));
    }
  };

  // --- AI actions on .sql models ----------------------------------------
  const [noAiSetModal, setNoAiSetModal] = React.useState(false);
  const [isLoadingQuery, setIsLoadingQuery] = React.useState(false);
  const [aiTransformationPrompt, setAiTransformationPrompt] =
    React.useState<string>();

  const generateBasicTransformationPrompt = async (modelPath: string) => {
    const fileName = nodePath.parse(modelPath).name;
    const tables = await projectsServices.extractSchemaFromModelYaml(project);
    // If Rosetta model.yaml is missing or empty, notify the user gracefully
    if (!tables || tables.length === 0) {
      const modelName = fileName.replace(/\.sql$/i, '');
      const { schema, table } = utils.extractSchemaAndTable(fileName);
      const expectedModel = schema && table ? `${schema}.${table}` : modelName;
      toast.info(
        `AI context incomplete: database schema missing. Run Rosetta → Raw layer to generate rosetta/${project.name}/model.yaml (should include "${expectedModel}"). Then try again.`,
      );
    }
    const { schema, table } = utils.extractSchemaAndTable(fileName);

    const tableStructure = tables.find(
      (tmpTable) => tmpTable.name === table && tmpTable.schema === schema,
    );

    if (!tableStructure) {
      setAiTransformationPrompt(
        utils.format(
          AI_PROMPTS.BASIC_TRANSFORM_PROMPT_WITHOUT_TABLE,
          fileName,
          String(fileContent),
          String(project.dbtConnection?.type),
        ),
      );
      return;
    }

    const promptTable = yaml.dump({
      name: tableStructure.name,
      type: tableStructure.type,
      schema: tableStructure.schema,
      columns: tableStructure.columns.map((col) => ({
        name: col.name,
        typeName: col.typeName,
      })),
    });

    setAiTransformationPrompt(
      utils.format(
        AI_PROMPTS.BASIC_TRANSFORM_PROMPT_WITH_TABLE,
        `${schema}.${table}`,
        promptTable,
        fileName,
        String(fileContent),
        String(project.dbtConnection?.type),
      ),
    );
  };

  const generateEnhancedTransformationPrompt = (
    content: string,
    connectionType: SupportedConnectionTypes,
  ) => {
    setAiTransformationPrompt(
      utils.format(AI_PROMPTS.ENHANCE_ENHANCED_MODEL, connectionType, content),
    );
  };

  const generateDashboards = async () => {
    if (!isAiProviderSet) {
      toast.error('AI API Key not provided');
      return;
    }
    if (!filePath || !fileContent) {
      toast.error('No file selected');
      return;
    }

    setIsLoadingQuery(true);
    try {
      openChatWithMessage(
        utils.format(
          AI_PROMPTS.GENERATE_DASHBOARDS,
          nodePath.parse(filePath).name,
          String(project.dbtConnection?.type),
          String(fileContent),
        ),
      );
    } catch (error: any) {
      if (
        typeof error?.message === 'string' &&
        (error.message.includes('429') || error.message.includes('quota'))
      ) {
        toast.error(
          'OpenAI API quota exceeded. Please check your billing details.',
        );
      } else {
        toast.error(
          `Error generating dashboards: ${error?.message || 'Unknown error'}`,
        );
      }
    } finally {
      setIsLoadingQuery(false);
    }
  };

  const menuItems = React.useMemo(() => {
    if (!filePath || !fileContent || !isSqlFile) {
      return [];
    }
    const items = [
      {
        name: 'Suggest Basic Transformations',
        onClick: () => {
          if (isAiProviderSet) {
            generateBasicTransformationPrompt(filePath);
            return;
          }
          setNoAiSetModal(true);
        },
        subTitle: '',
        leftIcon: <AutoFixHigh />,
      },
      {
        name: 'Generate Analytics',
        onClick: () => {
          if (isAiProviderSet) {
            generateDashboards();
            return;
          }
          setNoAiSetModal(true);
        },
        subTitle: '',
        leftIcon: <AutoFixHigh />,
      },
    ];
    if (
      project.incrementalDir &&
      project.connection?.type &&
      filePath.includes(project.incrementalDir)
    ) {
      items.push({
        name: 'Determine Incremental & Unique Key Columns',
        onClick: () => {
          if (isAiProviderSet) {
            generateEnhancedTransformationPrompt(
              fileContent,
              project.connection!.type,
            );
            return;
          }
          setNoAiSetModal(true);
        },
        subTitle: '',
        leftIcon: <AutoFixHigh />,
      });
    }
    return items;
  }, [filePath, fileContent]);

  return (
    <>
      <EditorTabs
        project={project}
        sqlLanguage="jinja-sql"
        // Only dbt SQL has the Execute code lenses
        onExecuteQuery={sqlFileKind === 'dbt' ? handleExecuteQuery : undefined}
        onExecuteCte={sqlFileKind === 'dbt' ? handleExecuteCte : undefined}
        extraActions={
          <>
            {isPlainSqlFile && (
              <Tooltip
                title={
                  connectionId
                    ? 'Run statement at cursor (or selection)'
                    : 'Pick a connection in the Data section first'
                }
              >
                <span>
                  <IconButton
                    size="small"
                    data-testid="sql-file-run"
                    onClick={handleRunAtCursor}
                    disabled={!connectionId}
                    sx={{ color: 'success.main' }}
                  >
                    <PlayArrow fontSize="small" />
                  </IconButton>
                </span>
              </Tooltip>
            )}
            {menuItems.length > 0 && (
              <SplitButton
                title="AI"
                isLoading={isLoadingQuery}
                leftIcon={<AutoAwesome />}
                menuItems={menuItems}
              />
            )}
            {filePath && isSqlFile && filePath.includes('models') && (
              <ModelSplitButton
                modelPath={filePath}
                project={project}
                fileContent={fileContent}
              />
            )}
          </>
        }
      />
      {noAiSetModal && (
        <NoAiSetModal
          isOpen={noAiSetModal}
          onClose={() => setNoAiSetModal(false)}
        />
      )}
      {aiTransformationPrompt && (
        <AiPromptModal
          isOpen={!!aiTransformationPrompt}
          onClose={() => setAiTransformationPrompt(undefined)}
          onApply={async (value) => {
            if (filePath) {
              updateTabContentByPath(filePath, value, { markModified: false });
              markTabSavedByPath(filePath);
              setTabErrorByPath(filePath, undefined);
            } else {
              toast.error('No file selected');
            }
            updateFileContent({ path: String(filePath), content: value });
            toast.success('Content saved!');
          }}
          prompt={aiTransformationPrompt}
          onPromptChange={(value) => setAiTransformationPrompt(value)}
          onSubmit={async () => {
            openChatWithMessage(aiTransformationPrompt);
            setAiTransformationPrompt(undefined);
          }}
        />
      )}
    </>
  );
};

/**
 * Takes `.sql` files in projects with dbt, ahead of the plain code editor
 * (priority 0). In any other project, and for every other kind of file, the
 * file goes to whichever view handles it.
 */
export const dbtSqlFileView: FileViewDefinition = {
  id: 'dbt-sql',
  priority: 10,
  matches: (tab, { project }) =>
    tab.path.endsWith('.sql') && projectTypeOf(project).capabilities.dbt,
  Component: DbtSqlFileView,
};
