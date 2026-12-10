import React from 'react';
import { act, render } from '@testing-library/react';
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
  sqlLanguage?: string;
  project?: unknown;
};

// The editor the view was drawn on: the SQL Editor extension's, or Studio's
// plain one while that extension is off.
let mockEditorTabsProps: EditorTabsProps | undefined;
let mockSqlFileEditorProps: EditorTabsProps | undefined;
let mockSqlExports: { FileEditor: React.FC<any> } | undefined;
let mockAskedExtensionId: string | undefined;
const editorProps = (): EditorTabsProps =>
  (mockSqlFileEditorProps ?? mockEditorTabsProps)!;
const mockExecute = jest.fn();
const mockToastInfo = jest.fn();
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
jest.mock('../../../src/extensionApi/studio/extensionExports', () => ({
  useExtensionExports: (extensionId: string) => {
    mockAskedExtensionId = extensionId;
    return mockSqlExports;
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
const project = {
  id: 'p1',
  name: 'shop',
  path: '/shop',
  connectionId: 'project-conn',
} as any;

const View = dbtSqlFileView.Component;
const renderView = () =>
  render(<View tab={{ path: mockActiveFilePath } as any} project={project} />);

beforeEach(() => {
  jest.clearAllMocks();
  mockEditorTabsProps = undefined;
  mockSqlFileEditorProps = undefined;
  mockAskedExtensionId = undefined;
  // The SQL Editor extension runs, as it does unless the user switched it off
  mockSqlExports = {
    FileEditor: (props: any) => {
      mockSqlFileEditorProps = props;
      const { extraActions } = props;
      return <div>{extraActions}</div>;
    },
  };
  mockSettings = { dbtPath: '/venv/bin/dbt' };
  mockExecute.mockResolvedValue({ success: true });
});

afterEach(() => {
  // A test may switch the mocked platform to win32
  installIpcRendererMock();
});

describe('dbt SQL file view: what it is drawn on', () => {
  beforeEach(() => {
    mockActiveFilePath = MODEL_FILE;
  });

  it('goes on top of the SQL Editor extension’s file editor while that runs', () => {
    renderView();

    expect(mockSqlFileEditorProps).toEqual(
      expect.objectContaining({ project, sqlLanguage: 'jinja-sql' }),
    );
    expect(mockEditorTabsProps).toBeUndefined();
    // Asked from that extension, by its id
    expect(mockAskedExtensionId).toBe('rosetta.sql');
  });

  it('goes on Studio’s plain editor, the same, while the SQL Editor is off', () => {
    mockSqlExports = undefined;
    renderView();

    expect(mockEditorTabsProps).toEqual(
      expect.objectContaining({ project, sqlLanguage: 'jinja-sql' }),
    );
    expect(mockEditorTabsProps!.onExecuteQuery).toBeDefined();
    expect(mockEditorTabsProps!.onExecuteCte).toBeDefined();
    expect(mockSqlFileEditorProps).toBeUndefined();
  });
});

describe('dbt SQL file view: which files it takes', () => {
  const takes = (filePath: string, inProject: any = project) =>
    dbtSqlFileView.matches({ path: filePath } as any, { project: inProject });

  it('goes ahead of the SQL Editor’s view (5) and the plain editor (0)', () => {
    expect(dbtSqlFileView.priority).toBe(10);
  });

  it.each([
    MODEL_FILE,
    ANALYSIS_FILE,
    '/shop/macros/cents_to_dollars.sql',
    '/shop/tests/assert_positive_total.sql',
    '/shop/snapshots/orders_snapshot.sql',
  ])('takes %s, which is dbt SQL', (filePath) => {
    expect(takes(filePath)).toBe(true);
  });

  it.each([PLAIN_FILE, '/shop/test.sql'])(
    'leaves %s alone: plain SQL is not dbt’s, even in a dbt project',
    (filePath) => {
      expect(takes(filePath)).toBe(false);
    },
  );

  it('takes nothing in a project without dbt', () => {
    expect(takes(MODEL_FILE, { ...project, type: 'analytics' })).toBe(false);
  });

  it('takes no other kind of file', () => {
    expect(takes('/shop/models/schema.yml')).toBe(false);
  });
});

describe('dbt SQL file view: a dbt model (inside models/)', () => {
  beforeEach(() => {
    mockActiveFilePath = MODEL_FILE;
  });

  it("Execute Query compiles the model by its name and runs on the project's own connection", async () => {
    renderView();

    await act(async () => {
      await editorProps().onExecuteQuery!({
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
  });

  it('Execute CTE compiles the model', async () => {
    renderView();

    await act(async () => {
      await editorProps().onExecuteCte!({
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
      await editorProps().onExecuteQuery!({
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

  it('runs like a model: Execute Query compiles it by its file path', async () => {
    renderView();

    // The editor finds no model name outside models/
    await act(async () => {
      await editorProps().onExecuteQuery!({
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
      await editorProps().onExecuteCte!({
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
      await editorProps().onExecuteQuery!({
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
      await editorProps().onExecuteQuery!({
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
  ])('%s gets no Execute Query / CTE links', (filePath) => {
    mockActiveFilePath = filePath;
    renderView();

    // No handlers, so the editor shows none. That such a file gets no Run
    // and no gutter arrows either is in the SQL Editor's test.
    expect(editorProps().onExecuteQuery).toBeUndefined();
    expect(editorProps().onExecuteCte).toBeUndefined();
  });
});
