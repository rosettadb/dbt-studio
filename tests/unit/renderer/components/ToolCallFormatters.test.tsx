import React from 'react';
import { render, screen } from '@testing-library/react';
import {
  renderArguments,
  renderResult,
} from '../../../../src/renderer/components/chat/ToolCallFormatters';
import type {
  ChatToolCall,
  ChatToolCallRenderer,
} from '../../../../src/renderer/components/chat/contributions/types';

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

describe('ToolCallFormatters', () => {
  it('renders persisted arguments for wiki and unknown tools', () => {
    render(
      <>
        {renderArguments(
          call('wiki_update', {
            pageId: 'projects/project-key/index.md',
            rationale: 'Document the active project',
          }),
        )}
      </>,
    );

    expect(screen.getByText(/projects\/project-key\/index\.md/u)).toBeTruthy();
    expect(screen.getByText(/Document the active project/u)).toBeTruthy();
  });

  it('states when a tool genuinely has no arguments', () => {
    const renderer: ChatToolCallRenderer = {
      id: 'test.status',
      tools: ['wiki_status'],
      renderArguments: () => <span>from the renderer</span>,
    };
    render(<>{renderArguments(call('wiki_status', {}), renderer)}</>);

    expect(screen.getByText('No arguments provided')).toBeTruthy();
    expect(screen.queryByText('from the renderer')).toBeNull();
  });

  it('renders a structured tool error message instead of object coercion', () => {
    render(
      <>
        {renderResult(
          call(
            'wiki_read',
            {},
            {
              ok: false,
              error: {
                code: 'NOT_FOUND',
                message: 'Wiki Memory page not found.',
              },
            },
          ),
        )}
      </>,
    );

    expect(
      screen.getByText('NOT_FOUND: Wiki Memory page not found.'),
    ).toBeTruthy();
    expect(screen.queryByText('[object Object]')).toBeNull();
  });

  it("shows what the tool's renderer gives for its arguments and result", () => {
    const renderer: ChatToolCallRenderer = {
      id: 'test.greet',
      tools: ['greet'],
      renderArguments: (toolCall) => (
        <span>To: {String(toolCall.args.to)}</span>
      ),
      renderResult: (toolCall) => (
        <span>Said: {(toolCall.result as { said: string }).said}</span>
      ),
    };
    const greeting = call('greet', { to: 'Ada' }, { said: 'hello Ada' });
    render(
      <>
        {renderArguments(greeting, renderer)}
        {renderResult(greeting, renderer)}
      </>,
    );

    expect(screen.getByText('To: Ada')).toBeTruthy();
    expect(screen.getByText('Said: hello Ada')).toBeTruthy();
  });

  it('falls back to the general display where the renderer has nothing to show', () => {
    const renderer: ChatToolCallRenderer = {
      id: 'test.greet',
      tools: ['greet'],
      renderArguments: () => undefined,
      renderResult: () => undefined,
    };
    const greeting = call('greet', { to: 'Ada' }, { message: 'Greeted Ada' });
    render(
      <>
        {renderArguments(greeting, renderer)}
        {renderResult(greeting, renderer)}
      </>,
    );

    expect(screen.getByText(/"to": "Ada"/u)).toBeTruthy();
    expect(screen.getByText('Greeted Ada')).toBeTruthy();
  });

  it('keeps the row readable when the display of a tool throws', () => {
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {});
    const renderer: ChatToolCallRenderer = {
      id: 'test.broken',
      tools: ['greet'],
      renderResult: () => {
        throw new Error('unexpected result shape');
      },
    };
    render(
      <>
        {renderResult(
          call('greet', { to: 'Ada' }, { success: true }),
          renderer,
        )}
      </>,
    );

    expect(screen.getByText('Completed successfully')).toBeTruthy();
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });

  it('shows nothing for a call that has no result yet', () => {
    const { container } = render(
      <>{renderResult(call('greet', { to: 'Ada' }))}</>,
    );

    expect(container.textContent).toBe('');
  });
});
