import React from 'react';
import { render, screen } from '@testing-library/react';
import { ToolCallRow } from '../../../src/renderer/components/chat/ToolCallRow';
import {
  renderArguments,
  renderResult,
} from '../../../src/renderer/components/chat/ToolCallFormatters';
import { chatToolCallRenderers } from '../../../src/renderer/components/chat/contributions';
import type { ChatToolCall } from '../../../src/extensionApi/renderer';
import {
  pipelineReadToolCalls,
  pipelineWriteToolCalls,
} from '../../../src/extensions/pipeline/renderer/pipelineToolCalls';

jest.mock('react-markdown', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => (
    <span>{children}</span>
  ),
}));
jest.mock('remark-gfm', () => () => undefined);
jest.mock('rehype-highlight', () => () => undefined);

const call = (
  toolName: string,
  args: Record<string, unknown>,
  result?: unknown,
): ChatToolCall => ({
  id: `${toolName}-1`,
  toolName,
  args,
  result,
  status: 'done',
});

describe('how the chat shows the pipeline tools', () => {
  it('renders pipeline reads without exposing YAML or content hashes', () => {
    const read = call(
      'studio_pipeline_read',
      { path: 'rosetta/pipelines/nightly.yml' },
      {
        success: true,
        path: 'rosetta/pipelines/nightly.yml',
        bytes: 128,
        valid: true,
        content: 'name: secret-pipeline',
        contentHash: 'a'.repeat(64),
        issues: [],
        warnings: [],
      },
    );
    render(
      <>
        {renderArguments(read, pipelineReadToolCalls)}
        {renderResult(read, pipelineReadToolCalls)}
      </>,
    );

    expect(
      screen.getAllByText(/rosetta\/pipelines\/nightly\.yml/u),
    ).toHaveLength(2);
    expect(screen.getByText(/128 bytes.*valid/u)).toBeTruthy();
    expect(screen.queryByText(/secret-pipeline/u)).toBeNull();
    expect(screen.queryByText('a'.repeat(64))).toBeNull();
  });

  it('bounds pipeline lists and validation diagnostics', () => {
    render(
      <>
        {renderResult(
          call(
            'studio_pipeline_list',
            {},
            {
              success: true,
              count: 24,
              pipelines: Array.from({ length: 24 }, (_, index) => ({
                path: `rosetta/pipelines/${index}.yml`,
              })),
            },
          ),
          pipelineReadToolCalls,
        )}
        {renderResult(
          call(
            'studio_pipeline_update',
            { path: 'rosetta/pipelines/nightly.yml' },
            {
              success: false,
              code: 'INVALID_PIPELINE',
              error: 'Pipeline validation failed',
              issues: Array.from({ length: 8 }, (_, index) => ({
                message: `Issue ${index}`,
              })),
            },
          ),
          pipelineWriteToolCalls,
        )}
      </>,
    );

    expect(screen.getByText('More pipelines omitted')).toBeTruthy();
    expect(screen.queryByText('rosetta/pipelines/20.yml')).toBeNull();
    expect(screen.getByText('More diagnostics omitted')).toBeTruthy();
    expect(screen.queryByText('Issue 5')).toBeNull();
  });

  it('renders stale pipeline updates concisely', () => {
    render(
      <>
        {renderResult(
          call(
            'studio_pipeline_update',
            { path: 'rosetta/pipelines/nightly.yml' },
            {
              success: false,
              code: 'STALE_CONTENT',
              error: 'Pipeline changed since it was read',
              stale: true,
            },
          ),
          pipelineWriteToolCalls,
        )}
      </>,
    );

    expect(
      screen.getByText(/Pipeline changed since it was read/u),
    ).toBeTruthy();
  });

  it('removes YAML source excerpts from persisted diagnostics', () => {
    render(
      <>
        {renderResult(
          call(
            'studio_pipeline_read',
            { path: 'rosetta/pipelines/malformed.yml' },
            {
              success: true,
              path: 'rosetta/pipelines/malformed.yml',
              bytes: 191,
              valid: false,
              issues: [
                {
                  path: '$',
                  message:
                    'missed comma between flow collection entries (8:7)\n 7 | args: { command: run\n 8 | - name: step2\n-----^',
                },
              ],
              warnings: [],
            },
          ),
          pipelineReadToolCalls,
        )}
      </>,
    );

    expect(
      screen.getByText('missed comma between flow collection entries (8:7)'),
    ).toBeTruthy();
    expect(screen.queryByText(/args: \{ command: run/u)).toBeNull();
    expect(screen.queryByText(/\^/u)).toBeNull();
  });

  it('renders bounded plugin warning strings', () => {
    render(
      <>
        {renderResult(
          call(
            'studio_pipeline_read',
            { path: 'rosetta/pipelines/compatibility.yml' },
            {
              success: true,
              path: 'rosetta/pipelines/compatibility.yml',
              bytes: 120,
              valid: true,
              issues: [],
              warnings: [
                'jobs.0.steps.0.plugin: Unknown plugin "future@v2"; preserve existing data',
              ],
            },
          ),
          pipelineReadToolCalls,
        )}
      </>,
    );

    expect(
      screen.getByText(/Unknown plugin "future@v2"; preserve existing data/u),
    ).toBeTruthy();
    expect(screen.queryByText('Pipeline warning')).toBeNull();
  });

  it('never mounts raw pipeline tool details in the row of a call', () => {
    const registration = chatToolCallRenderers.add(pipelineReadToolCalls);
    const { unmount } = render(
      <ToolCallRow
        isExpanded
        toolCall={{
          id: 'pipeline-read-1',
          toolName: 'studio_pipeline_read',
          status: 'done',
          args: { path: 'rosetta/pipelines/nightly.yml' },
          result: {
            success: true,
            path: 'rosetta/pipelines/nightly.yml',
            bytes: 42,
            valid: true,
            content: 'name: raw-secret-yaml',
            contentHash: 'b'.repeat(64),
            issues: [],
            warnings: [],
          },
        }}
      />,
    );

    expect(screen.getByText('Read pipeline')).toBeTruthy();
    expect(screen.queryByText(/raw-secret-yaml/u)).toBeNull();
    expect(screen.queryByText('b'.repeat(64))).toBeNull();
    unmount();
    registration.dispose();
  });
});
