import type { ExtensionMainApi } from '../../../extensionApi/main';
import type {
  ColumnLineageRequest,
  LineageCurrentModelRequest,
  LineageFullGraphRequest,
  LineageTraversalRequest,
} from '../shared/lineageTypes';
import LanguageIntelligenceService from './languageIntelligence.service';
import LineageService from './lineage.service';

/**
 * The channels of the Lineage panel and of the dbt autocomplete (models,
 * sources, macros, docs, variables), both read from the project's manifest.
 */
export const registerLineageHandlers = (api: ExtensionMainApi): void => {
  api.ipc.handle(
    'lineage:getUpstream',
    async (_event, request: LineageTraversalRequest) =>
      LineageService.getUpstreamModels(request),
  );
  api.ipc.handle(
    'lineage:getDownstream',
    async (_event, request: LineageTraversalRequest) =>
      LineageService.getDownstreamModels(request),
  );
  api.ipc.handle(
    'lineage:getFullLineage',
    async (_event, request: LineageFullGraphRequest) =>
      LineageService.getFullLineage(request),
  );
  api.ipc.handle(
    'lineage:getModelMetadata',
    async (_event, request: LineageTraversalRequest) =>
      LineageService.getModelMetadata(request),
  );
  api.ipc.handle(
    'lineage:getCurrentModelId',
    async (_event, request: LineageCurrentModelRequest) =>
      LineageService.getCurrentModelId(request),
  );
  api.ipc.handle(
    'lineage:getColumnLineage',
    async (_event, request: ColumnLineageRequest) =>
      LineageService.getColumnLineage(request),
  );

  api.ipc.handle('language-intel:manifest:version', (_e, projectId?: string) =>
    LanguageIntelligenceService.getManifestVersion(projectId),
  );
  api.ipc.handle('language-intel:models:list', (_e, projectId?: string) =>
    LanguageIntelligenceService.listModels(projectId),
  );
  api.ipc.handle('language-intel:sources:list', (_e, projectId?: string) =>
    LanguageIntelligenceService.listSources(projectId),
  );
  api.ipc.handle('language-intel:macros:list', (_e, projectId?: string) =>
    LanguageIntelligenceService.listMacros(projectId),
  );
  api.ipc.handle('language-intel:docs:list', (_e, projectId?: string) =>
    LanguageIntelligenceService.listDocs(projectId),
  );
  api.ipc.handle('language-intel:variables:list', (_e, projectId?: string) =>
    LanguageIntelligenceService.listVariables(projectId),
  );
  api.ipc.handle('language-intel:env-vars:list', (_e, projectId?: string) =>
    LanguageIntelligenceService.listEnvVars(projectId),
  );
};
