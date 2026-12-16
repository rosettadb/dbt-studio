import { renderHook } from '@testing-library/react';
import {
  answerSqlNotebookRequest,
  registerNotebookBridge,
  type NotebookBridgeHandlers,
} from '../../../src/extensions/notebooks/renderer/notebookBridge.service';
import {
  answerPythonNotebookRequest,
  registerPythonNotebookBridge,
} from '../../../src/extensions/notebooks/renderer/pythonNotebookBridge.service';
import { useNotebookBridge } from '../../../src/extensions/notebooks/renderer/hooks/useNotebookBridge';
import { usePythonNotebookAgentBridge } from '../../../src/extensions/notebooks/renderer/hooks/usePythonNotebookAgentBridge';
import type { PythonNotebookEditorPort } from '../../../src/extensions/notebooks/shared/pythonNotebookAgentOps';
import type { PythonNotebookAgentHandlers } from '../../../src/types/pythonNotebooks';

// What the window answers when the main half of the extension asks for a
// notebook over `api.bridge`: the mounted editor's answer, or `open: false`
// at once when that notebook is not open here.

const sqlHandlers = (
  over: Partial<NotebookBridgeHandlers> = {},
): NotebookBridgeHandlers => ({
  getNotebookState: () => ({
    notebookId: 'nb1',
    notebookName: 'Sales',
    cells: [],
  }),
  getCellContent: (cellId) => `content of ${cellId}`,
  addCell: jest.fn(() => 'new-cell'),
  setCellContent: jest.fn(),
  runCell: jest.fn(),
  getCellResult: (cellId) => ({ type: 'empty', of: cellId }),
  ...over,
});

describe('SQL notebooks open in the window', () => {
  it('says at once that a notebook is not open', async () => {
    await expect(
      answerSqlNotebookRequest({ notebookId: 'nb1', op: 'state', args: {} }),
    ).resolves.toEqual({ open: false });
  });

  it('answers every op from the mounted editor of that notebook', async () => {
    const handlers = sqlHandlers();
    const unregister = registerNotebookBridge('nb1', handlers);
    const ask = (op: string, args: object = {}) =>
      answerSqlNotebookRequest({ notebookId: 'nb1', op, args } as never);

    await expect(ask('state')).resolves.toEqual({
      open: true,
      data: { notebookId: 'nb1', notebookName: 'Sales', cells: [] },
    });
    await expect(ask('cell-read', { cellId: 'c1' })).resolves.toEqual({
      open: true,
      data: { content: 'content of c1' },
    });
    await expect(ask('cell-add', { content: 'select 1' })).resolves.toEqual({
      open: true,
      data: { cellId: 'new-cell' },
    });
    expect(handlers.addCell).toHaveBeenCalledWith('select 1');
    await expect(
      ask('cell-update', { cellId: 'c1', content: 'select 2' }),
    ).resolves.toEqual({ open: true, data: { applied: true } });
    expect(handlers.setCellContent).toHaveBeenCalledWith('c1', 'select 2');
    // The editor starts the cell and does not wait for it
    await expect(ask('cell-run', { cellId: 'c1' })).resolves.toEqual({
      open: true,
      data: { status: 'triggered' },
    });
    expect(handlers.runCell).toHaveBeenCalledWith('c1');
    await expect(ask('cell-result', { cellId: 'c1' })).resolves.toEqual({
      open: true,
      data: { result: { type: 'empty', of: 'c1' } },
    });

    // Another notebook is not this one
    await expect(
      answerSqlNotebookRequest({ notebookId: 'nb2', op: 'state', args: {} }),
    ).resolves.toEqual({ open: false });

    unregister();
    await expect(ask('state')).resolves.toEqual({ open: false });
  });

  it('fails the request with what the editor threw', async () => {
    const unregister = registerNotebookBridge(
      'nb1',
      sqlHandlers({
        addCell: () => {
          throw new Error('The notebook is read-only');
        },
      }),
    );
    await expect(
      answerSqlNotebookRequest({
        notebookId: 'nb1',
        op: 'cell-add',
        args: { content: 'x' },
      }),
    ).rejects.toThrow('The notebook is read-only');
    await expect(
      answerSqlNotebookRequest({
        notebookId: 'nb1',
        op: 'rename',
        args: {},
      } as never),
    ).rejects.toThrow('Unknown notebook op: rename');
    unregister();
  });

  it('keeps a newer editor of the notebook when an older one goes away', async () => {
    const older = registerNotebookBridge('nb1', sqlHandlers());
    const newer = registerNotebookBridge(
      'nb1',
      sqlHandlers({ getCellContent: () => 'newer' }),
    );
    older();
    await expect(
      answerSqlNotebookRequest({
        notebookId: 'nb1',
        op: 'cell-read',
        args: { cellId: 'c1' },
      }),
    ).resolves.toEqual({ open: true, data: { content: 'newer' } });
    newer();
  });

  it('is reachable while its editor is mounted, with the latest handlers', async () => {
    const read = () =>
      answerSqlNotebookRequest({
        notebookId: 'nb1',
        op: 'cell-read',
        args: { cellId: 'c1' },
      });
    const { rerender, unmount } = renderHook(
      ({ text }: { text: string }) =>
        useNotebookBridge('nb1', sqlHandlers({ getCellContent: () => text })),
      { initialProps: { text: 'first' } },
    );
    await expect(read()).resolves.toEqual({
      open: true,
      data: { content: 'first' },
    });

    rerender({ text: 'second' });
    await expect(read()).resolves.toEqual({
      open: true,
      data: { content: 'second' },
    });

    unmount();
    await expect(read()).resolves.toEqual({ open: false });
  });

  it('is not reachable while the bridge of its editor is off', async () => {
    const { unmount } = renderHook(() =>
      useNotebookBridge('nb1', sqlHandlers(), false),
    );
    await expect(
      answerSqlNotebookRequest({ notebookId: 'nb1', op: 'state', args: {} }),
    ).resolves.toEqual({ open: false });
    unmount();
  });
});

describe('Python notebooks open in the window', () => {
  const ops = (
    over: Partial<PythonNotebookAgentHandlers> = {},
  ): PythonNotebookAgentHandlers =>
    ({
      state: jest.fn(async () => ({ name: 'Churn' })),
      'cell-read': jest.fn(async ({ cellId }: { cellId: string }) => ({
        cellId,
        source: 'print(1)',
      })),
      ...over,
    }) as unknown as PythonNotebookAgentHandlers;

  it('says at once that a notebook is not open', async () => {
    await expect(
      answerPythonNotebookRequest({
        notebookId: 'py-1',
        op: 'state',
        args: {},
      }),
    ).resolves.toEqual({ open: false });
  });

  it('answers with the ops of the mounted editor of that notebook', async () => {
    const handlers = ops();
    const unregister = registerPythonNotebookBridge('py-1', handlers);

    await expect(
      answerPythonNotebookRequest({
        notebookId: 'py-1',
        op: 'cell-read',
        args: { cellId: 'c1' },
      }),
    ).resolves.toEqual({
      open: true,
      data: { cellId: 'c1', source: 'print(1)' },
    });
    expect(handlers['cell-read']).toHaveBeenCalledWith({ cellId: 'c1' });

    // Another notebook is not this one (the main half then reads the store)
    await expect(
      answerPythonNotebookRequest({
        notebookId: 'py-2',
        op: 'state',
        args: {},
      }),
    ).resolves.toEqual({ open: false });

    unregister();
    await expect(
      answerPythonNotebookRequest({
        notebookId: 'py-1',
        op: 'state',
        args: {},
      }),
    ).resolves.toEqual({ open: false });
  });

  it('fails the request with what the editor threw', async () => {
    const unregister = registerPythonNotebookBridge(
      'py-1',
      ops({
        'cell-update': async () => {
          throw new Error('The cell is running. Wait for it to finish.');
        },
      }),
    );
    await expect(
      answerPythonNotebookRequest({
        notebookId: 'py-1',
        op: 'cell-update',
        args: { cellId: 'c1', source: 'x' },
      }),
    ).rejects.toThrow('The cell is running. Wait for it to finish.');
    await expect(
      answerPythonNotebookRequest({
        notebookId: 'py-1',
        op: 'toString',
        args: {},
      } as never),
    ).rejects.toThrow('Unknown notebook op: toString');
    unregister();
  });

  it('is reachable through the port of its editor while that is mounted', async () => {
    const cell = {
      id: 'c1',
      cell_type: 'code' as const,
      source: 'print(1)',
      outputs: [],
      execution_count: null,
      metadata: {},
    };
    const port: PythonNotebookEditorPort = {
      snapshot: () => ({
        name: 'Churn',
        runtime: null,
        kernelStatus: 'stopped',
        cells: [cell],
        activeCellIds: [],
        selectedCellId: null,
        runningAll: false,
      }),
      commit: jest.fn(async () => undefined),
      run: jest.fn(async () => null),
      reveal: jest.fn(),
      isEditing: () => false,
    };
    const read = () =>
      answerPythonNotebookRequest({
        notebookId: 'py-1',
        op: 'cell-read',
        args: { cellId: 'c1' },
      });

    const { unmount } = renderHook(() =>
      usePythonNotebookAgentBridge('py-1', port),
    );
    await expect(read()).resolves.toEqual({
      open: true,
      data: {
        cellId: 'c1',
        index: 1,
        type: 'code',
        source: 'print(1)',
        notebookName: 'Churn',
      },
    });

    unmount();
    await expect(read()).resolves.toEqual({ open: false });
  });
});
