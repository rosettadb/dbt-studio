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
  editorRef: { current: unknown };
  succeededStatement?: string;
  extraActions: React.ReactNode;
};

let mockEditorTabsProps: EditorTabsProps;
let mockEditor: unknown;
const mockExecute = jest.fn();
const mockToastInfo = jest.fn();
let mockConnectionId: string | undefined;
let mockSettings: { dbtPath?: string };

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
    activeTab: { path: '/shop/models/orders.sql', content: '' },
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
  render(
    <View tab={{ path: '/shop/models/orders.sql' } as any} project={project} />,
  );

const runButton = () => screen.getByTestId('sql-file-run');

describe('dbt SQL file view: running SQL', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockConnectionId = 'picked-conn';
    mockSettings = { dbtPath: '/venv/bin/dbt' };
    mockEditor = fakeEditor(FILE);
    mockExecute.mockResolvedValue({ success: true });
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

  it('compiles with dbt only when the SQL has dbt templating', async () => {
    mockEditor = fakeEditor(FILE, { cursorLine: 3 });
    renderView();

    await act(async () => {
      fireEvent.click(runButton());
    });

    expect(mockExecute.mock.calls[0][0]).toEqual(
      expect.objectContaining({ compileModel: true, compile: mockCompile }),
    );
  });

  it('treats a Jinja comment as templating', async () => {
    renderView();

    await act(async () => {
      await mockEditorTabsProps.onExecuteQuery({
        sql: '{# note #}\nselect 1',
        filePath: '/shop/models/orders.sql',
        compileModel: true,
      });
    });

    expect(mockExecute.mock.calls[0][0].compileModel).toBe(true);
  });

  it('asks for the dbt path instead of running templated SQL without it', async () => {
    mockSettings = {};
    renderView();

    await act(async () => {
      await mockEditorTabsProps.onExecuteQuery({
        sql: 'select {{ ref("orders") }}',
        filePath: '/shop/models/orders.sql',
        compileModel: true,
      });
    });

    expect(mockExecute).not.toHaveBeenCalled();
    expect(mockToastInfo).toHaveBeenCalledWith(
      'Please configure dbt path in settings',
    );
  });

  it('runs plain SQL from a gutter arrow without dbt or a dbt path', async () => {
    mockSettings = {};
    renderView();

    await act(async () => {
      await mockEditorTabsProps.onExecuteQuery({
        sql: 'select 1;',
        filePath: '/shop/models/orders.sql',
        compileModel: true,
      });
    });

    expect(mockExecute.mock.calls[0][0].compileModel).toBe(false);
  });

  it('runs nothing while no connection is picked', async () => {
    mockConnectionId = undefined;
    renderView();

    expect(runButton()).toBeDisabled();
    await act(async () => {
      await mockEditorTabsProps.onExecuteQuery({
        sql: 'select 1;',
        filePath: '/shop/models/orders.sql',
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
        filePath: '/shop/models/orders.sql',
      });
    });
    expect(mockEditorTabsProps.succeededStatement).toBeUndefined();
  });
});
