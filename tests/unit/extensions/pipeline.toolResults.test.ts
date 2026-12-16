import { collectChangedFiles } from '../../../src/renderer/components/chat/toolFileChanges';
import type { ChatToolCall } from '../../../src/extensionApi/renderer';
import {
  getSuccessfulPipelineMutation,
  pipelineFileChange,
  resolveProjectMutationPath,
} from '../../../src/extensions/pipeline/renderer/pipelineToolResults';

const call = (
  toolName: string,
  result: unknown,
  status: ChatToolCall['status'] = 'done',
): ChatToolCall => ({
  id: `${toolName}-1`,
  toolName,
  args: {},
  result,
  status,
});

describe('pipeline tool result presentation policy', () => {
  it('extracts only successful pipeline-file mutations', () => {
    expect(
      getSuccessfulPipelineMutation('studio_pipeline_generate', {
        success: true,
        mutation: 'pipeline-file-written',
        path: 'rosetta/pipelines/nested/new.yml',
        created: true,
        linesAdded: 12,
        linesRemoved: 0,
      }),
    ).toEqual({
      relativePath: 'rosetta/pipelines/nested/new.yml',
      added: 12,
      removed: 0,
      created: true,
      previousContent: undefined,
    });
    expect(
      getSuccessfulPipelineMutation('studio_pipeline_update', {
        success: false,
        code: 'STALE_CONTENT',
        stale: true,
      }),
    ).toBeNull();
    expect(
      getSuccessfulPipelineMutation('writeFile', {
        success: true,
        path: 'rosetta/pipelines/new.yml',
      }),
    ).toBeNull();
  });

  it('resolves canonical and legacy paths inside the selected project', () => {
    expect(
      resolveProjectMutationPath(
        '/projects/demo',
        'rosetta/pipelines/nested/new.yml',
      ),
    ).toBe('/projects/demo/rosetta/pipelines/nested/new.yml');
    expect(
      resolveProjectMutationPath('/projects/demo', '.rosetta/legacy.yaml'),
    ).toBe('/projects/demo/.rosetta/legacy.yaml');
  });

  it.each([
    '../outside.yml',
    '/tmp/outside.yml',
    'rosetta/pipelines/../outside.yml',
    'models/not-a-pipeline.yml',
    'rosetta/pipelines/not-yaml.txt',
    'rosetta\\pipelines\\outside.yml',
  ])('rejects an untrusted mutation path: %s', (relativePath) => {
    expect(
      resolveProjectMutationPath('/projects/demo', relativePath),
    ).toBeNull();
    expect(
      pipelineFileChange(
        call('studio_pipeline_generate', {
          success: true,
          mutation: 'pipeline-file-written',
          path: relativePath,
          created: true,
        }),
        '/projects/demo',
      ),
    ).toBeNull();
  });

  it('tracks creates for deletion and updates for restoration on discard', () => {
    // As the chat's "Files With Changes" box collects them.
    const renderers = [
      {
        id: 'pipeline.write',
        tools: ['studio_pipeline_generate', 'studio_pipeline_update'],
        fileChange: pipelineFileChange,
      },
    ];
    expect(
      collectChangedFiles(renderers, '/projects/demo', [
        call('studio_pipeline_generate', {
          success: true,
          mutation: 'pipeline-file-written',
          path: 'rosetta/pipelines/nightly.yml',
          created: true,
          linesAdded: 1,
          linesRemoved: 1,
        }),
        call('studio_pipeline_generate', {
          success: true,
          mutation: 'pipeline-file-written',
          path: 'rosetta/pipelines/nightly.yml',
          created: true,
          linesAdded: 3,
          linesRemoved: 2,
        }),
        call('studio_pipeline_update', {
          success: true,
          mutation: 'pipeline-file-written',
          path: 'rosetta/pipelines/existing.yml',
          created: false,
          previousContent: 'name: original\njobs: []\n',
          linesAdded: 4,
          linesRemoved: 1,
        }),
        call('studio_pipeline_generate', { success: false, stale: true }),
        call(
          'studio_pipeline_generate',
          {
            success: true,
            mutation: 'pipeline-file-written',
            path: 'rosetta/pipelines/incomplete.yml',
          },
          'running',
        ),
      ]),
    ).toEqual([
      {
        path: '/projects/demo/rosetta/pipelines/nightly.yml',
        added: 3,
        removed: 2,
        discard: { action: 'delete' },
      },
      {
        path: '/projects/demo/rosetta/pipelines/existing.yml',
        added: 4,
        removed: 1,
        discard: {
          action: 'restore',
          content: 'name: original\njobs: []\n',
        },
      },
    ]);
  });
});
