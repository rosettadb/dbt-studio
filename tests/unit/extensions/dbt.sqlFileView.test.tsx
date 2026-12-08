import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { dbtSqlFileView } from '../../../src/extensions/dbt/renderer/run/DbtSqlFileView';

// --- what the view uses from Studio ---------------------------------------

type EditorTabsProps = {
  onExecuteQuery: (payload: {
    sql: string;
    filePath: string;
    modelName?: string;
    compileModel?: boolean;
  }) => Promise<void>;
  onExecuteCte: (payload: {
    sql: string;
    filePath: string;
    cteName: string;
    modelName?: string;
    compileModel?: boolean;
  }) => Promise<void>;
  editorRef: { current: unknown };
  showRunArrows?: boolean;
  extraActions: React.ReactNode;
};

let mockEditorTabsProps: EditorTabsProps;
let mockEditor: unknown;
const mockExecute = jest.fn();
const mockToastInfo = jest.fn();
let mockConnectionId: string | undefined;
let mockSettings: { dbtPath?: string };
// A plain SQL file by default; tests of dbt files switch to their own path.
const PLAIN_FILE = '/shop/scratch/orders.sql';
const MODEL_FILE = '/shop/models/orders.sql';
const ANALYSIS_FILE = '/shop/analyses/orders.sql';
let mockActiveFilePath: string;

jest.mock('react-toastify', () => ({
  toast: {
    info: (message: string) => mockToastInfo(message),
    error: jest.fn(),
    success: jest.fn(),
  },
}));
jest.mock('../../../src/extensionApi/studio/fileViews', () => ({
  // Keeps the props it got, and hands the view the fake Monaco editor
  EditorTabs: (props: any) => {
    mockEditorTabsProps = props;
    const { editorRef, extraActions } = props;
    editorRef.current = mockEditor;
    return <div>{extraActions}</div>;
  },
}));
jest.mock('../../../src/extensionApi/studio/splitButton', () => ({
  SplitButton: () => null,
}));
jest.mock('../../../src/extensionApi/studio/modals', () => ({
  AiPromptModal: () => null,
  NoAiSetModal: () => null,
}));
jest.mock('../../../src/extensionApi/studio/tabs', () => ({
  useTabs: () => ({
    activeTab: { path: mockActiveFilePath, content: '' },
    updateTabContentByPath: jest.fn(),
    markTabSavedByPath: jest.fn(),
    setTabErrorByPath: jest.fn(),
  }),
}));
jest.mock('../../../src/extensionApi/studio/queryResults', () => ({
  useQueryResults: () => ({
    execute: (args: unknown) => mockExecute(args),
    state: { limit: 100 },
  }),
}));
jest.mock('../../../src/extensionApi/studio/hooks', () => ({
  useAppContext: () => ({
    isAiProviderSet: false,
    openChatWithMessage: jest.fn(),
  }),
  useProjectSqlConnection: () => [mockConnectionId, jest.fn()],
}));
jest.mock('../../../src/extensionApi/studio/controllers', () => ({
  useGetSettings: () => ({ data: mockSettings }),
  useSaveFileContent: () => ({ mutate: jest.fn() }),
}));
jest.mock('../../../src/extensionApi/studio/services', () => ({
  projectsServices: {},
}));
jest.mock('../../../src/extensions/dbt/renderer/run/ModelSplitButton', () => ({
  ModelSplitButton: () => null,
}));
const mockCompile = jest.fn();
jest.mock('../../../src/extensions/dbt/renderer/run/useDbt', () => ({
  __esModule: true,
  default: () => ({ compile: mockCompile }),
}));

// --- a fake Monaco editor over some text -----------------------------------

const fakeModel = (text: string) => ({
  getValue: () => text,
  getPositionAt: (offset: number) => {
    const before = text.slice(0, offset).split('\n');
    return {
      lineNumber: before.length,
      column: before[before.length - 1].length + 1,
    };
  },
  getValueInRange: () => 'select 42',
});

const fakeEditor = (
  text: string,
  { cursorLine = 1, cursorColumn = 1, selected = false } = {},
) => ({
  getModel: () => fakeModel(text),
  getSelection: () => ({ isEmpty: () => !selected }),
  getPosition: () => ({ lineNumber: cursorLine, column: cursorColumn }),
});

const FILE = 'select 1;\n\nselect {{ ref("orders") }};\n';

const project = {
  id: 'p1',
  name: 'shop',
  path: '/shop',
  connectionId: 'project-conn',
} as any;

const View = dbtSqlFileView.Component;
const renderView = () =>
  render(<View tab={{ path: mockActiveFilePath } as any} project={project} />);

const runButton = () => screen.getByTestId('sql-file-run');

describe('dbt SQL file view: a plain SQL file (outside the dbt folders)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockActiveFilePath = PLAIN_FILE;
    mockConnectionId = 'picked-conn';
    mockSettings = { dbtPath: '/venv/bin/dbt' };
    mockEditor = fakeEditor(FILE);
    mockExecute.mockResolvedValue({ success: true });
  });

  it('shows the ▶ button and the gutter arrows', () => {
    renderView();

    expect(runButton()).toBeInTheDocument();
    expect(mockEditorTabsProps.showRunArrows).toBe(true);
  });

  it('▶ runs the statement at the cursor, as written, on the picked connection', async () => {
    renderView();

    await act(async () => {
      fireEvent.click(runButton());
    });

    expect(mockExecute).toHaveBeenCalledWith(
      expect.objectContaining({
        project: expect.objectContaining({
          id: 'p1',
          connectionId: 'picked-conn',
        }),
        // The statement as the parser gives it, without the semicolon
        rawSql: 'select 1',
        compileModel: false,
        // The Query Results panel shows only the result
        fromPlainSqlFile: true,
      }),
    );
  });

  it('▶ runs the statement the cursor is in when two share a line', async () => {
    // The cursor in "select 2", which starts at column 11
    mockEditor = fakeEditor('select 1; select 2;\n', { cursorColumn: 14 });
    renderView();

    await act(async () => {
      fireEvent.click(runButton());
    });

    expect(mockExecute.mock.calls[0][0].rawSql).toBe('select 2');
  });

  it('▶ runs the first statement when the cursor is in it, on a shared line', async () => {
    mockEditor = fakeEditor('select 1; select 2;\n', { cursorColumn: 3 });
    renderView();

    await act(async () => {
      fireEvent.click(runButton());
    });

    expect(mockExecute.mock.calls[0][0].rawSql).toBe('select 1');
  });

  it('▶ runs the selection when there is one', async () => {
    mockEditor = fakeEditor(FILE, { selected: true });
    renderView();

    await act(async () => {
      fireEvent.click(runButton());
    });

    expect(mockExecute.mock.calls[0][0].rawSql).toBe('select 42');
  });

  it('never compiles with dbt, Jinja or not, and needs no dbt path', async () => {
    mockSettings = {};
    mockEditor = fakeEditor(FILE, { cursorLine: 3 });
    renderView();

    await act(async () => {
      fireEvent.click(runButton());
    });

    expect(mockExecute.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        rawSql: 'select {{ ref("orders") }}',
        compileModel: false,
      }),
    );
    expect(mockToastInfo).not.toHaveBeenCalled();
  });

  it('runs nothing while no connection is picked', async () => {
    mockConnectionId = undefined;
    renderView();

    expect(runButton()).toBeDisabled();
    await act(async () => {
      await mockEditorTabsProps.onExecuteQuery({
        sql: 'select 1;',
        filePath: PLAIN_FILE,
      });
    });

    expect(mockExecute).not.toHaveBeenCalled();
    expect(mockToastInfo).toHaveBeenCalledWith(
      'Pick a connection in the Data section first',
    );
  });
});

describe('dbt SQL file view: a dbt model (inside models/)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockActiveFilePath = MODEL_FILE;
    mockConnectionId = 'picked-conn';
    mockSettings = { dbtPath: '/venv/bin/dbt' };
    mockEditor = fakeEditor(FILE);
    mockExecute.mockResolvedValue({ success: true });
  });

  it('has no ▶ button and no gutter arrows', () => {
    renderView();

    expect(screen.queryByTestId('sql-file-run')).toBeNull();
    expect(mockEditorTabsProps.showRunArrows).toBe(false);
  });

  it('Execute Query compiles the model with dbt and keeps the full panel', async () => {
    renderView();

    await act(async () => {
      await mockEditorTabsProps.onExecuteQuery({
        sql: 'select 1',
        filePath: MODEL_FILE,
        modelName: 'orders',
        compileModel: true,
      });
    });

    expect(mockExecute.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        project: expect.objectContaining({ connectionId: 'picked-conn' }),
        compileModel: true,
        compile: mockCompile,
        fromPlainSqlFile: false,
      }),
    );
  });

  it('Execute CTE compiles the model even when the CTE has no Jinja', async () => {
    renderView();

    await act(async () => {
      await mockEditorTabsProps.onExecuteCte({
        sql: 'select * from base',
        filePath: MODEL_FILE,
        cteName: 'renamed',
        modelName: 'orders',
        compileModel: true,
      });
    });

    expect(mockExecute.mock.calls[0][0]).toEqual(
      expect.objectContaining({ compileModel: true, cteName: 'renamed' }),
    );
  });

  it('asks for the dbt path instead of running without it', async () => {
    mockSettings = {};
    renderView();

    await act(async () => {
      await mockEditorTabsProps.onExecuteQuery({
        sql: 'select 1',
        filePath: MODEL_FILE,
        compileModel: true,
      });
    });

    expect(mockExecute).not.toHaveBeenCalled();
    expect(mockToastInfo).toHaveBeenCalledWith(
      'Please configure dbt path in settings',
    );
  });
});

describe('dbt SQL file view: an analysis (inside analyses/)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockActiveFilePath = ANALYSIS_FILE;
    mockConnectionId = 'picked-conn';
    mockSettings = { dbtPath: '/venv/bin/dbt' };
    mockEditor = fakeEditor(FILE);
    mockExecute.mockResolvedValue({ success: true });
  });

  it('runs like a model: no ▶ or arrows, and Execute Query compiles it with dbt', async () => {
    renderView();

    expect(screen.queryByTestId('sql-file-run')).toBeNull();
    expect(mockEditorTabsProps.showRunArrows).toBe(false);

    // The editor finds no model name outside models/
    await act(async () => {
      await mockEditorTabsProps.onExecuteQuery({
        sql: 'select {{ ref("orders") }}',
        filePath: ANALYSIS_FILE,
        modelName: '',
        compileModel: true,
      });
    });

    const runArgs = mockExecute.mock.calls[0][0];
    expect(runArgs).toEqual(
      expect.objectContaining({
        // Shown by its file name
        modelName: 'orders',
        compileModel: true,
        fromPlainSqlFile: false,
      }),
    );
    // Compiled by its file path, which a model named "orders" doesn't match
    await runArgs.compile(project, runArgs.modelName);
    expect(mockCompile).toHaveBeenCalledWith(
      project,
      '"path:analyses/orders.sql"',
    );
  });

  it('uses the file name even when a parent folder is named models', async () => {
    renderView();

    // What the editor finds for /work/models/shop/analyses/orders.sql
    await act(async () => {
      await mockEditorTabsProps.onExecuteCte({
        sql: 'select * from base',
        filePath: ANALYSIS_FILE,
        cteName: 'base',
        modelName: 'shop.analyses.orders',
        compileModel: true,
      });
    });

    const runArgs = mockExecute.mock.calls[0][0];
    expect(runArgs.modelName).toBe('orders');
    await runArgs.compile(project, runArgs.modelName);
    expect(mockCompile).toHaveBeenCalledWith(
      project,
      '"path:analyses/orders.sql"',
    );
  });
});

describe('dbt SQL file view: an analysis in a folder with spaces and ( )', () => {
  const FILE_IN_SPACED_FOLDER = '/shop/analyses/my reports (2026)/orders.sql';

  beforeEach(() => {
    jest.clearAllMocks();
    mockActiveFilePath = FILE_IN_SPACED_FOLDER;
    mockConnectionId = 'picked-conn';
    mockSettings = { dbtPath: '/venv/bin/dbt' };
    mockEditor = fakeEditor(FILE);
    mockExecute.mockResolvedValue({ success: true });
  });

  it('quotes the path, so the shell hands it to dbt as one argument', async () => {
    renderView();

    await act(async () => {
      await mockEditorTabsProps.onExecuteQuery({
        sql: 'select {{ ref("orders") }}',
        filePath: FILE_IN_SPACED_FOLDER,
        modelName: '',
        compileModel: true,
      });
    });

    const runArgs = mockExecute.mock.calls[0][0];
    await runArgs.compile(project, runArgs.modelName);
    expect(mockCompile).toHaveBeenCalledWith(
      project,
      '"path:analyses/my reports (2026)/orders.sql"',
    );
  });
});

describe('dbt SQL file view: macros, tests and snapshots', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockConnectionId = 'picked-conn';
    mockSettings = { dbtPath: '/venv/bin/dbt' };
    mockEditor = fakeEditor(FILE);
  });

  it.each([
    '/shop/macros/cents_to_dollars.sql',
    '/shop/tests/assert_positive_total.sql',
    '/shop/snapshots/orders_snapshot.sql',
  ])('%s has no run controls at all', (filePath) => {
    mockActiveFilePath = filePath;
    renderView();

    expect(screen.queryByTestId('sql-file-run')).toBeNull();
    expect(mockEditorTabsProps.showRunArrows).toBe(false);
    // No handlers, so the editor shows no Execute Query / CTE links
    expect(mockEditorTabsProps.onExecuteQuery).toBeUndefined();
    expect(mockEditorTabsProps.onExecuteCte).toBeUndefined();
  });
});
