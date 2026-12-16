import {
  collectChangedFiles,
  fileWriteToolChange,
  partitionDiscardResults,
  resolveProjectFileMutationPath,
  toolCallFileChange,
} from '../../../../src/renderer/components/chat/toolFileChanges';
import type {
  ChatToolCall,
  ChatToolCallRenderer,
} from '../../../../src/renderer/components/chat/contributions/types';

const projectPath = '/projects/demo';

const call = (
  toolName: string,
  args: Record<string, unknown>,
  result: unknown,
  status: ChatToolCall['status'] = 'done',
): ChatToolCall => ({ id: `${toolName}-1`, toolName, args, result, status });

const writeRenderer: ChatToolCallRenderer = {
  id: 'test.write',
  tools: ['writeFile'],
  fileChange: fileWriteToolChange,
};

describe('files the tool calls of a run changed', () => {
  it('canonicalizes relative and absolute agent-written file paths', () => {
    const expected = '/projects/demo/models/intermediate/orders.sql';
    expect(
      resolveProjectFileMutationPath(
        projectPath,
        'models/intermediate/orders.sql',
      ),
    ).toBe(expected);
    expect(resolveProjectFileMutationPath(projectPath, expected)).toBe(
      expected,
    );
    expect(
      resolveProjectFileMutationPath(projectPath, '../outside/orders.sql'),
    ).toBeNull();
    expect(
      resolveProjectFileMutationPath(projectPath, '/other/orders.sql'),
    ).toBeNull();
  });

  it('does not treat rejected generic writes as changed files', () => {
    expect(
      fileWriteToolChange(
        call(
          'writeFile',
          { filePath: 'models/a.sql' },
          { error: 'Pipeline writes require the dedicated tool' },
        ),
        projectPath,
      ),
    ).toBeNull();
    expect(
      fileWriteToolChange(
        call(
          'writeFile',
          { filePath: 'models/a.sql' },
          { success: true, created: true },
          'running',
        ),
        projectPath,
      ),
    ).toBeNull();
    expect(
      fileWriteToolChange(
        call(
          'writeFile',
          { filePath: '/other/a.sql' },
          { success: true, created: true },
        ),
        projectPath,
      ),
    ).toBeNull();
  });

  it('says how a successful generic write is discarded', () => {
    expect(
      fileWriteToolChange(
        call(
          'writeFile',
          { filePath: 'models/new.sql' },
          { success: true, created: true, linesAdded: 4, linesRemoved: 0 },
        ),
        projectPath,
      ),
    ).toEqual({
      path: '/projects/demo/models/new.sql',
      added: 4,
      removed: 0,
      discard: { action: 'delete' },
    });
    expect(
      fileWriteToolChange(
        call(
          'writeFile',
          { path: '/projects/demo/models/old.sql' },
          {
            success: true,
            created: false,
            mutationId: 'opaque-id',
            linesAdded: 2,
            linesRemoved: 1,
          },
        ),
        projectPath,
      ),
    ).toEqual({
      path: '/projects/demo/models/old.sql',
      added: 2,
      removed: 1,
      discard: { action: 'rollback', mutationId: 'opaque-id' },
    });
    // A write that says neither is a change nobody can take back.
    expect(
      fileWriteToolChange(
        call(
          'writeFile',
          { filePath: 'models/a.sql' },
          { success: true, bytesWritten: 20 },
        ),
        projectPath,
      ),
    ).toEqual({
      path: '/projects/demo/models/a.sql',
      added: 0,
      removed: 0,
      discard: undefined,
    });
  });

  it('asks the renderer registered for the tool which file a call wrote', () => {
    const written = call(
      'writeFile',
      { filePath: 'models/new.sql' },
      { success: true, created: true },
    );
    expect(
      toolCallFileChange([writeRenderer], written, projectPath)?.path,
    ).toBe('/projects/demo/models/new.sql');
    // A tool nobody describes writes no file as far as the chat knows.
    expect(
      toolCallFileChange(
        [writeRenderer],
        { ...written, toolName: 'somebodyElsesWrite' },
        projectPath,
      ),
    ).toBeNull();
    expect(toolCallFileChange([], written, projectPath)).toBeNull();
  });

  it('lists one entry per file: the last line counts, the first way back', () => {
    expect(
      collectChangedFiles([writeRenderer], projectPath, [
        call(
          'writeFile',
          { filePath: 'models/new.sql' },
          { success: true, created: true, linesAdded: 1, linesRemoved: 0 },
        ),
        // Written again in the same run: still a file the run created.
        call(
          'writeFile',
          { filePath: 'models/new.sql' },
          {
            success: true,
            created: false,
            mutationId: 'second-write',
            linesAdded: 3,
            linesRemoved: 1,
          },
        ),
        call(
          'writeFile',
          { filePath: 'models/old.sql' },
          {
            success: true,
            created: false,
            mutationId: 'opaque-id',
            linesAdded: 2,
            linesRemoved: 2,
          },
        ),
        // Cannot be taken back, so it is not offered.
        call(
          'writeFile',
          { filePath: 'models/untracked.sql' },
          { success: true, bytesWritten: 20 },
        ),
        call('writeFile', { filePath: 'models/failed.sql' }, { error: 'no' }),
      ]),
    ).toEqual([
      {
        path: '/projects/demo/models/new.sql',
        added: 3,
        removed: 1,
        discard: { action: 'delete' },
      },
      {
        path: '/projects/demo/models/old.sql',
        added: 2,
        removed: 2,
        discard: { action: 'rollback', mutationId: 'opaque-id' },
      },
    ]);
  });

  it('retains only failed discard operations for retry', () => {
    const files = [
      {
        path: '/projects/demo/models/created.sql',
        added: 1,
        removed: 0,
        discard: { action: 'delete' as const },
      },
      {
        path: '/projects/demo/models/updated.sql',
        added: 1,
        removed: 1,
        discard: {
          action: 'rollback' as const,
          mutationId: 'opaque-id',
        },
      },
    ];
    const result = partitionDiscardResults(files, [
      { status: 'fulfilled', value: undefined },
      { status: 'rejected', reason: new Error('restore failed') },
    ]);

    expect(result.successfulFiles).toEqual([files[0]]);
    expect(result.failedFiles).toEqual([files[1]]);
  });
});
