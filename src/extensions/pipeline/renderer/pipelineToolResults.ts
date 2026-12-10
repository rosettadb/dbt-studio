import type {
  ChatToolCall,
  ChatToolFileChange,
} from '../../../extensionApi/renderer';
import { resolveProjectFileMutationPath } from '../../../extensionApi/studio/chatToolFileChanges';

export const PIPELINE_READ_TOOL_NAMES = [
  'studio_pipeline_list',
  'studio_pipeline_read',
] as const;

export const PIPELINE_MUTATION_TOOL_NAMES = [
  'studio_pipeline_generate',
  'studio_pipeline_update',
] as const;

export const isPipelineMutationTool = (toolName: string): boolean =>
  PIPELINE_MUTATION_TOOL_NAMES.includes(
    toolName as (typeof PIPELINE_MUTATION_TOOL_NAMES)[number],
  );

/** What a pipeline tool reports after it wrote a pipeline file, or null. */
export const getSuccessfulPipelineMutation = (
  toolName: string,
  result: unknown,
): {
  relativePath: string;
  added: number;
  removed: number;
  created: boolean;
  previousContent?: string;
} | null => {
  if (
    !isPipelineMutationTool(toolName) ||
    !result ||
    typeof result !== 'object'
  ) {
    return null;
  }
  const value = result as Record<string, unknown>;
  if (
    value.success !== true ||
    value.mutation !== 'pipeline-file-written' ||
    typeof value.path !== 'string'
  ) {
    return null;
  }
  return {
    relativePath: value.path,
    added: typeof value.linesAdded === 'number' ? value.linesAdded : 0,
    removed: typeof value.linesRemoved === 'number' ? value.linesRemoved : 0,
    created: value.created === true,
    previousContent:
      typeof value.previousContent === 'string'
        ? value.previousContent
        : undefined,
  };
};

/**
 * The absolute path of a pipeline file a tool named by its path inside the
 * project, or null when the path is not that of a pipeline file.
 */
export const resolveProjectMutationPath = (
  projectPath: string,
  relativePath: string,
): string | null => {
  if (!projectPath || !relativePath || relativePath.includes('\\')) return null;
  const segments = relativePath.split('/');
  if (
    relativePath.startsWith('/') ||
    segments.some((segment) => !segment || segment === '.' || segment === '..')
  ) {
    return null;
  }
  const isPipelinePath =
    (segments[0] === '.rosetta' && segments.length >= 2) ||
    (segments[0] === 'rosetta' &&
      segments[1] === 'pipelines' &&
      segments.length >= 3);
  if (!isPipelinePath || !/\.ya?ml$/iu.test(segments[segments.length - 1])) {
    return null;
  }
  return resolveProjectFileMutationPath(projectPath, relativePath);
};

/**
 * The pipeline file a finished pipeline tool call wrote, for the chat's
 * "Files With Changes" box and the project editor: discarding deletes a
 * pipeline the call created and puts back the previous YAML of one it
 * changed.
 */
export const pipelineFileChange = (
  call: ChatToolCall,
  projectPath: string,
): ChatToolFileChange | null => {
  if (call.status !== 'done') return null;
  const mutation = getSuccessfulPipelineMutation(call.toolName, call.result);
  if (!mutation) return null;
  const path = resolveProjectMutationPath(projectPath, mutation.relativePath);
  if (!path) return null;
  let discard: ChatToolFileChange['discard'];
  if (mutation.created) {
    discard = { action: 'delete' };
  } else if (mutation.previousContent !== undefined) {
    discard = { action: 'restore', content: mutation.previousContent };
  }
  return { path, added: mutation.added, removed: mutation.removed, discard };
};
