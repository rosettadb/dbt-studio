import { ConnectionInput, ConnectionModel } from './backend';

// ─── Cloud Explorer Operations ───────────────────────────────────────────────
// Requirements: 4.1, 4.6

import { CloudProvider, CloudStorageConfig } from './frontend';
import type { ExtensionHostChannels } from '../extensionHost/shared/protocol.shared';

export type TestChannels = 'test:create' | 'test:getAll';

export type SettingsChannels =
  | 'settings:load'
  | 'settings:load-with-db-info'
  | 'settings:save'
  | 'settings:dialog'
  | 'settings:checkCliUpdates'
  | 'settings:updateCli'
  | 'settings:getDbtPath'
  | 'version:rosetta:check'
  | 'version:rosetta:install'
  | 'version:rosetta:uninstall'
  | 'version:python:check'
  | 'version:python:install'
  | 'version:python:uninstall'
  | 'version:python:versions:check'
  | 'version:python:versions:install'
  | 'runner:info'
  | 'runner:plugins:manifest'
  | 'runner:plugins:macros'
  | 'runner:requirements:check'
  | 'runner:pyspark:install'
  | 'runner:pyspark:uninstall'
  | 'settings:reset-factory'
  | 'settings:restart'
  | 'settings:duckdb:metadata'
  | 'settings:duckdb:refresh'
  | 'settings:duckdb:reinitialize'
  | 'settings:duckdb:diagnose'
  | 'settings:installSqlGlot'
  | 'dbt:versions:list'
  | 'dbt:installed:get'
  | 'dbt:versionChange:plan'
  | 'dbt:versionChange:install'
  | 'dbt:compatibility:check'
  | 'dbt:adapters:active'
  | 'dbt:adapters:declared'
  | 'dbt:adapters:check'
  | 'dbt:packages:installed'
  | 'dbt:package:installLatest'
  | 'dbt:package:uninstall'
  | 'dbt:packageVersions:list'
  | 'dbt:packageVersion:install'
  | 'kisql:install'
  | 'kisql:uninstall'
  | 'kisql:check';

export type ProjectChannels =
  | 'project:get'
  | 'project:list'
  | 'project:add'
  | 'project:update'
  | 'project:delete'
  | 'project:removeFromList'
  | 'project:getPath'
  | 'project:getDirectory'
  | 'project:readFile'
  | 'project:searchInFiles'
  | 'project:updateFile'
  | 'project:configureConnection'
  | 'project:postRosettaDBTCopy'
  | 'project:createFile'
  | 'project:deleteItem'
  | 'project:createFolder'
  | 'project:createFolderAsync'
  | 'project:copyPath'
  | 'project:select'
  | 'project:selected'
  | 'project:extractSchema'
  | 'project:generateDashboardsQuery'
  | 'project:enhanceModelQuery'
  | 'project:extractSchemaFromModelYaml'
  | 'project:zipDir'
  | 'project:addFromVCS'
  | 'project:updateQuery'
  | 'project:getQuery'
  | 'project:chooseDir'
  | 'project:renamePath'
  | 'project:downloadSeed'
  | 'project:extractProfileEnvVars'
  | 'project:extractRequiredEnvVars'
  | 'project:listPipelines';

export type RosettaCloudChannels =
  | 'rosettaCloud:push'
  | 'rosettaCloud:getProfile'
  | 'rosettaCloud:refreshProfile'
  | 'rosettaCloud:getCachedProfile'
  | 'rosettaCloud:login'
  | 'rosettaCloud:logout'
  | 'rosettaCloud:getApiKey'
  | 'rosettaCloud:storeApiKey'
  | 'rosettaCloud:validateApiKey'
  | 'rosettaCloud:authSuccess'
  | 'rosettaCloud:authError'
  | 'rosettaCloud:apiKeyUpdated'
  | 'rosettaCloud:getSecrets'
  | 'rosettaCloud:deleteSecret'
  | 'rosettaCloud:findActionForPipeline'
  | 'rosettaCloud:getActionStatus'
  | 'rosettaCloud:getActionLogs';

export type ConnectorChannels =
  | 'connector:configure'
  | 'connector:remove'
  | 'connector:test'
  | 'connector:oracleWalletAliases'
  | 'connector:duckdbCreateDatabase'
  | 'connector:generateProfiles'
  | 'connector:generateRosetta'
  | 'connector:validate'
  | 'connector:query'
  | 'project:addFromFolder'
  | 'connector:setConnectionEnvVariable'
  | 'connector:list'
  | 'connector:get'
  | 'connector:update'
  | 'connector:delete'
  | 'connector:cancel-query'
  | 'connector:extractSchema'
  | 'connector:updateQuery'
  | 'connector:getQuery'
  | 'connector:executeQuery'
  | 'connector:save'
  | 'connector:snowflake:auth:start'
  | 'connector:snowflake:auth:cancel'
  | 'connector:snowflake:auth:revoke'
  | 'connector:snowflake:auth:materialize'
  | 'connector:snowflake:auth:hasToken'
  | 'connector:snowflake:auth:event';

export type SourcesChannels =
  | 'sources:create'
  | 'sources:update'
  | 'sources:delete'
  | 'sources:getAll'
  | 'sources:test'
  | 'source:list'
  | 'source:create'
  | 'source:delete'
  | 'source:get'
  | 'source:recentItems'
  | 'source:addRecentItem'
  | 'source:deleteRecentItem'
  | 'source:clearRecentItems';

export type AIChannels =
  // Modern provider management channels (standardized)
  | 'ai:provider:list'
  | 'ai:provider:get'
  | 'ai:provider:save'
  | 'ai:provider:update'
  | 'ai:provider:delete'
  | 'ai:provider:get-active'
  | 'ai:provider:set-active'
  | 'ai:provider:deactivate-all'
  | 'ai:provider:test-connection'
  | 'ai:provider:test-temp-connection'
  | 'ai:provider:get-models'
  | 'ai:provider:get-all-models'
  | 'ai:provider:get-credential'
  | 'ai:provider:cleanup-api-keys'

  // ChatGPT subscription sign-in (Plan 71)
  | 'ai:chatgpt-auth:start'
  | 'ai:chatgpt-auth:cancel'
  | 'ai:chatgpt-auth:discard-pending'
  | 'ai:chatgpt-auth:sign-out'
  | 'ai:chatgpt-auth:event'

  // AI completion
  | 'ai:completion:generate'

  // Modern chat functionality (standardized naming)
  | 'chat:conversation:list'
  | 'chat:conversation:get'
  | 'chat:conversation:get-with-context'
  | 'chat:conversation:get-latest-compaction-summary'
  | 'chat:conversation:create'
  | 'chat:conversation:update'
  | 'chat:conversation:delete'
  | 'chat:conversation:cleanup-orphaned'
  | 'chat:message:list'
  | 'chat:message:list-with-context'
  | 'chat:message:get-with-context'
  | 'chat:message:stream-chunk'
  | 'chat:context:resolve-selected-file'
  | 'chat:context:get-file-metadata'

  // Modern template functionality (standardized naming)
  | 'ai:template:list'
  | 'ai:template:save'
  | 'ai:template:update'
  | 'ai:template:delete'

  // Modern usage functionality (standardized naming)
  | 'ai:usage:log'
  | 'ai:usage:stats'
  | 'ai:generateCompletion';

export type CliChannels =
  | 'cli:run'
  | 'cli:input'
  | 'cli:stop'
  | 'cli:output'
  | 'cli:error'
  | 'cli:done'
  | 'cli:setPath'
  | 'cli:status'
  | 'cli:inputRequest'
  | 'cli:clear';

export type GitChannels =
  | 'git:init'
  | 'git:clone'
  | 'git:listBranches'
  | 'git:addRemote'
  | 'git:isInitialized'
  | 'git:getRemotes'
  | 'git:pull'
  | 'git:push'
  | 'git:add'
  | 'git:commit'
  | 'git:checkout'
  | 'git:fileDiff'
  | 'git:fileHeadContent'
  | 'git:fileStatusList'
  | 'git:getLocalChanges'
  | 'git:repoInfo'
  | 'git:fileStatus'
  | 'git:isFileUnpushed'
  | 'git:unstage'
  | 'git:stageAll'
  | 'git:unstageAll'
  | 'git:discardChanges'
  | 'git:aheadBehind'
  | 'git:projectSummary'
  | 'git:createBranch'
  | 'git:deleteBranch'
  | 'git:renameBranch';

export type UtilChannels =
  | 'open:external'
  | 'windows:openSelector'
  | 'windows:closeSetup'
  | 'utils:getFileContentList'
  | 'utils:open-path'
  | 'utils:show-item-in-folder'
  | 'utils:run-in-terminal'
  | 'dialog:showOpenDialog'
  | 'dialog:showSaveDialog'
  | 'utils:saveBase64File';

export type ProcessChannels =
  | 'process:start'
  | 'process:status'
  | 'process:stop'
  | 'process:output'
  | 'process:error'
  | 'process:forceStop'
  | 'process:started'
  | 'process:exit'
  | 'process:done';

// OS shell terminal (real PTY sessions, see src/types/pty.ts)
export type PtyChannels =
  | 'pty:profiles'
  | 'pty:create'
  | 'pty:list'
  | 'pty:snapshot'
  | 'pty:clear'
  | 'pty:kill'
  | 'pty:rename'
  | 'pty:write' // renderer → main (send)
  | 'pty:resize' // renderer → main (send)
  | 'pty:ack' // renderer → main (send): flow control acknowledgement
  | 'pty:data' // main → renderer
  | 'pty:exit' // main → renderer
  | 'pty:title'; // main → renderer

export type RunnerChannels =
  | 'runner:run'
  | 'runner:status'
  | 'runner:stop'
  | 'runner:output'
  | 'runner:error'
  | 'runner:started'
  | 'runner:exit'
  | 'runner:done';

export type SecureStorageChannels =
  | 'secure-storage:set'
  | 'secure-storage:get'
  | 'secure-storage:delete'
  | 'secure-storage:list'
  | 'secure-storage:list-environments'
  | 'secure-storage:save-environments';

export type UpdateChannels =
  | 'updates:check'
  | 'updates:check-settings'
  | 'updates:download'
  | 'updates:restart'
  | 'updates:reject-version';

export type TaskManagerChannels =
  | 'task:list'
  | 'task:cancel'
  | 'task:remove'
  | 'task:event';

export type CloudExplorerChannels =
  | 'cloudExplorer:listBuckets'
  | 'cloudExplorer:listObjects'
  | 'cloudExplorer:getFolderMetadata'
  | 'cloudExplorer:getDownloadUrl'
  | 'cloudExplorer:testConnection'
  | 'cloudExplorer:previewData'
  | 'cloudExplorer:uploadFile'
  | 'cloudExplorer:uploadFolder'
  | 'cloudExplorer:createBucket'
  | 'cloudExplorer:deleteObject'
  | 'cloudExplorer:uploadProgress'
  | 'cloudExplorer:createFolder'
  | 'cloudExplorer:deleteBucket'
  | 'cloudExplorer:downloadObject'
  | 'cloudExplorer:downloadFolder';

export type DuckLakeChannels =
  // Extension Management
  | 'ducklake:extension:load'
  | 'ducklake:extension:verify'

  // Instance Management
  | 'ducklake:instance:list'
  | 'ducklake:instance:get'
  | 'ducklake:instance:create'
  | 'ducklake:instance:update'
  | 'ducklake:instance:delete'
  | 'ducklake:instance:health'

  // Instance Attachment (new terminology matching DuckLake SQL)
  | 'ducklake:instance:attach'
  | 'ducklake:instance:detach'

  // Catalog Management (legacy, kept for backward compatibility)
  | 'ducklake:catalog:connect'
  | 'ducklake:catalog:disconnect'
  | 'ducklake:catalog:test'

  // Table Management
  | 'ducklake:table:list'
  | 'ducklake:table:get'
  | 'ducklake:table:import'
  | 'ducklake:table:delete'
  | 'ducklake:table:rename'
  | 'ducklake:table:addColumn'
  | 'ducklake:table:dropColumn'
  | 'ducklake:table:renameColumn'
  | 'ducklake:table:alterColumnType'
  | 'ducklake:table:setPartitionedBy'
  | 'ducklake:table:updateRows'
  | 'ducklake:table:deleteRows'
  | 'ducklake:table:upsertRows'
  | 'ducklake:table:getDetails' // Phase 8b: Table Detail View

  // Snapshot Management
  | 'ducklake:snapshot:list'
  | 'ducklake:instance:listSnapshots'
  | 'ducklake:snapshot:restore'

  // View Management
  | 'ducklake:view:list'
  | 'ducklake:view:getSchema'

  // Query Execution
  | 'ducklake:query:execute'
  | 'ducklake:query:cancel'

  // Schema Extraction
  | 'ducklake:schema:extract'

  // Maintenance Operations
  | 'ducklake:maintenance:optimize'
  | 'ducklake:maintenance:vacuum'
  | 'ducklake:maintenance:checkpoint'
  | 'ducklake:maintenance:status'

  // Storage Management
  | 'ducklake:storage:stats'
  | 'ducklake:storage:validate'

  // Cloud Connection Management
  | 'ducklake:connection:list'
  | 'ducklake:connection:get'
  | 'ducklake:connection:create'
  | 'ducklake:connection:test'
  | 'ducklake:connection:acquire'
  | 'ducklake:connection:release';

export type IcebergChannels =
  | 'iceberg:getCapabilities'
  | 'iceberg:list'
  | 'iceberg:get'
  | 'iceberg:create'
  | 'iceberg:update'
  | 'iceberg:delete'
  | 'iceberg:testCatalog'
  | 'iceberg:testStorage'
  | 'iceberg:listStorageBuckets'
  | 'iceberg:testInstance'
  | 'iceberg:listNamespaces'
  | 'iceberg:listTables'
  | 'iceberg:getSchema'
  | 'iceberg:getSnapshots'
  | 'iceberg:previewTable'
  | 'iceberg:importTable'
  | 'iceberg:dropTable'
  | 'iceberg:renameTable'
  | 'iceberg:createNamespace'
  | 'iceberg:dropNamespace'
  | 'iceberg:createMetadataFile'
  | 'iceberg:ensureInstalled';

export type BackupChannels =
  | 'backup:export'
  | 'backup:import'
  | 'backup:import:select'
  | 'backup:import:result';

export type LineageChannels =
  | 'lineage:getUpstream'
  | 'lineage:getDownstream'
  | 'lineage:getFullLineage'
  | 'lineage:getModelMetadata'
  | 'lineage:getColumnLineage'
  | 'lineage:getCurrentModelId'
  | 'language-intel:manifest:version'
  | 'language-intel:models:list'
  | 'language-intel:sources:list'
  | 'language-intel:macros:list'
  | 'language-intel:docs:list'
  | 'language-intel:variables:list'
  | 'language-intel:env-vars:list';

export type NotebookChannels =
  | 'notebooks:list'
  | 'notebooks:get'
  | 'notebooks:create'
  | 'notebooks:update'
  | 'notebooks:rename'
  | 'notebooks:duplicate'
  | 'notebooks:selectImportFile'
  | 'notebooks:peekImportFile'
  | 'notebooks:import'
  | 'notebooks:importAll'
  | 'notebooks:delete'
  | 'notebooks:runCell'
  | 'notebooks:fetchCellPage'
  | 'notebooks:runAll'
  | 'notebooks:archived:list'
  | 'notebooks:archived:restore'
  | 'notebooks:archived:delete'
  | 'notebooks:archived:deleteAll';

export type PythonNotebookChannels =
  // Managed interpreters (python-build-standalone) usable by notebooks
  | 'pythonRuntimes:list'
  | 'pythonRuntimes:install'
  | 'pythonRuntimes:event' // main → renderer (install progress)
  // Python notebooks (.ipynb files, connection scoped)
  | 'pythonNotebooks:list'
  | 'pythonNotebooks:get'
  | 'pythonNotebooks:create'
  | 'pythonNotebooks:update'
  | 'pythonNotebooks:rename'
  | 'pythonNotebooks:duplicate'
  | 'pythonNotebooks:delete'
  | 'pythonNotebooks:export'
  | 'pythonNotebooks:selectImportFile'
  | 'pythonNotebooks:import'
  | 'pythonNotebooks:convertFromSql' // legacy SQL notebook (.json) → .ipynb
  // Per-notebook virtualenv
  | 'pythonNotebooks:env:status'
  | 'pythonNotebooks:env:recreate'
  | 'pythonNotebooks:env:packages:list'
  | 'pythonNotebooks:env:packages:install'
  | 'pythonNotebooks:env:packages:uninstall'
  | 'pythonNotebooks:env:event' // main → renderer
  // Kernel (ipykernel via bridge script)
  | 'pythonNotebooks:kernel:start'
  | 'pythonNotebooks:kernel:execute'
  | 'pythonNotebooks:kernel:interrupt'
  | 'pythonNotebooks:kernel:restart'
  | 'pythonNotebooks:kernel:shutdown'
  | 'pythonNotebooks:kernel:status'
  | 'pythonNotebooks:kernel:event'; // main → renderer

export type AgentChannels =
  | 'agent:run'
  | 'agent:images:select'
  | 'agent:images:preview'
  | 'agent:images:release'
  | 'agent:cancel'
  | 'agent:context-overhead:get'
  | 'agent:tool-call'
  | 'agent:step-start'
  | 'agent:terminal-confirm'
  | 'agent:terminal-resolve'
  | 'agent:terminal:confirm-response'
  | 'agent:editor:read-request'
  | 'agent:editor:update-request'
  | 'agent:editor:read-response'
  | 'agent:editor:update-response'
  | 'agent:editor:query-result'
  | 'agent:editor:run-query'
  | 'agent:editor:query-results-request' // main → renderer: request snapshot
  | 'agent:editor:query-results-response' // renderer → main: send snapshot back
  | 'agent:editor:query-run-result' // renderer → main: push result after agent-triggered run
  | 'agent:analytics:read-request' // main → renderer: read active Analytics editor
  | 'agent:analytics:read-response' // renderer → main
  | 'agent:analytics:update-request' // main → renderer: update active Analytics editor
  | 'agent:analytics:update-response' // renderer → main
  | 'agent:analytics:run-request' // main → renderer: run active Analytics page
  | 'agent:analytics:run-response' // renderer → main
  | 'agent:analytics:query-results-request' // main → renderer: read active Analytics results
  | 'agent:analytics:query-results-response' // renderer → main
  | 'agent:notebook:state-request' // main → renderer
  | 'agent:notebook:state-response' // renderer → main
  | 'agent:notebook:cell-read-request' // main → renderer
  | 'agent:notebook:cell-read-response' // renderer → main
  | 'agent:notebook:cell-add-request' // main → renderer
  | 'agent:notebook:cell-add-response' // renderer → main
  | 'agent:notebook:cell-update-request' // main → renderer
  | 'agent:notebook:cell-update-response' // renderer → main
  | 'agent:notebook:cell-run-request' // main → renderer
  | 'agent:notebook:cell-run-response' // renderer → main
  | 'agent:notebook:cell-result-request' // main → renderer
  | 'agent:notebook:cell-result-response' // renderer → main
  | 'agent:python-notebook:request' // main → renderer: Python notebook agent op
  | 'agent:python-notebook:response' // renderer → main
  | 'agent:context-usage'
  | 'agent:context-compacted'
  | 'agent:tools:list'
  | 'agent:file-mutation:restore'
  | 'agent:file-mutation:release'
  | 'ai-settings:load'
  | 'ai-settings:save'
  | 'ai-settings:file-path';

export type MCPChannels =
  | 'mcp:servers:list'
  | 'mcp:server:connect'
  | 'mcp:server:disconnect'
  | 'mcp:server:tools'
  | 'mcp:config:load'
  | 'mcp:config:save'
  | 'mcp:server:add'
  | 'mcp:server:remove'
  | 'mcp:server:toggle'
  | 'mcp:config:file-path';

export type SkillsChannels =
  | 'skills:list'
  | 'skills:get-directory'
  | 'skills:delete'
  | 'skills:create'
  | 'skills:import';

export type SavedQueriesChannels =
  | 'savedQueries:list'
  | 'savedQueries:create'
  | 'savedQueries:update'
  | 'savedQueries:delete';

export type AnalyticsPagesChannels =
  | 'analyticsPages:list'
  | 'analyticsPages:get'
  | 'analyticsPages:create'
  | 'analyticsPages:update'
  | 'analyticsPages:delete';

export type StaticSiteChannels =
  | 'analytics:static-site:build'
  | 'analytics:static-site:build-progress'
  | 'analytics:static-site:open-folder'
  | 'analytics:static-site:open-preview'
  | 'analytics:static-site:get-state'
  | 'analytics:static-site:pick-folder'
  | 'analytics:static-site:get-default-path'
  | 'analytics:static-site:folder-exists'
  | 'analytics:static-site:delete-build';

export type FlowfileChannels =
  | 'flowfile:install'
  | 'flowfile:uninstall'
  | 'flowfile:getStatus'
  | 'flowfile:start'
  | 'flowfile:stop';

export type DbtChartsChannels =
  | 'dbt-charts:getStatus'
  | 'dbt-charts:install'
  | 'dbt-charts:getProjectState'
  | 'dbt-charts:ensureServer'
  | 'dbt-charts:stopServer'
  | 'dbt-charts:restartServer'
  | 'dbt-charts:getServerStatus'
  | 'dbt-charts:getServerLog'
  | 'dbt-charts:clearServerLog'
  | 'dbt-charts:serverLog'
  | 'dbt-charts:validate'
  | 'dbt-charts:runParse'
  | 'dbt-charts:serverStatus'
  | 'dbt-charts:installLine';

export type PipelineTemplatesChannels =
  | 'pipeline-templates:list'
  | 'pipeline-templates:fetch-content'
  | 'pipeline-templates:apply-zip';

export type SecondBrainChannels =
  | 'second-brain:status'
  | 'second-brain:tree'
  | 'second-brain:read'
  | 'second-brain:write'
  | 'second-brain:search'
  | 'second-brain:archive'
  | 'second-brain:init'
  | 'second-brain:update-preview'
  | 'second-brain:update-apply'
  | 'second-brain:pause'
  | 'second-brain:clear-and-disable'
  | 'second-brain:cancel'
  | 'second-brain:revisions'
  | 'second-brain:revision-read'
  | 'second-brain:restore'
  | 'second-brain:open-wiki-folder'
  | 'second-brain:open-wiki-terminal'
  | 'second-brain:progress';

export type Channels =
  | TestChannels
  | CliChannels
  | ProjectChannels
  | SettingsChannels
  | ConnectorChannels
  | GitChannels
  | UtilChannels
  | ProcessChannels
  | PtyChannels
  | RunnerChannels
  | SecureStorageChannels
  | UpdateChannels
  | CloudExplorerChannels
  | TaskManagerChannels
  | SourcesChannels
  | RosettaCloudChannels
  | AIChannels
  | DuckLakeChannels
  | LineageChannels
  | NotebookChannels
  | PythonNotebookChannels
  | AgentChannels
  | MCPChannels
  | SkillsChannels
  | SavedQueriesChannels
  | AnalyticsPagesChannels
  | StaticSiteChannels
  | FlowfileChannels
  | DbtChartsChannels
  | PipelineTemplatesChannels
  | SecondBrainChannels
  | IcebergChannels
  | BackupChannels
  | ExtensionHostChannels;

export type ConfigureConnectionBody = {
  projectId?: string;
  connection?: ConnectionInput;
  connectionId?: string;
};

export type UpdateConnectionBody = {
  connection: ConnectionModel;
};

export interface UploadFileRequest {
  provider: CloudProvider;
  config: CloudStorageConfig;
  bucketName: string;
  prefix: string;
  localFilePath: string;
  fileName: string;
}

export interface UploadFileResponse {
  success: boolean;
  objectKey: string;
}

export interface UploadFolderRequest {
  provider: CloudProvider;
  config: CloudStorageConfig;
  bucketName: string;
  prefix: string;
  localFolderPath: string;
}

export interface UploadFolderResponse {
  success: boolean;
  uploadedCount: number;
  failedCount: number;
}

export interface CreateBucketRequest {
  provider: CloudProvider;
  config: CloudStorageConfig;
  bucketName: string;
  region?: string;
}

export interface CreateBucketResponse {
  success: boolean;
  bucketName: string;
}

export interface DeleteObjectRequest {
  provider: CloudProvider;
  config: CloudStorageConfig;
  bucketName: string;
  objectKey: string;
  isPrefix: boolean;
}

export interface DeleteObjectResponse {
  success: boolean;
  deletedCount: number;
}

export interface DownloadObjectRequest {
  objectUrl: string;
  destinationPath: string;
  taskId: string;
  label?: string;
}

export interface DownloadFolderRequest {
  provider: CloudProvider;
  config: CloudStorageConfig;
  bucketName: string;
  prefix: string;
  destinationPath: string;
  taskId: string;
}

export interface DownloadObjectResponse {
  success: boolean;
  filePath: string;
}

// Generic long-running background task registry (downloads, uploads, etc.)
// Renderer components subscribe to a task by its unique id, mirroring a
// pub/sub "topic" — the task keeps running in the main process regardless
// of which (if any) renderer component is currently subscribed.
export type TaskStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'error'
  | 'cancelled';

export interface TaskProgress {
  loaded: number;
  total: number;
  percentage: number;
}

export interface TaskRecord {
  id: string;
  type: string;
  label: string;
  status: TaskStatus;
  progress?: TaskProgress;
  startedAt: number;
  finishedAt?: number;
  error?: string;
  cancellable: boolean;
  subject?: string;
}

export interface TaskEvent {
  type: 'created' | 'updated' | 'removed';
  task: TaskRecord;
}

export interface CancelTaskRequest {
  taskId: string;
}

export interface CancelTaskResponse {
  success: boolean;
}

export interface RemoveTaskRequest {
  taskId: string;
}

export interface UploadProgressEvent {
  loaded: number;
  total: number;
  percentage: number;
  // folder upload extras
  fileName?: string;
  fileIndex?: number;
  fileCount?: number;
}

export const UPLOAD_SIZE_LIMIT_BYTES = 5 * 1024 * 1024 * 1024; // 5 GB
export const MULTIPART_THRESHOLD_BYTES = 100 * 1024 * 1024; // 100 MB
export const S3_BATCH_DELETE_LIMIT = 1000;

export interface CreateFolderRequest {
  provider: CloudProvider;
  config: CloudStorageConfig;
  bucketName: string;
  prefix: string;
  folderName: string;
}

export interface CreateFolderResponse {
  success: boolean;
  objectKey: string;
}

export interface DeleteBucketRequest {
  provider: CloudProvider;
  config: CloudStorageConfig;
  bucketName: string;
}

export interface DeleteBucketResponse {
  success: boolean;
}

// ChatGPT subscription sign-in (Plan 71). Tokens never cross IPC; the
// renderer only sees lifecycle events and the signed-in account summary.
export type ChatGptAuthStatus =
  | 'started'
  | 'waiting_for_browser'
  | 'completed'
  | 'cancelled'
  | 'failed';

export type ChatGptAuthEventPayload = {
  correlationId: string;
  status: ChatGptAuthStatus;
  error?: string;
};

export type StartChatGptAuthRequest = {
  correlationId: string;
};

export type StartChatGptAuthResult =
  | {
      ok: true;
      loginId: string;
      email: string | null;
      planType: string | null;
    }
  | { ok: false; message: string };

export type SnowflakeAuthLifecycleEvent =
  | 'started'
  | 'waiting_for_browser'
  | 'completed'
  | 'cancelled'
  | 'failed';

export type SnowflakeAuthEventPayload = {
  correlationId: string;
  status: SnowflakeAuthLifecycleEvent;
  error?: string;
};

export type StartSnowflakeAuthRequest = {
  correlationId: string;
  account: string;
  username: string;
  warehouse: string;
  database: string;
  schema: string;
  role: string;
};
