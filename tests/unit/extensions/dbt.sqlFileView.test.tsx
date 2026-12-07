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
  succeededStatement?: string;
  showRunArrows?: boolean;
  extraActions: React.ReactNode;
};

let mockEditorTabsProps: EditorTabsProps;
let mockEditor: unknown;
const mockExecute = jest.fn();
const mockToastInfo = jest.fn();
let mockConnectionId: string | undefined;
let mockSettings: { dbtPath?: string };
// A plain SQL file by default; tests of a dbt model switch to MODEL_FILE.
const PLAIN_FILE = '/shop/analyses/orders.sql';
const MODEL_FILE = '/shop/models/orders.sql';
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
  { cursorLine = 1, selected = false } = {},
) => ({
  getModel: () => fakeModel(text),
  getSelection: () => ({ isEmpty: () => !selected }),
  getPosition: () => ({ lineNumber: cursorLine }),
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

describe('dbt SQL file view: a plain SQL file (outside models/)', () => {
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

  it('marks the statement that ran OK, and not one that failed', async () => {
    renderView();

    await act(async () => {
      fireEvent.click(runButton());
    });
    expect(mockEditorTabsProps.succeededStatement).toBe('select 1');

    mockExecute.mockResolvedValue({ success: false });
    await act(async () => {
      await mockEditorTabsProps.onExecuteQuery({
        sql: 'select nope',
        filePath: PLAIN_FILE,
      });
    });
    expect(mockEditorTabsProps.succeededStatement).toBeUndefined();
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
