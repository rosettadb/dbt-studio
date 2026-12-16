import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { notebookToolCalls } from '../../../src/extensions/notebooks/renderer/notebooksToolCalls';
import { notebookCellWidget } from '../../../src/extensions/notebooks/renderer/notebookCellWidget';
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
jest.mock('rehype-highlight', () => () => undefined);

// The output of a cell as the notebook shows it: here each says what it
// was given.
const mockOutputPanel = jest.fn();
jest.mock(
  '../../../src/extensions/notebooks/renderer/notebook/OutputPanel',
  () => ({
    OutputPanel: (props: { output: { data?: unknown } }) => {
      mockOutputPanel(props);
      const { output } = props;
      return (
        <div data-testid="output-panel">{JSON.stringify(output.data)}</div>
      );
    },
  }),
);
jest.mock(
  '../../../src/extensions/notebooks/renderer/notebook/python/PythonCellOutputs',
  () => ({
    PythonCellOutputs: ({ outputs }: { outputs: unknown[] }) => (
      <div data-testid="python-outputs">{JSON.stringify(outputs)}</div>
    ),
  }),
);

const mockInvoke = jest.fn();
jest.mock('../../../src/extensions/notebooks/renderer/ipc', () => ({
  ipc: { invoke: (...args: unknown[]) => mockInvoke(...args) },
}));
const mockSetIsAiWorkspace = jest.fn();
jest.mock('../../../src/renderer/hooks/useAppContext', () => ({
  __esModule: true,
  default: () => ({ setIsAiWorkspace: mockSetIsAiWorkspace }),
}));

// How the chat shows the notebook tools: a line that says what was done,
// and in the full-window chat a card of the cell under the call.

const callOf = (
  toolName: string,
  args: Record<string, unknown> = {},
  result: unknown = { ok: true },
  status: ChatToolCall['status'] = 'done',
): ChatToolCall => ({ id: `call-${toolName}`, toolName, args, result, status });

const lineOf = (call: ChatToolCall): string => {
  const renderer = notebookToolCalls.find((candidate) =>
    candidate.tools.includes(call.toolName),
  );
  return renderer!.summary!(call).label;
};

beforeEach(() => {
  mockInvoke.mockReset();
  mockOutputPanel.mockClear();
  mockSetIsAiWorkspace.mockReset();
});

describe('the lines of the notebook tools', () => {
  it('say what was done, not which tool was used', () => {
    expect(lineOf(callOf('notebooks_list'))).toBe('Listed notebooks');
    expect(
      lineOf(
        callOf('notebooks_create', { name: 'Sales' }, undefined, 'running'),
      ),
    ).toBe('Creating notebook Sales');
    expect(
      lineOf(
        callOf('notebooks_get_state', {}, { ok: true, data: { name: 'Q3' } }),
      ),
    ).toBe('Read notebook Q3');
    expect(
      lineOf(callOf('notebooks_packages_install', { packages: ['pandas'] })),
    ).toBe('Installed pandas');
    expect(lineOf(callOf('notebooks_variables', { name: 'df' }))).toBe(
      'Inspected variable df',
    );
  });

  it('name what the cell holds', () => {
    // A SQL notebook's tool takes `content`
    expect(lineOf(callOf('notebooks_cell_add', { content: 'select 1' }))).toBe(
      'Added SQL cell',
    );
    // A Python notebook's tool says the type
    expect(
      lineOf(
        callOf('notebooks_cell_add', { cellType: 'code', source: 'print(1)' }),
      ),
    ).toBe('Added Python cell');
    expect(
      lineOf(
        callOf('notebooks_cell_update', { cellId: 'a', cellType: 'markdown' }),
      ),
    ).toBe('Updated Markdown cell');
    expect(
      lineOf(
        callOf(
          'notebooks_cell_run',
          { cellId: 'a' },
          { ok: true, data: { type: 'sql', outputs: [], finished: true } },
        ),
      ),
    ).toBe('Ran SQL cell');
    expect(
      lineOf(
        callOf(
          'notebooks_cell_run',
          { cellId: 'a' },
          { ok: true, data: { type: 'code', outputs: [], finished: false } },
        ),
      ),
    ).toBe('Started Python cell');
    // Nothing says what the cell holds
    expect(lineOf(callOf('notebooks_cell_run', { cellId: 'a' }))).toBe(
      'Ran cell',
    );
  });

  it('have a line for every tool of the toolset', () => {
    const shown = notebookToolCalls.flatMap((renderer) => renderer.tools);
    expect(shown.sort()).toEqual(
      [
        'notebooks_list',
        'notebooks_create',
        'notebooks_get_state',
        'notebooks_cell_read',
        'notebooks_cell_result',
        'notebooks_variables',
        'notebooks_packages_list',
        'notebooks_cell_add',
        'notebooks_cell_update',
        'notebooks_cell_run',
        'notebooks_packages_install',
      ].sort(),
    );
  });
});

describe('the card of a cell', () => {
  let location: ReturnType<typeof useLocation> | undefined;
  const LocationProbe = () => {
    location = useLocation();
    return null;
  };

  const renderCard = (call: ChatToolCall) => {
    const props: ChatToolWidgetProps = {
      scope: 'studio',
      toolMode: 'agent',
      isStreaming: false,
      conversationId: 7,
      call,
    };
    return render(
      <MemoryRouter initialEntries={['/app']}>
        <LocationProbe />
        {/* eslint-disable-next-line react/jsx-props-no-spreading */}
        <notebookCellWidget.Component {...props} />
      </MemoryRouter>,
    );
  };

  const added = callOf(
    'notebooks_cell_add',
    { content: 'select * from courses' },
    {
      ok: true,
      data: { cellId: 'cell-9' },
      meta: { connectionId: 'c1', notebookId: 'nb1' },
    },
  );

  it('is for the full-window chat only', () => {
    const chat = { toolMode: 'agent' as const, isStreaming: false };
    expect(notebookCellWidget.when?.({ ...chat, scope: 'studio' })).toBe(true);
    expect(notebookCellWidget.when?.({ ...chat, scope: 'notebooks' })).toBe(
      false,
    );
  });

  it('shows the source of the cell and runs the cell in its notebook', async () => {
    mockInvoke.mockResolvedValue({
      status: 'done',
      kind: 'sql',
      output: {
        type: 'table',
        columns: ['title'],
        data: [{ title: 'Algebra' }],
        totalRows: 1,
      },
    });
    renderCard(added);

    expect(screen.getByText('SQL cell')).toBeTruthy();
    expect(screen.getByText(/select \* from courses/u)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Run cell' }));

    expect(await screen.findByText('Algebra')).toBeTruthy();
    expect(mockInvoke).toHaveBeenCalledTimes(1);
    expect(mockInvoke).toHaveBeenCalledWith('notebooks:chat:cell-run', {
      conversationId: 7,
      connectionId: 'c1',
      notebookId: 'nb1',
      cellId: 'cell-9',
      expectedSource: 'select * from courses',
      confirmed: false,
    });
  });

  it('asks before it runs a cell that changes data', async () => {
    mockInvoke
      .mockResolvedValueOnce({
        status: 'needs-confirmation',
        source: 'delete from courses',
      })
      .mockResolvedValueOnce({
        status: 'done',
        kind: 'sql',
        output: { type: 'empty' },
      });
    renderCard(
      callOf(
        'notebooks_cell_add',
        { content: 'delete from courses' },
        added.result,
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Run cell' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Run' }));

    expect(await screen.findByText('No rows.')).toBeTruthy();
    expect(mockInvoke).toHaveBeenCalledTimes(2);
    expect(mockInvoke.mock.calls[1][1]).toMatchObject({ confirmed: true });
  });

  it('says why a cell did not run', async () => {
    mockInvoke.mockResolvedValue({
      status: 'error',
      error: 'The cell has changed since this message.',
    });
    renderCard(added);

    fireEvent.click(screen.getByRole('button', { name: 'Run cell' }));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'The cell has changed since this message.',
    );
  });

  it('opens the notebook at the cell and leaves the AI workspace', () => {
    renderCard(added);

    fireEvent.click(screen.getByRole('button', { name: 'Open in Notebooks' }));

    expect(location?.pathname).toBe('/app/notebooks');
    expect(location?.state).toEqual({
      open: { connectionId: 'c1', notebookId: 'nb1', cellId: 'cell-9' },
    });
    expect(mockSetIsAiWorkspace).toHaveBeenCalledWith(false);
  });

  it('shows what a run of the assistant came back with, without Run', () => {
    renderCard(
      callOf(
        'notebooks_cell_run',
        { cellId: 'cell-9', connectionId: 'c1', notebookId: 'py-1' },
        {
          ok: true,
          data: {
            cellId: 'cell-9',
            type: 'code',
            status: 'ok',
            finished: true,
            omittedOutputs: 0,
            outputs: [
              {
                kind: 'stream',
                name: 'stdout',
                text: 'hello',
                truncated: false,
              },
              {
                kind: 'dataframe',
                columns: [{ name: 'n', dtype: 'int64' }],
                rows: [[42]],
                totalRows: 1,
                totalColumns: 1,
                truncated: false,
              },
            ],
          },
        },
      ),
    );

    expect(screen.getByText('Python cell')).toBeTruthy();
    expect(screen.getByText('hello')).toBeTruthy();
    expect(screen.getByText('42')).toBeTruthy();
    // The source is not on the card: nothing to run from here
    expect(screen.queryByRole('button', { name: 'Run cell' })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Open in Notebooks' }),
    ).toBeTruthy();
  });

  it('is left out when the call says neither what nor where', () => {
    const { container } = renderCard(
      callOf('notebooks_cell_run', { cellId: 'a' }, { ok: true, data: {} }),
    );

    expect(container.textContent).toBe('');
  });

  describe('in the side panel', () => {
    let target: HTMLElement;
    beforeEach(() => {
      target = document.createElement('div');
      document.body.appendChild(target);
    });
    afterEach(() => target.remove());

    const renderPinned = (call: ChatToolCall) => {
      const host: ChatPreviewHost = {
        available: true,
        target,
        ownerKey: call.id,
        setTarget: jest.fn(),
        show: jest.fn(),
        hide: jest.fn(),
      };
      const props: ChatToolWidgetProps = {
        scope: 'studio',
        toolMode: 'agent',
        isStreaming: false,
        conversationId: 7,
        call,
      };
      return render(
        <MemoryRouter initialEntries={['/app']}>
          <LocationProbe />
          <ChatPreviewProvider value={host}>
            {/* eslint-disable-next-line react/jsx-props-no-spreading */}
            <notebookCellWidget.Component {...props} />
          </ChatPreviewProvider>
        </MemoryRouter>,
      );
    };

    const cellTarget = {
      conversationId: 7,
      connectionId: 'c1',
      notebookId: 'nb1',
      cellId: 'cell-9',
    };

    it('reads the output of a SQL cell from the notebook and shows it as the notebook does', async () => {
      const output = {
        type: 'table',
        columns: ['title'],
        data: [{ title: 'Algebra' }],
        totalRows: 40,
      };
      mockInvoke.mockResolvedValue({ status: 'done', kind: 'sql', output });
      renderPinned(added);
      const panel = within(target);

      expect((await panel.findByTestId('output-panel')).textContent).toBe(
        '[{"title":"Algebra"}]',
      );
      // Read once, and nothing was run
      expect(mockInvoke).toHaveBeenCalledTimes(1);
      expect(mockInvoke).toHaveBeenCalledWith(
        'notebooks:chat:cell-result',
        cellTarget,
      );
      // What the notebook's output panel pages and exports with
      expect(mockOutputPanel).toHaveBeenLastCalledWith({
        compact: true,
        output,
        connectionId: 'c1',
        notebookId: 'nb1',
        cellId: 'cell-9',
        sql: 'select * from courses',
      });
      // The source, and what can be done with the cell
      expect(panel.getByText(/select \* from courses/u)).toBeTruthy();
      expect(panel.getByRole('button', { name: 'Run cell' })).toBeTruthy();
      expect(
        panel.getByRole('button', { name: 'Open in Notebooks' }),
      ).toBeTruthy();
    });

    it('shows the outputs of a Python cell as the notebook holds them', async () => {
      const outputs = [
        { output_type: 'display_data', data: { 'image/png': 'aGk=' } },
      ];
      mockInvoke.mockResolvedValue({
        status: 'done',
        kind: 'python',
        result: { cellId: 'cell-9', outputs: [], omittedOutputs: 0 },
        outputs,
      });
      renderPinned(
        callOf(
          'notebooks_cell_run',
          { cellId: 'cell-9', connectionId: 'c1', notebookId: 'py-1' },
          {
            ok: true,
            data: {
              cellId: 'cell-9',
              type: 'code',
              status: 'ok',
              finished: true,
              omittedOutputs: 0,
              outputs: [{ kind: 'image', mime: 'image/png' }],
            },
          },
        ),
      );

      expect(
        (await within(target).findByTestId('python-outputs')).textContent,
      ).toBe(JSON.stringify(outputs));
    });

    it('keeps what the call came back with when the notebook cannot be read', async () => {
      mockInvoke.mockResolvedValue({
        status: 'error',
        error: 'The notebook is gone.',
      });
      renderPinned(
        callOf(
          'notebooks_cell_result',
          { cellId: 'cell-9', connectionId: 'c1', notebookId: 'nb1' },
          {
            ok: true,
            data: {
              type: 'table',
              columns: ['title'],
              data: [{ title: 'Algebra' }],
            },
          },
        ),
      );
      const panel = within(target);

      // No source on this call: the notebook's panel has nothing to page with
      expect(await panel.findByText('Algebra')).toBeTruthy();
      await Promise.resolve();
      expect(panel.queryByRole('alert')).toBeNull();
      expect(panel.getByText('Algebra')).toBeTruthy();
    });

    it('runs the cell from the panel and shows its new output there', async () => {
      mockInvoke
        .mockResolvedValueOnce({ status: 'done', kind: 'sql', output: {} })
        .mockResolvedValueOnce({
          status: 'done',
          kind: 'sql',
          output: {
            type: 'table',
            columns: ['title'],
            data: [{ title: 'Geometry' }],
            totalRows: 1,
          },
        });
      renderPinned(added);
      const panel = within(target);
      await panel.findByText('No rows.');

      fireEvent.click(panel.getByRole('button', { name: 'Run cell' }));

      expect((await panel.findByTestId('output-panel')).textContent).toBe(
        '[{"title":"Geometry"}]',
      );
      expect(mockInvoke).toHaveBeenLastCalledWith('notebooks:chat:cell-run', {
        ...cellTarget,
        expectedSource: 'select * from courses',
        confirmed: false,
      });
    });
  });
});
