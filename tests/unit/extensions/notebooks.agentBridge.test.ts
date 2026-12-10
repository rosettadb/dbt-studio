import {
  NOTEBOOK_TIMEOUT_MESSAGE,
  NotebookAgentBridge,
  bindNotebookBridge,
} from '../../../src/extensions/notebooks/main/notebookAgentBridge';

// The agent's way to a notebook: the editor when the notebook is open in the
// window of the chat, the stored notebook otherwise.

const mockSender = { id: 'the window of the chat', isDestroyed: () => false };
const mockGetAgentContext = jest.fn((..._args: unknown[]): unknown => ({
  event: { sender: mockSender },
}));
jest.mock('../../../src/main/services/agent.service', () => ({
  __esModule: true,
  default: {
    getAgentContext: (...args: unknown[]) => mockGetAgentContext(...args),
  },
}));

const mockSqlStoreOp = jest.fn(async (..._args: unknown[]) => 'from the store');
const mockPythonStoreOp = jest.fn(
  async (..._args: unknown[]) => 'from the store',
);
const mockSqlStoreOps = jest.fn((..._args: unknown[]) => ({
  state: mockSqlStoreOp,
  'cell-run': mockSqlStoreOp,
}));
const mockPythonStoreOps = jest.fn((..._args: unknown[]) => ({
  'cell-read': mockPythonStoreOp,
  'cell-run': mockPythonStoreOp,
}));
jest.mock('../../../src/extensions/notebooks/main/notebookStore', () => ({
  sqlNotebookStoreOps: (...args: unknown[]) => mockSqlStoreOps(...args),
  pythonNotebookStoreOps: (...args: unknown[]) => mockPythonStoreOps(...args),
}));

const request = jest.fn();
const target = { connectionId: 'c1', notebookId: 'nb1' };

beforeEach(() => {
  jest.clearAllMocks();
  mockGetAgentContext.mockReturnValue({ event: { sender: mockSender } });
  bindNotebookBridge({ bridge: { request } });
});

describe('a SQL notebook', () => {
  it('is asked in the window of the chat, and the editor answers when it is open', async () => {
    request.mockResolvedValue({ open: true, data: { notebookName: 'Sales' } });

    await expect(
      NotebookAgentBridge.requestSqlNotebook(7, target, 'state', {}),
    ).resolves.toEqual({ notebookName: 'Sales' });

    expect(mockGetAgentContext).toHaveBeenCalledWith(7);
    expect(request).toHaveBeenCalledWith(
      'notebook',
      { notebookId: 'nb1', op: 'state', args: {} },
      { target: mockSender, timeoutMs: 15_000 },
    );
    expect(mockSqlStoreOps).not.toHaveBeenCalled();
  });

  it('is worked on in the store when it is not open', async () => {
    request.mockResolvedValue({ open: false });

    await expect(
      NotebookAgentBridge.requestSqlNotebook(7, target, 'cell-run', {
        cellId: 'c1',
      }),
    ).resolves.toBe('from the store');

    expect(mockSqlStoreOps).toHaveBeenCalledWith(target);
    expect(mockSqlStoreOp).toHaveBeenCalledWith({ cellId: 'c1' });
  });
});

describe('a Python notebook', () => {
  it('is asked in the window of the chat, with the time the op is given', async () => {
    request.mockResolvedValue({ open: true, data: { finished: true } });

    await expect(
      NotebookAgentBridge.requestPythonNotebook(
        7,
        target,
        'cell-run',
        { cellId: 'c1', expectedSource: 'x', expectedType: 'code', waitMs: 1 },
        135_000,
      ),
    ).resolves.toEqual({ finished: true });

    expect(request).toHaveBeenCalledWith(
      'pythonNotebook',
      {
        notebookId: 'nb1',
        op: 'cell-run',
        args: {
          cellId: 'c1',
          expectedSource: 'x',
          expectedType: 'code',
          waitMs: 1,
        },
      },
      { target: mockSender, timeoutMs: 135_000 },
    );
    expect(mockPythonStoreOps).not.toHaveBeenCalled();
  });

  it('is worked on in the store when it is not open', async () => {
    request.mockResolvedValue({ open: false });

    await expect(
      NotebookAgentBridge.requestPythonNotebook(7, target, 'cell-read', {
        cellId: 'c1',
      }),
    ).resolves.toBe('from the store');

    expect(mockPythonStoreOps).toHaveBeenCalledWith(target);
    expect(mockPythonStoreOp).toHaveBeenCalledWith({ cellId: 'c1' });
  });

  it('fails with what the open editor threw, and leaves the store alone', async () => {
    request.mockRejectedValue(new Error('The cell is already running.'));

    await expect(
      NotebookAgentBridge.requestPythonNotebook(7, target, 'cell-run', {
        cellId: 'c1',
        expectedSource: 'x',
        expectedType: 'code',
        waitMs: 1,
      }),
    ).rejects.toThrow('The cell is already running.');
    expect(mockPythonStoreOps).not.toHaveBeenCalled();
  });

  it('does not fall back to the store when the open editor is slow', async () => {
    // The host's text when nobody answered in time. The editor may be in the
    // middle of the op, so doing it again on the file would do it twice.
    request.mockRejectedValue(
      new Error(
        'No window answered "pythonNotebook" for extension rosetta.notebooks',
      ),
    );

    await expect(
      NotebookAgentBridge.requestPythonNotebook(7, target, 'cell-read', {
        cellId: 'c1',
      }),
    ).rejects.toThrow(NOTEBOOK_TIMEOUT_MESSAGE);
    expect(mockPythonStoreOps).not.toHaveBeenCalled();
  });
});

describe('where the notebook is looked for', () => {
  it('is every window when the chat is not known', async () => {
    mockGetAgentContext.mockReturnValue(null);
    request.mockResolvedValue({ open: true, data: 'state' });

    await NotebookAgentBridge.requestSqlNotebook(7, target, 'state', {});

    expect(request).toHaveBeenCalledWith('notebook', expect.anything(), {
      target: undefined,
      timeoutMs: 15_000,
    });
  });

  it('is the store when no window is open', async () => {
    mockGetAgentContext.mockReturnValue(null);
    request.mockRejectedValue(new Error('No window is open'));

    await expect(
      NotebookAgentBridge.requestSqlNotebook(7, target, 'state', {}),
    ).resolves.toBe('from the store');
  });

  it('is the store when the window of the chat is gone', async () => {
    mockGetAgentContext.mockReturnValue({
      event: { sender: { isDestroyed: () => true } },
    });

    await expect(
      NotebookAgentBridge.requestSqlNotebook(7, target, 'state', {}),
    ).resolves.toBe('from the store');
    expect(request).not.toHaveBeenCalled();
  });

  it('is nowhere while the extension is not running', async () => {
    bindNotebookBridge({ bridge: null as never });

    await expect(
      NotebookAgentBridge.requestSqlNotebook(7, target, 'state', {}),
    ).rejects.toThrow('The Notebooks extension is not running');
  });
});
