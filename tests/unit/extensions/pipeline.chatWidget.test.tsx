import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import {
  pipelineChatWidget,
  pipelineOfCall,
} from '../../../src/extensions/pipeline/renderer/pipelineChatWidget';
import {
  ChatPreviewProvider,
  type ChatPreviewHost,
} from '../../../src/renderer/components/chat/chatPreviewPanel';
import type {
  ChatToolCall,
  ChatToolWidgetProps,
} from '../../../src/extensionApi/renderer';

jest.mock('react-markdown', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => (
    <span>{children}</span>
  ),
}));
jest.mock('remark-gfm', () => () => undefined);
jest.mock('rehype-raw', () => () => undefined);
jest.mock('rehype-highlight', () => () => undefined);
jest.mock('rehype-sanitize', () => () => undefined);

// The pipeline designer: here it says what it was given.
const mockPipelineView = jest.fn();
jest.mock('../../../src/extensions/pipeline/renderer/PipelineView', () => ({
  PipelineView: (props: { content: string }) => {
    mockPipelineView(props);
    const { content } = props;
    return <div data-testid="pipeline-view">{content}</div>;
  },
}));
const mockOpenFileInIde = jest.fn();
jest.mock('../../../src/renderer/components/chat/useOpenFileInIde', () => ({
  useOpenFileInIde: () => mockOpenFileInIde,
}));

// The card of a pipeline in the full-window chat: which pipeline a call
// read or wrote, its graph in the side panel, the way to its file.

const YAML = 'name: nightly\njobs:\n  - name: load\n';
const PROJECT = '/work/shop';

const callOf = (
  toolName: string,
  args: Record<string, unknown>,
  result: unknown,
): ChatToolCall => ({ id: 'call-1', toolName, args, result, status: 'done' });

const read = callOf(
  'studio_pipeline_read',
  { path: 'rosetta/pipelines/nightly.yml' },
  { success: true, path: 'rosetta/pipelines/nightly.yml', content: YAML },
);

let target: HTMLElement;
beforeEach(() => {
  mockPipelineView.mockClear();
  mockOpenFileInIde.mockClear();
  target = document.createElement('div');
  document.body.appendChild(target);
});
afterEach(() => target.remove());

const hostOf = (shown: boolean): ChatPreviewHost => ({
  available: true,
  target: shown ? target : null,
  ownerKey: shown ? 'call-1' : null,
  setTarget: jest.fn(),
  show: jest.fn(),
  hide: jest.fn(),
});

const renderCard = (call: ChatToolCall, host: ChatPreviewHost) => {
  const props: ChatToolWidgetProps = {
    scope: 'studio',
    toolMode: 'agent',
    isStreaming: false,
    projectPath: PROJECT,
    call,
  };
  return render(
    <ChatPreviewProvider value={host}>
      {/* eslint-disable-next-line react/jsx-props-no-spreading */}
      <pipelineChatWidget.Component {...props} />
    </ChatPreviewProvider>,
  );
};

describe('pipelineOfCall', () => {
  it('is the pipeline a call read, with the YAML it came back with', () => {
    expect(pipelineOfCall(read)).toEqual({
      relativePath: 'rosetta/pipelines/nightly.yml',
      content: YAML,
      written: false,
    });
  });

  it('is the pipeline a call wrote, with the YAML it was given', () => {
    expect(
      pipelineOfCall(
        callOf(
          'studio_pipeline_update',
          { path: 'rosetta/pipelines/nightly.yml', content: YAML },
          {
            success: true,
            mutation: 'pipeline-file-written',
            path: 'rosetta/pipelines/nightly.yml',
          },
        ),
      ),
    ).toEqual({
      relativePath: 'rosetta/pipelines/nightly.yml',
      content: YAML,
      written: true,
    });
  });

  it('is nothing for a call that failed or has no pipeline', () => {
    expect(
      pipelineOfCall(
        callOf(
          'studio_pipeline_read',
          { path: 'rosetta/pipelines/x.yml' },
          { success: false, code: 'NOT_FOUND', error: 'No such pipeline' },
        ),
      ),
    ).toBeNull();
    // Ask mode answers a write tool with an error and no `success`
    expect(
      pipelineOfCall(
        callOf(
          'studio_pipeline_generate',
          { path: 'rosetta/pipelines/x.yml', content: YAML },
          { error: 'Not available in Ask mode' },
        ),
      ),
    ).toBeNull();
  });
});

describe('the card of a pipeline', () => {
  it('is for the full-window chat only, and not for the list of pipelines', () => {
    const chat = { toolMode: 'agent' as const, isStreaming: false };
    expect(pipelineChatWidget.when?.({ ...chat, scope: 'studio' })).toBe(true);
    expect(pipelineChatWidget.when?.({ ...chat, scope: 'project' })).toBe(
      false,
    );
    expect(pipelineChatWidget.tools).not.toContain('studio_pipeline_list');
  });

  it('names the pipeline and never shows its YAML in the conversation', () => {
    const host = hostOf(false);
    const { container } = renderCard(read, host);

    expect(screen.getByText('rosetta/pipelines/nightly.yml')).toBeTruthy();
    expect(container.textContent).not.toContain('jobs:');
    expect(mockPipelineView).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole('button', { name: 'Open in the side panel' }),
    );
    expect(host.show).toHaveBeenCalledWith('call-1');
  });

  it('draws the pipeline read-only in the side panel, as the call had it', () => {
    renderCard(read, hostOf(true));

    expect(within(target).getByTestId('pipeline-view').textContent).toBe(YAML);
    // Content only: no save, no run, no edit
    expect(mockPipelineView).toHaveBeenLastCalledWith({ content: YAML });
    expect(
      within(target).getByText(
        'rosetta/pipelines/nightly.yml · as the assistant read it',
      ),
    ).toBeTruthy();
  });

  it('opens the pipeline file in the project screen', () => {
    renderCard(read, hostOf(false));

    fireEvent.click(screen.getByRole('button', { name: 'Open in IDE' }));

    expect(mockOpenFileInIde).toHaveBeenCalledWith(
      `${PROJECT}/rosetta/pipelines/nightly.yml`,
    );
  });

  it('is left out for a call that failed', () => {
    const { container } = renderCard(
      callOf(
        'studio_pipeline_read',
        { path: 'rosetta/pipelines/x.yml' },
        { success: false, error: 'No such pipeline' },
      ),
      hostOf(false),
    );

    expect(container.textContent).toBe('');
  });
});
