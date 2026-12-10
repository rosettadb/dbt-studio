import { renderHook } from '@testing-library/react';
import { useSqlFileCompletions } from '../../../src/extensions/sql/renderer/fileView/useSqlFileCompletions';

// --- what the hook uses from Studio ----------------------------------------

type Schema = { tables: unknown[]; duckLakeSchema: unknown };
let mockSchema: Schema | undefined;
// The Monaco models of the open files, by their address
let mockModels: Record<string, { id: string }>;
const mockSchemaFor = jest.fn();
const mockSet = jest.fn();
const mockClear = jest.fn();

jest.mock('monaco-editor', () => ({
  editor: { getModel: (uri: string) => mockModels[uri] ?? null },
}));
jest.mock('../../../src/extensionApi/studio/monacoUri', () => ({
  buildModelUri: (projectId: string, filePath: string) =>
    `${projectId}:${filePath}`,
}));
jest.mock('../../../src/extensionApi/studio/hooks', () => {
  const ReactActual = jest.requireActual('react');
  return {
    useSchemaForConnection: (id: string | undefined) => {
      mockSchemaFor(id);
      return { data: mockSchema };
    },
    // One suggestion per table; the real builder has its own test.
    useMonacoAutocomplete: (tables: { name: string }[] | null) =>
      ReactActual.useMemo(
        () => (tables ?? []).map((table) => ({ label: table.name })),
        [tables],
      ),
  };
});
jest.mock('../../../src/extensionApi/studio/sqlSchemaCompletions', () => ({
  setSqlSchemaCompletions: (...args: unknown[]) => mockSet(...args),
  clearSqlSchemaCompletions: (...args: unknown[]) => mockClear(...args),
}));

const FILE = '/shop/test.sql';
const courses = { name: 'courses', schema: 'main' };
const students = { name: 'students', schema: 'main' };

type Props = {
  filePath?: string;
  enabled?: boolean;
  schemaSourceId?: string;
};
const renderCompletions = (initialProps: Props = {}) =>
  renderHook(
    ({ filePath = FILE, enabled = true, schemaSourceId = 'conn' }: Props) =>
      useSqlFileCompletions({
        projectId: 'p1',
        filePath,
        enabled,
        schemaSourceId,
      }),
    { initialProps },
  );

beforeEach(() => {
  jest.clearAllMocks();
  mockSchema = { tables: [courses, students], duckLakeSchema: null };
  mockModels = {
    [`p1:${FILE}`]: { id: 'model-1' },
    'p1:/shop/other.sql': { id: 'model-2' },
  };
});

describe('SQL Editor: tables and columns in the autocomplete of a plain .sql file', () => {
  it('publishes the tables of the picked connection for the file’s editor', () => {
    renderCompletions({ schemaSourceId: 'ducklake-i1' });

    expect(mockSchemaFor).toHaveBeenLastCalledWith('ducklake-i1');
    expect(mockSet).toHaveBeenCalledWith('model-1', {
      items: [{ label: 'courses' }, { label: 'students' }],
      tables: [courses, students],
    });
  });

  it('publishes nothing for a file that is not run as written', () => {
    renderCompletions({ enabled: false });

    expect(mockSet).not.toHaveBeenCalled();
  });

  it('publishes nothing while the file has no editor', () => {
    renderCompletions({ filePath: '/shop/not-open.sql' });

    expect(mockSet).not.toHaveBeenCalled();
  });

  it('publishes again when the tables arrive or change', () => {
    mockSchema = undefined;
    const { rerender } = renderCompletions();
    expect(mockSet).toHaveBeenLastCalledWith('model-1', {
      items: [],
      tables: undefined,
    });

    mockSchema = { tables: [courses], duckLakeSchema: null };
    rerender({});

    expect(mockSet).toHaveBeenLastCalledWith('model-1', {
      items: [{ label: 'courses' }],
      tables: [courses],
    });
  });

  it('moves to the other file when the tab is switched', () => {
    const { rerender } = renderCompletions();

    rerender({ filePath: '/shop/other.sql' });

    expect(mockClear).toHaveBeenCalledWith('model-1');
    expect(mockSet).toHaveBeenLastCalledWith(
      'model-2',
      expect.objectContaining({ tables: [courses, students] }),
    );
  });

  it('takes its suggestions back when the file is closed', () => {
    const { unmount } = renderCompletions();

    unmount();

    expect(mockClear).toHaveBeenCalledWith('model-1');
  });
});
