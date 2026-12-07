import React from 'react';
import { toast } from 'react-toastify';
import type { Project } from '../../types/backend';
import { extractModelNameFromPath } from '../helpers/utils';
import { getConnectionById, queryData } from '../services/connectors.service';
import type { ProjectQueryPreviewPayload } from '../components/projectQueryResults';
import { buildCteQueryFromSqlText } from '../utils/sql/cteDetection';

type LifecycleHandler = (payload: ProjectQueryPreviewPayload) => void;
type StartHandler = (payload: Partial<ProjectQueryPreviewPayload>) => void;

type ExecuteProjectSqlParams = {
  project: Project;
  filePath?: string;
  rawSql: string;
  querySql?: string;
  modelName?: string;
  label?: string;
  /**
   * Run the compiled model instead of `rawSql`. Needs `compile`.
   */
  compileModel?: boolean;
  /**
   * Compiles a model to the SQL the database runs, when the file is not
   * plain SQL (a dbt model: `compile` is the dbt extension's).
   */
  compile?: (
    project: Project,
    modelName: string,
  ) => Promise<string | undefined>;
  cteName?: string;
  limit?: number;
  /**
   * Run from a plain SQL file (not a dbt model): the Query Results panel
   * shows only the result, like the SQL editor does.
   */
  fromPlainSqlFile?: boolean;
};

type UseProjectSqlExecutionParams = {
  onStart?: StartHandler;
  onSuccess?: LifecycleHandler;
  onError?: LifecycleHandler;
};

export const useProjectSqlExecution = ({
  onStart,
  onSuccess,
  onError,
}: UseProjectSqlExecutionParams = {}) => {
  // Counts runs, so a slow older run finishing late can be told apart from
  // the newest one.
  const latestRunIdRef = React.useRef(0);
  const executeProjectSql = React.useCallback(
    async ({
      project,
      filePath,
      rawSql,
      querySql,
      modelName: explicitModelName,
      label,
      compileModel = false,
      compile,
      cteName,
      limit,
      fromPlainSqlFile,
    }: ExecuteProjectSqlParams) => {
      const startedAt = Date.now();
      latestRunIdRef.current += 1;
      const runId = latestRunIdRef.current;
      const modelName =
        explicitModelName ||
        (filePath ? extractModelNameFromPath(filePath) : undefined) ||
        label;

      onStart?.({
        projectId: project.id,
        projectName: project.name,
        filePath,
        modelName,
        rawSql,
        fromPlainSqlFile,
      });

      let executableSql = querySql ?? rawSql;
      let compiledSql: string | undefined = querySql;

      try {
        if (compileModel) {
          if (!modelName) {
            throw new Error('Could not extract model name from path');
          }

          if (!compile) {
            throw new Error('Nothing is available to compile this model');
          }
          const modelCompiledSql = await compile(project, modelName);
          if (!modelCompiledSql || modelCompiledSql.trim() === '') {
            throw new Error(
              'No compiled SQL returned. The model might not exist or be disabled.',
            );
          }
          executableSql = modelCompiledSql;
          compiledSql = modelCompiledSql;

          if (cteName) {
            const compiledCteQuery = buildCteQueryFromSqlText(
              modelCompiledSql,
              cteName,
            );
            if (!compiledCteQuery) {
              throw new Error(
                `Could not find CTE "${cteName}" in compiled SQL`,
              );
            }
            executableSql = compiledCteQuery;
            compiledSql = compiledCteQuery;
          }
        }

        if (!project.connectionId) {
          throw new Error('No database connection configured for this project');
        }

        const connection = await getConnectionById(project.connectionId);
        if (!connection) {
          throw new Error('Database connection not found');
        }

        const result = await queryData({
          connection: connection.connection,
          query: executableSql,
          projectName: project.name,
          limit,
        });
        const durationMs = Date.now() - startedAt;

        if (!result.success) {
          const errorMessage = result.error || 'Query execution failed';
          onError?.({
            projectId: project.id,
            projectName: project.name,
            filePath,
            modelName,
            rawSql,
            compiledSql,
            result,
            durationMs,
            errorMessage,
            supersededByNewerRun: runId !== latestRunIdRef.current,
          });
          toast.error(`Query failed: ${errorMessage}`);
          return result;
        }

        onSuccess?.({
          projectId: project.id,
          projectName: project.name,
          filePath,
          modelName,
          rawSql,
          compiledSql,
          result: {
            ...result,
            duration: durationMs,
          },
          durationMs,
          supersededByNewerRun: runId !== latestRunIdRef.current,
        });

        return result;
      } catch (error) {
        const errorMessage =
          error instanceof Error ? error.message : 'Unknown error';
        onError?.({
          projectId: project.id,
          projectName: project.name,
          filePath,
          modelName,
          rawSql,
          compiledSql,
          durationMs: Date.now() - startedAt,
          errorMessage,
          supersededByNewerRun: runId !== latestRunIdRef.current,
        });
        toast.error(`Query failed: ${errorMessage}`);
        return undefined;
      }
    },
    [onError, onStart, onSuccess],
  );

  return { executeProjectSql };
};

export default useProjectSqlExecution;
