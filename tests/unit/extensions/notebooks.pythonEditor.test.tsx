import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import {
  PythonNotebookEditor,
  type NotebookEditorHandle,
} from '../../../src/extensions/notebooks/renderer/notebook/python/PythonNotebookEditor';

const mockExecute = jest.fn();
const mockNotebook = {
  id: 'nb1',
  name: 'Sales',
  runtime: { pythonVersion: '3.12', status: 'ready' },
  cells: [
    {
      id: 'py',
      cell_type: 'code',
      source: 'DROP = 1',
      outputs: [],
      execution_count: null,
      metadata: {},
    },
  ],
};

jest.mock(
  '../../../src/extensions/notebooks/renderer/pythonNotebooks.controller',
  () => {
    const mutation = () => ({
      mutate: jest.fn(),
      mutateAsync: jest.fn().mockResolvedValue(undefined),
      isLoading: false,
    });
    return {
      useDeletePythonNotebook: mutation,
      useDuplicatePythonNotebook: mutation,
      useExecutePythonCell: () => ({ mutateAsync: mockExecute }),
      useExportPythonNotebook: mutation,
      useInstallNotebookPackages: mutation,
      useInterruptKernel: mutation,
      useKernelEvents: jest.fn(),
      useKernelState: () => ({ data: undefined }),
      useNotebookEnvEvents: jest.fn(),
      usePythonNotebook: () => ({ data: mockNotebook, isLoading: false }),
      useRecreateNotebookEnv: mutation,
      useRestartKernel: mutation,
      useShutdownKernel: mutation,
      useUpdatePythonNotebook: mutation,
    };
  },
);
jest.mock('../../../src/extensionApi/studio/hooks', () => ({
  useAppContext: () => ({ isAiProviderSet: false }),
  useMonacoAutocomplete: () => [],
  useSchemaForConnection: () => ({ data: undefined }),
}));
jest.mock('../../../src/extensionApi/studio/commands', () => ({
  usePaletteCommand: jest.fn(),
}));
jest.mock('../../../src/extensionApi/studio/runActions', () => ({
  useRunAction: jest.fn(),
}));
jest.mock(
  '../../../src/extensions/notebooks/renderer/notebook/python/KernelBar',
  () => ({ KernelBar: () => null }),
);
jest.mock(
  '../../../src/extensions/notebooks/renderer/notebook/python/PackagesDialog',
  () => ({ PackagesDialog: () => null }),
);
jest.mock(
  '../../../src/extensions/notebooks/renderer/notebook/python/PythonRuntimePicker',
  () => ({ PythonRuntimePicker: () => null }),
);
jest.mock(
  '../../../src/extensions/notebooks/renderer/notebook/python/PythonCell',
  () => ({
    PythonCell: ({
      cell,
      dragHandleProps,
      onRun,
    }: {
      cell: { id: string };
      dragHandleProps: object;
      onRun: (mode: string) => void;
    }) => (
      // eslint-disable-next-line react/jsx-props-no-spreading
      <button type="button" {...dragHandleProps} onClick={() => onRun('stay')}>
        run {cell.id}
      </button>
    ),
  }),
);

describe('PythonNotebookEditor schema refresh', () => {
  const setup = () => {
    const onSchemaChange = jest.fn();
    const ref = React.createRef<NotebookEditorHandle>();
    render(
      <PythonNotebookEditor
        ref={ref}
        connectionId="ducklake-1"
        notebookId="nb1"
        onSchemaChange={onSchemaChange}
      />,
    );
    const runSql = (sql: string) =>
      act(async () => {
        await ref.current?.addSqlCell(sql, true);
      });
    return { onSchemaChange, runSql };
  };

  const answer = (status: 'ok' | 'error') =>
    mockExecute.mockResolvedValue({ status, outputs: [], execution_count: 1 });

  beforeEach(() => {
    mockExecute.mockReset();
    answer('ok');
  });

  it.each([
    ['a view rename', 'ALTER VIEW main.a RENAME TO b;'],
    ['a rename below a comment', '-- new name\nALTER VIEW main.a RENAME TO b;'],
    ['a rename below a query', 'SELECT 1;\n\nALTER VIEW main.a RENAME TO b;'],
    ['a MySQL rename', 'RENAME TABLE s.a TO s.b;'],
  ])('refreshes after %s', async (_name, sql) => {
    const { onSchemaChange, runSql } = setup();
    await runSql(sql);
    expect(mockExecute).toHaveBeenCalledTimes(1);
    expect(onSchemaChange).toHaveBeenCalledTimes(1);
  });

  it.each(['SELECT * FROM a', 'INSERT INTO a VALUES (1)'])(
    'does not refresh after %s',
    async (sql) => {
      const { onSchemaChange, runSql } = setup();
      await runSql(sql);
      expect(mockExecute).toHaveBeenCalledTimes(1);
      expect(onSchemaChange).not.toHaveBeenCalled();
    },
  );

  it('does not refresh when the statement fails', async () => {
    answer('error');
    const { onSchemaChange, runSql } = setup();
    await runSql('ALTER VIEW main.a RENAME TO b;');
    expect(mockExecute).toHaveBeenCalledTimes(1);
    expect(onSchemaChange).not.toHaveBeenCalled();
  });

  it('does not refresh after a Python cell', async () => {
    const { onSchemaChange } = setup();
    await act(async () => {
      fireEvent.click(screen.getByText('run py'));
    });
    expect(mockExecute).toHaveBeenCalledTimes(1);
    expect(onSchemaChange).not.toHaveBeenCalled();
  });
});
