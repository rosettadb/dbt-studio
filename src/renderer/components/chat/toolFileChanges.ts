import type {
  ChatFileChangeDiscard,
  ChatToolCall,
  ChatToolCallRenderer,
  ChatToolFileChange,
} from './contributions/types';
import { findToolCallRenderer } from './contributions/registry';

/** A file under "Files With Changes": a change that can be discarded. */
export interface ChatChangedFile {
  path: string;
  added: number;
  removed: number;
  discard: ChatFileChangeDiscard;
}

export const partitionDiscardResults = (
  files: ChatChangedFile[],
  results: PromiseSettledResult<unknown>[],
): {
  successfulFiles: ChatChangedFile[];
  failedFiles: ChatChangedFile[];
} =>
  files.reduce(
    (partition, file, index) => {
      if (results[index]?.status === 'fulfilled') {
        partition.successfulFiles.push(file);
      } else {
        partition.failedFiles.push(file);
      }
      return partition;
    },
    {
      successfulFiles: [] as ChatChangedFile[],
      failedFiles: [] as ChatChangedFile[],
    },
  );

/**
 * The absolute path of a file a tool named, when it is inside the project:
 * `candidatePath` may be absolute or relative to the project. Null for a
 * path outside the project or one with `.` / `..` segments.
 */
export function resolveProjectFileMutationPath(
  projectPath: string,
  candidatePath: string,
): string | null {
  if (!projectPath || !candidatePath || candidatePath.includes('\0')) {
    return null;
  }
  const normalizedProject = projectPath
    .replace(/\\/gu, '/')
    .replace(/\/+$/u, '');
  const normalizedCandidate = candidatePath.replace(/\\/gu, '/');
  const isAbsolute =
    normalizedCandidate.startsWith('/') ||
    /^[a-z]:\//iu.test(normalizedCandidate);
  const relativePath = isAbsolute
    ? normalizedCandidate.slice(normalizedProject.length).replace(/^\/+/, '')
    : normalizedCandidate;
  if (
    isAbsolute &&
    normalizedCandidate !== normalizedProject &&
    !normalizedCandidate.startsWith(`${normalizedProject}/`)
  ) {
    return null;
  }
  const segments = relativePath.split('/');
  if (
    segments.length === 0 ||
    segments.some((segment) => !segment || segment === '.' || segment === '..')
  ) {
    return null;
  }
  const separator = projectPath.includes('\\') ? '\\' : '/';
  return `${projectPath.replace(/[\\/]+$/u, '')}${separator}${segments.join(
    separator,
  )}`;
}

/**
 * The file a finished call of a general file-writing tool wrote (`writeFile`
 * and tools with the same arguments and result), or null. Used as the
 * `fileChange` of their renderers.
 */
export const fileWriteToolChange = (
  call: ChatToolCall,
  projectPath: string,
): ChatToolFileChange | null => {
  const result = call.result as Record<string, unknown> | null | undefined;
  if (
    call.status !== 'done' ||
    !result ||
    typeof result !== 'object' ||
    result.success !== true
  ) {
    return null;
  }
  const candidatePath = call.args?.filePath || call.args?.path;
  const path =
    typeof candidatePath === 'string'
      ? resolveProjectFileMutationPath(projectPath, candidatePath)
      : null;
  if (!path) return null;

  let discard: ChatFileChangeDiscard | undefined;
  if (result.created === true) {
    discard = { action: 'delete' };
  } else if (
    result.created === false &&
    typeof result.mutationId === 'string'
  ) {
    discard = { action: 'rollback', mutationId: result.mutationId };
  }
  return {
    path,
    added: typeof result.linesAdded === 'number' ? result.linesAdded : 0,
    removed: typeof result.linesRemoved === 'number' ? result.linesRemoved : 0,
    discard,
  };
};

/** The project file a tool call wrote, as its renderer reports it. */
export const toolCallFileChange = (
  renderers: ReadonlyArray<ChatToolCallRenderer>,
  call: ChatToolCall,
  projectPath: string,
): ChatToolFileChange | null =>
  findToolCallRenderer(renderers, call.toolName)?.fileChange?.(
    call,
    projectPath,
  ) ?? null;

/**
 * The files the tool calls of a run changed and that can be discarded: one
 * entry per file, with the line counts of its last change and the way to
 * undo its first one (which takes the file back to before the run).
 */
export const collectChangedFiles = (
  renderers: ReadonlyArray<ChatToolCallRenderer>,
  projectPath: string,
  toolCalls: ReadonlyArray<ChatToolCall>,
): ChatChangedFile[] => {
  const latestByPath = new Map<string, ChatChangedFile>();
  toolCalls.forEach((toolCall) => {
    const change = toolCallFileChange(renderers, toolCall, projectPath);
    if (!change) return;
    const discard = latestByPath.get(change.path)?.discard ?? change.discard;
    if (!discard) return;
    latestByPath.set(change.path, {
      path: change.path,
      added: change.added,
      removed: change.removed,
      discard,
    });
  });
  return Array.from(latestByPath.values());
};
