import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { dbtSqlFileView } from '../../../src/extensions/dbt/renderer/run/DbtSqlFileView';
import {
  installIpcRendererMock,
  setMockPlatform,
} from '../__setup__/ipcRenderer.mock';

// --- what the view uses from Studio and the rest of the extension ----------

type EditorTabsProps = {
  onExecuteQuery?: (payload: {
    sql: string;
    filePath: string;
    modelName?: string;
    compileModel?: boolean;
  }) => Promise<void>;
  onExecuteCte?: (payload: {
    sql: string;
    filePath: string;
    cteName: string;
    modelName?: string;
    compileModel?: boolean;
  }) => Promise<void>;
  extraActions: React.ReactNode;
};
type RunArrowsArgs = {
  projectId: string;
  filePath?: string;
  enabled: boolean;
  parseStatements: unknown;
  onRun: (sql: string) => void;
};

let mockEditorTabsProps: EditorTabsProps;
let mockRunArrowsArgs: RunArrowsArgs;
let mockEditor: unknown;
const mockExecute = jest.fn();
const mockRunPlainSql = jest.fn();
const mockToastInfo = jest.fn();
let mockConnectionId: string | undefined;
let mockConnectionType: string | undefined;
const mockOracleParse = jest.fn();
let mockSettings: { dbtPath?: string };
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
  EditorTabs: (props: any) => {
    mockEditorTabsProps = props;
    const { extraActions } = props;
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
jest.mock(
  '../../../src/extensions/dbt/renderer/data/useProjectSqlConnection',
  () => ({
    useProjectSqlConnection: () => [
      mockConnectionId,
      jest.fn(),
      mockConnectionType,
    ],
  }),
);
jest.mock(
  '../../../src/extensions/dbt/renderer/run/plainSqlResults/plainSqlRunStore',
  () => ({
    runPlainSql: (args: unknown) => mockRunPlainSql(args),
  }),
);
jest.mock('../../../src/extensionApi/studio/connectionsRegistry', () => ({
  getConnectionUi: (type?: string) =>
    type === 'oracle' ? { parseEditorStatements: mockOracleParse } : {},
}));
// The real statement picking; the editor lookup and the gutter arrows are
// stood in for (they have their own test).
jest.mock('../../../src/extensions/dbt/renderer/run/useSqlRunArrows', () => ({
  ...jest.requireActual(
    '../../../src/extensions/dbt/renderer/run/useSqlRunArrows',
  ),
  findEditorOfFile: () => mockEditor,
  useSqlRunArrows: (args: RunArrowsArgs) => {
    mockRunArrowsArgs = args;
  },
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
const clickRun = async () => {
  await act(async () => {
    fireEvent.click(runButton());
  });
};

beforeEach(() => {
  jest.clearAllMocks();
  mockConnectionType = undefined;
  mockConnectionId = 'picked-conn';
  mockSettings = { dbtPath: '/venv/bin/dbt' };
  mockEditor = fakeEditor(FILE);
  mockExecute.mockResolvedValue({ success: true });
});

afterEach(() => {
  // A test may switch the mocked platform to win32
  installIpcRendererMock();
});

describe('dbt SQL file view: a plain SQL file (outside the dbt folders)', () => {
  beforeEach(() => {
    mockActiveFilePath = PLAIN_FILE;
  });

  it('shows the ▶ button and the gutter arrows, and no Execute code lenses', () => {
    renderView();

    expect(runButton()).toBeInTheDocument();
    expect(mockRunArrowsArgs).toEqual(
      expect.objectContaining({
        projectId: 'p1',
        filePath: PLAIN_FILE,
        enabled: true,
      }),
    );
    expect(mockEditorTabsProps.onExecuteQuery).toBeUndefined();
    expect(mockEditorTabsProps.onExecuteCte).toBeUndefined();
  });

  it('▶ runs the statement at the cursor, as written, on the picked connection', async () => {
    renderView();

    await clickRun();

    expect(mockRunPlainSql).toHaveBeenCalledWith({
      project,
      connectionId: 'picked-conn',
      // The statement as the parser gives it, without the semicolon
      sql: 'select 1',
      limit: 100,
    });
    // Not through Studio's Query Results panel
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it('▶ runs the statement the cursor is in when two share a line', async () => {
    // The cursor in "select 2", which starts at column 11
    mockEditor = fakeEditor('select 1; select 2;\n', { cursorColumn: 14 });
    renderView();

    await clickRun();

    expect(mockRunPlainSql.mock.calls[0][0].sql).toBe('select 2');
  });

  it('▶ runs the first statement when the cursor is in it, on a shared line', async () => {
    mockEditor = fakeEditor('select 1; select 2;\n', { cursorColumn: 3 });
    renderView();

    await clickRun();

    expect(mockRunPlainSql.mock.calls[0][0].sql).toBe('select 1');
  });

  it('▶ runs the selection when there is one', async () => {
    mockEditor = fakeEditor(FILE, { selected: true });
    renderView();

    await clickRun();

    expect(mockRunPlainSql.mock.calls[0][0].sql).toBe('select 42');
  });

  it('never compiles with dbt, Jinja or not, and needs no dbt path', async () => {
    mockSettings = {};
    mockEditor = fakeEditor(FILE, { cursorLine: 3 });
    renderView();

    await clickRun();

    expect(mockRunPlainSql.mock.calls[0][0].sql).toBe(
      'select {{ ref("orders") }}',
    );
    expect(mockCompile).not.toHaveBeenCalled();
    expect(mockToastInfo).not.toHaveBeenCalled();
  });

  it('a gutter arrow runs its statement on the picked connection', () => {
    renderView();

    act(() => mockRunArrowsArgs.onRun('select 7'));

    expect(mockRunPlainSql).toHaveBeenCalledWith(
      expect.objectContaining({ connectionId: 'picked-conn', sql: 'select 7' }),
    );
  });

  it('greys out ▶ and runs nothing from an arrow while no connection is picked', () => {
    mockConnectionId = undefined;
    renderView();

    expect(runButton()).toBeDisabled();
    act(() => mockRunArrowsArgs.onRun('select 1'));

    expect(mockRunPlainSql).not.toHaveBeenCalled();
    expect(mockToastInfo).toHaveBeenCalledWith(
      'Pick a connection in the Data section first',
    );
  });

  it('runs nothing for an empty statement', () => {
    renderView();

    act(() => mockRunArrowsArgs.onRun('   '));

    expect(mockRunPlainSql).not.toHaveBeenCalled();
  });

  it("splits statements the picked connection's own way when it has one (Oracle)", async () => {
    mockConnectionType = 'oracle';
    mockOracleParse.mockReturnValue([
      {
        text: 'BEGIN\n  NULL;\nEND;',
        startLine: 1,
        startColumn: 1,
        endLine: 3,
        endColumn: 5,
      },
    ]);
    renderView();

    expect(mockRunArrowsArgs.parseStatements).toBe(mockOracleParse);
    await clickRun();
    expect(mockRunPlainSql.mock.calls[0][0].sql).toBe('BEGIN\n  NULL;\nEND;');
  });

  it('splits statements the generic way for other connections', () => {
    mockConnectionType = 'postgres';
    renderView();

    expect(mockRunArrowsArgs.parseStatements).toBe(
      jest.requireActual('../../../src/extensionApi/studio/sqlStatements')
        .parseSqlEditorStatements,
    );
  });

  it('runs nothing while the editor is not on screen', async () => {
    mockEditor = undefined;
    renderView();

    await clickRun();

    expect(mockRunPlainSql).not.toHaveBeenCalled();
  });
});

describe('dbt SQL file view: a dbt model (inside models/)', () => {
  beforeEach(() => {
    mockActiveFilePath = MODEL_FILE;
  });

  it('has no ▶ button and no gutter arrows', () => {
    renderView();

    expect(screen.queryByTestId('sql-file-run')).toBeNull();
    expect(mockRunArrowsArgs.enabled).toBe(false);
  });

  it("Execute Query compiles the model by its name and runs on the project's own connection", async () => {
    renderView();

    await act(async () => {
      await mockEditorTabsProps.onExecuteQuery!({
        sql: 'select 1',
        filePath: MODEL_FILE,
        modelName: 'orders',
        compileModel: true,
      });
    });

    expect(mockExecute.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        project,
        modelName: 'orders',
        compileModel: true,
        compile: mockCompile,
        limit: 100,
      }),
    );
    expect(mockRunPlainSql).not.toHaveBeenCalled();
  });

  it('Execute CTE compiles the model', async () => {
    renderView();

    await act(async () => {
      await mockEditorTabsProps.onExecuteCte!({
        sql: 'select * from base',
        filePath: MODEL_FILE,
        cteName: 'renamed',
        modelName: 'orders',
        compileModel: true,
      });
    });

    expect(mockExecute.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        compileModel: true,
        cteName: 'renamed',
        compile: mockCompile,
      }),
    );
  });

  it('asks for the dbt path instead of running without it', async () => {
    mockSettings = {};
    renderView();

    await act(async () => {
      await mockEditorTabsProps.onExecuteQuery!({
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
    mockActiveFilePath = ANALYSIS_FILE;
  });

  it('runs like a model: no ▶ or arrows, and Execute Query compiles it by its file path', async () => {
    renderView();

    expect(screen.queryByTestId('sql-file-run')).toBeNull();
    expect(mockRunArrowsArgs.enabled).toBe(false);

    // The editor finds no model name outside models/
    await act(async () => {
      await mockEditorTabsProps.onExecuteQuery!({
        sql: 'select {{ ref("orders") }}',
        filePath: ANALYSIS_FILE,
        modelName: '',
        compileModel: true,
      });
    });

    const runArgs = mockExecute.mock.calls[0][0];
    // Shown by its file name
    expect(runArgs).toEqual(
      expect.objectContaining({ modelName: 'orders', compileModel: true }),
    );
    // Compiled by its file path, which a model named "orders" doesn't match
    await runArgs.compile(project, runArgs.modelName);
    expect(mockCompile).toHaveBeenCalledWith(
      project,
      "'path:analyses/orders.sql'",
    );
  });

  it('uses the file name even when the editor guesses a dotted model name', async () => {
    renderView();

    await act(async () => {
      await mockEditorTabsProps.onExecuteCte!({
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
      "'path:analyses/orders.sql'",
    );
  });

  it('quotes a path with spaces and ( ) for bash, so dbt gets it as one argument', async () => {
    const spacedFile = '/shop/analyses/my reports (2026)/orders.sql';
    mockActiveFilePath = spacedFile;
    renderView();

    await act(async () => {
      await mockEditorTabsProps.onExecuteQuery!({
        sql: 'select 1',
        filePath: spacedFile,
        modelName: '',
        compileModel: true,
      });
    });

    const runArgs = mockExecute.mock.calls[0][0];
    await runArgs.compile(project, runArgs.modelName);
    expect(mockCompile).toHaveBeenCalledWith(
      project,
      "'path:analyses/my reports (2026)/orders.sql'",
    );
  });

  const compiledSelectorOf = async (filePath: string) => {
    mockActiveFilePath = filePath;
    renderView();
    await act(async () => {
      await mockEditorTabsProps.onExecuteQuery!({
        sql: 'select 1',
        filePath,
        modelName: '',
        compileModel: true,
      });
    });
    const runArgs = mockExecute.mock.calls[0][0];
    await runArgs.compile(project, runArgs.modelName);
    return mockCompile.mock.calls[0][1];
  };

  it('keeps a $ in the path as written for bash (Mac and Linux)', async () => {
    expect(await compiledSelectorOf('/shop/analyses/cost$USD/report.sql')).toBe(
      "'path:analyses/cost$USD/report.sql'",
    );
  });

  it("keeps a ' in the path for bash", async () => {
    expect(await compiledSelectorOf("/shop/analyses/o'brien.sql")).toBe(
      "'path:analyses/o'\\''brien.sql'",
    );
  });

  it('uses double quotes for cmd on Windows', async () => {
    setMockPlatform('win32');

    expect(
      await compiledSelectorOf('/shop/analyses/my reports (2026)/orders.sql'),
    ).toBe('"path:analyses/my reports (2026)/orders.sql"');
  });
});

describe('dbt SQL file view: macros, tests and snapshots', () => {
  it.each([
    '/shop/macros/cents_to_dollars.sql',
    '/shop/tests/assert_positive_total.sql',
    '/shop/snapshots/orders_snapshot.sql',
  ])('%s has no run controls at all', (filePath) => {
    mockActiveFilePath = filePath;
    renderView();

    expect(screen.queryByTestId('sql-file-run')).toBeNull();
    expect(mockRunArrowsArgs.enabled).toBe(false);
    // No handlers, so the editor shows no Execute Query / CTE links
    expect(mockEditorTabsProps.onExecuteQuery).toBeUndefined();
    expect(mockEditorTabsProps.onExecuteCte).toBeUndefined();
  });
});
