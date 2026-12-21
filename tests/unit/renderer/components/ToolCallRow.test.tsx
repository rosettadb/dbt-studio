import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ToolCallRow } from '../../../../src/renderer/components/chat/ToolCallRow';
import { ChatToolCallGroup } from '../../../../src/renderer/components/chat/ChatToolCallGroup';
import { chatToolCallRenderers } from '../../../../src/renderer/components/chat/contributions';

jest.mock('react-markdown', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => (
    <span>{children}</span>
  ),
}));
jest.mock('remark-gfm', () => () => undefined);
jest.mock('rehype-highlight', () => () => undefined);

describe('ToolCallRow', () => {
  it('shows a tool nobody describes by its name, with its arguments and raw result', () => {
    render(
      <ToolCallRow
        isExpanded
        toolCall={{
          id: 'call-1',
          toolName: 'acme_lookup',
          status: 'done',
          args: { term: 'orders' },
          result: { success: true, rows: 3, secret: 'visible-in-raw' },
        }}
      />,
    );

    expect(screen.getByText('Used acme_lookup')).toBeTruthy();
    expect(screen.getByText(/"term": "orders"/u)).toBeTruthy();
    expect(screen.getByText('Completed successfully')).toBeTruthy();
    // The raw result is one click away
    expect(screen.getByText(/visible-in-raw/u)).toBeTruthy();
  });

  it("shows Studio's own tools the way Studio registered them", () => {
    render(
      <ToolCallRow
        toolCall={{
          id: 'call-2',
          toolName: 'pathExists',
          status: 'done',
          args: { path: 'models/orders.sql' },
          result: { exists: true },
        }}
      />,
    );

    expect(screen.getByText('Checked path')).toBeTruthy();
    expect(screen.queryByText('Used pathExists')).toBeNull();
  });

  it('shows a call that only switched its tool set on as a grey step, not as done or failed', () => {
    const { rerender } = render(
      <ToolCallRow
        toolCall={{
          id: 'call-3',
          toolName: 'pathExists',
          status: 'done',
          args: { path: 'models/orders.sql' },
          result: {
            ok: false,
            error:
              'pathExists was not run: the Project tools were not switched on.',
            switchedOnToolset: 'Project',
          },
        }}
      />,
    );

    const line = screen.getByText('Loaded the Project tools');
    expect(line).toBeTruthy();
    expect(screen.queryByText(/Failed|Checked path/u)).toBeNull();
    expect(screen.queryByTestId('CheckCircleOutlineIcon')).toBeNull();

    // The same call once it ran: its own line, with the check
    rerender(
      <ToolCallRow
        toolCall={{
          id: 'call-3',
          toolName: 'pathExists',
          status: 'done',
          args: { path: 'models/orders.sql' },
          result: { exists: true },
        }}
      />,
    );
    expect(screen.getByText('Checked path')).toBeTruthy();
    expect(screen.getByTestId('CheckCircleOutlineIcon')).toBeTruthy();
  });

  it('takes the line, the details and the raw result from a registered renderer, until it is removed', () => {
    const registration = chatToolCallRenderers.add({
      id: 'acme.lookup',
      tools: ['acme_lookup'],
      hideRawResult: true,
      summary: (call) => ({ label: `Looked up ${String(call.args.term)}` }),
      renderArguments: (call) => <span>Term: {String(call.args.term)}</span>,
      renderResult: (call) => (
        <span>{(call.result as { rows: number }).rows} rows</span>
      ),
    });
    const toolCall = {
      id: 'call-3',
      toolName: 'acme_lookup',
      status: 'done' as const,
      args: { term: 'orders' },
      result: { success: true, rows: 3, secret: 'never-shown' },
    };
    const { unmount } = render(<ToolCallRow isExpanded toolCall={toolCall} />);

    expect(screen.getByText('Looked up orders')).toBeTruthy();
    expect(screen.getByText('Term: orders')).toBeTruthy();
    fireEvent.click(screen.getByText('3 rows'));
    expect(screen.queryByText(/never-shown/u)).toBeNull();

    unmount();
    registration.dispose();
    render(<ToolCallRow isExpanded toolCall={toolCall} />);

    expect(screen.getByText('Used acme_lookup')).toBeTruthy();
    expect(screen.getByText(/never-shown/u)).toBeTruthy();
  });
});

describe('ChatToolCallGroup', () => {
  const switchedOn = (id: string) => ({
    id,
    toolName: 'writeFile',
    status: 'done' as const,
    args: { path: `models/${id}.sql` },
    result: {
      ok: false,
      error: 'writeFile was not run: the Project tools were not switched on.',
      switchedOnToolset: 'Project',
    },
  });

  it('shows no check on folded calls that only switched their tool set on', () => {
    const { rerender } = render(
      <ChatToolCallGroup calls={[switchedOn('a'), switchedOn('b')]} />,
    );

    expect(screen.getByText('Used 2 tools')).toBeTruthy();
    expect(screen.queryByTestId('CheckCircleOutlineIcon')).toBeNull();

    // One of them ran and worked: the check is back
    rerender(
      <ChatToolCallGroup
        calls={[
          switchedOn('a'),
          {
            id: 'c',
            toolName: 'pathExists',
            status: 'done',
            args: { path: 'models/c.sql' },
            result: { exists: true },
          },
        ]}
      />,
    );
    expect(screen.getByTestId('CheckCircleOutlineIcon')).toBeTruthy();
  });
});
