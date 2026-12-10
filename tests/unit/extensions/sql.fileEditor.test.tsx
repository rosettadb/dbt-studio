import React from 'react';
import { act, render, screen } from '@testing-library/react';
import {
  SqlFileEditor,
  sqlFileView,
} from '../../../src/extensions/sql/renderer/fileView/SqlFileEditor';
import { bindDbtApi } from '../../../src/extensions/sql/renderer/fileView/runsAsWritten';
import { isDbtSqlFile } from '../../../src/extensions/dbt/renderer/run/sqlFileKind';

// --- what the editor uses from Studio and the rest of the extension --------

type RunArrowsArgs = {
  projectId: string;
  filePath?: string;
  enabled: boolean;
  parseStatements: unknown;
  onRun: (sql: string) => void;
};
type RunAction = {
  id: string;
  priority?: number;
  label: string;
  run: () => void;
  isRunning?: boolean;
  disabled?: boolean;
  tooltip?: string;
};

let mockEditorTabsProps: Record<string, any>;
let mockRunArrowsArgs: RunArrowsArgs;
let mockEditor: unknown;
const mockExecute = jest.fn();
const mockRunPlainSql = jest.fn();
const mockToastInfo = jest.fn();
let mockConnectionId: string | undefined;
let mockConnectionType: string | undefined;
let mockSchemaSourceId: string | undefined;
let mockCompletionsArgs: Record<string, unknown>;
let mockRunAction: RunAction | null;
let mockPlainSqlRun: { isRunning: boolean; projectId?: string };
const mockOracleParse = jest.fn();
const PLAIN_FILE = '/shop/scratch/orders.sql';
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
jest.mock('../../../src/extensionApi/studio/tabs', () => ({
  useTabs: () => ({ activeTab: { path: mockActiveFilePath, content: '' } }),
}));
jest.mock('../../../src/extensionApi/studio/queryResults', () => ({
  useQueryResults: () => ({
    execute: (args: unknown) => mockExecute(args),
    state: { limit: 100 },
  }),
}));
jest.mock(
  '../../../src/extensions/sql/renderer/fileView/data/useProjectSqlConnection',
  () => ({
    useProjectSqlConnection: () => [
      mockConnectionId,
      jest.fn(),
      mockConnectionType,
      mockSchemaSourceId,
    ],
  }),
);
// The autocomplete has its own test.
jest.mock(
  '../../../src/extensions/sql/renderer/fileView/useSqlFileCompletions',
  () => ({
    useSqlFileCompletions: (args: Record<string, unknown>) => {
      mockCompletionsArgs = args;
    },
  }),
);
jest.mock(
  '../../../src/extensions/sql/renderer/fileView/results/plainSqlRunStore',
  () => ({
    runPlainSql: (args: unknown) => mockRunPlainSql(args),
    usePlainSqlRun: () => mockPlainSqlRun,
  }),
);
jest.mock('../../../src/extensionApi/studio/runActions', () => ({
  useRunAction: (action: RunAction | null) => {
    mockRunAction = action;
  },
}));
jest.mock('../../../src/extensionApi/studio/connectionsRegistry', () => ({
  getConnectionUi: (type?: string) =>
    type === 'oracle' ? { parseEditorStatements: mockOracleParse } : {},
}));
// The editor lookup and the gutter arrows are stood in for (they have their
// own test).
jest.mock(
  '../../../src/extensions/sql/renderer/fileView/useSqlRunArrows',
  () => ({
    findEditorOfFile: () => mockEditor,
    useSqlRunArrows: (args: RunArrowsArgs) => {
      mockRunArrowsArgs = args;
    },
  }),
);

// Which files are dbt SQL is asked from the dbt extension, as when both run.
const withDbt = () =>
  bindDbtApi({ extensions: { getExports: () => ({ isDbtSqlFile }) } } as any);
const withoutDbt = () =>
  bindDbtApi({ extensions: { getExports: () => undefined } } as any);

// --- a fake Monaco editor over some text -----------------------------------

const fakeEditor = (text: string) => ({ getValue: () => text });

const FILE = 'select 1;\n\nselect {{ ref("orders") }};\n';

const project = {
  id: 'p1',
  name: 'shop',
  path: '/shop',
  connectionId: 'project-conn',
} as any;
const analyticsProject = { ...project, type: 'analytics' };

const View = sqlFileView.Component;
const renderView = (props = { project }) =>
  render(
    <View tab={{ path: mockActiveFilePath } as any} project={props.project} />,
  );

const pressRun = () => act(() => mockRunAction!.run());

beforeEach(() => {
  jest.clearAllMocks();
  withDbt();
  mockRunAction = null;
  mockPlainSqlRun = { isRunning: false };
  mockConnectionType = undefined;
  mockConnectionId = 'picked-conn';
  mockSchemaSourceId = 'picked-conn';
  mockEditor = fakeEditor(FILE);
});

describe('SQL Editor: the view of a project’s .sql files', () => {
  it('takes every .sql file, ahead of the plain editor and behind dbt', () => {
    expect(sqlFileView).toEqual(
      expect.objectContaining({ id: 'sql.file', priority: 5 }),
    );
    const context = { project };
    expect(sqlFileView.matches({ path: PLAIN_FILE } as any, context)).toBe(
      true,
    );
    expect(
      sqlFileView.matches({ path: '/shop/README.md' } as any, context),
    ).toBe(false);
  });

  it('shows the file as plain SQL in Studio’s editor tab', () => {
    mockActiveFilePath = PLAIN_FILE;
    renderView();

    expect(mockEditorTabsProps.project).toBe(project);
    // EditorTabs' own default, plain `sql`
    expect(mockEditorTabsProps.sqlLanguage).toBeUndefined();
  });
});

describe('SQL Editor file editor: a plain SQL file', () => {
  beforeEach(() => {
    mockActiveFilePath = PLAIN_FILE;
  });

  it('puts Run on the top bar and arrows in the gutter, with no Execute code lenses', () => {
    renderView();

    expect(mockRunAction).toEqual(
      expect.objectContaining({
        id: 'dbt.plainSql.run',
        priority: 100,
        label: 'Run',
        disabled: false,
        isRunning: false,
        tooltip: 'Run all queries in this file',
      }),
    );
    expect(mockRunArrowsArgs).toEqual(
      expect.objectContaining({
        projectId: 'p1',
        filePath: PLAIN_FILE,
        enabled: true,
      }),
    );
    expect(mockEditorTabsProps.onExecuteQuery).toBeUndefined();
    expect(mockEditorTabsProps.onExecuteCte).toBeUndefined();
    // No ▶ of its own in the file's toolbar
    expect(screen.queryByTestId('sql-file-run')).toBeNull();
  });

  it('suggests the tables and columns of the picked connection, as the SQL Editor screen does', () => {
    mockSchemaSourceId = 'ducklake-i1';
    renderView();

    expect(mockCompletionsArgs).toEqual({
      projectId: 'p1',
      filePath: PLAIN_FILE,
      enabled: true,
      schemaSourceId: 'ducklake-i1',
    });
  });

  it('Run runs every query of the file, as on screen, on the picked connection', () => {
    renderView();

    pressRun();

    expect(mockRunPlainSql).toHaveBeenCalledWith({
      project,
      connectionId: 'picked-conn',
      sql: FILE,
      limit: 100,
    });
    // Not through Studio's Query Results panel
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it('runs the text as written, Jinja or not', () => {
    renderView();

    pressRun();

    expect(mockRunPlainSql.mock.calls[0][0].sql).toContain(
      '{{ ref("orders") }}',
    );
    expect(mockToastInfo).not.toHaveBeenCalled();
  });

  it('Run runs nothing while the editor is not on screen', () => {
    mockEditor = undefined;
    renderView();

    pressRun();

    expect(mockRunPlainSql).not.toHaveBeenCalled();
  });

  it('shows Run as running while a plain SQL run of this project is going', () => {
    mockPlainSqlRun = { isRunning: true, projectId: 'p1' };
    renderView();

    expect(mockRunAction!.isRunning).toBe(true);
  });

  it("doesn't show Run as running for another project's run", () => {
    mockPlainSqlRun = { isRunning: true, projectId: 'other' };
    renderView();

    expect(mockRunAction!.isRunning).toBe(false);
  });

  it('a gutter arrow runs its statement on the picked connection', () => {
    renderView();

    act(() => mockRunArrowsArgs.onRun('select 7'));

    expect(mockRunPlainSql).toHaveBeenCalledWith(
      expect.objectContaining({ connectionId: 'picked-conn', sql: 'select 7' }),
    );
  });

  it('greys out Run and runs nothing from an arrow while no connection is picked', () => {
    mockConnectionId = undefined;
    renderView();

    expect(mockRunAction).toEqual(
      expect.objectContaining({
        disabled: true,
        tooltip: 'Pick a connection in the Data section first',
      }),
    );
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

  it("splits statements the picked connection's own way when it has one (Oracle)", () => {
    mockConnectionType = 'oracle';
    renderView();

    expect(mockRunArrowsArgs.parseStatements).toBe(mockOracleParse);
  });

  it('splits statements the generic way for other connections', () => {
    mockConnectionType = 'postgres';
    renderView();

    expect(mockRunArrowsArgs.parseStatements).toBe(
      jest.requireActual('../../../src/extensionApi/studio/sqlStatements')
        .parseSqlEditorStatements,
    );
  });
});

describe('SQL Editor file editor: dbt SQL of a dbt project', () => {
  it.each([
    '/shop/models/orders.sql',
    '/shop/analyses/orders.sql',
    '/shop/macros/cents_to_dollars.sql',
    '/shop/tests/assert_positive_total.sql',
    '/shop/snapshots/orders_snapshot.sql',
  ])(
    '%s is not run as written: no Run, no gutter arrows, no table suggestions',
    (filePath) => {
      mockActiveFilePath = filePath;
      renderView();

      expect(mockRunAction).toBeNull();
      expect(mockRunArrowsArgs.enabled).toBe(false);
      expect(mockCompletionsArgs.enabled).toBe(false);
    },
  );
});

describe('SQL Editor file editor: a project without dbt', () => {
  it('runs every .sql file as written, whatever its folder', () => {
    mockActiveFilePath = '/shop/models/orders.sql';
    renderView({ project: analyticsProject });

    expect(mockRunAction).toEqual(expect.objectContaining({ label: 'Run' }));
    expect(mockRunArrowsArgs.enabled).toBe(true);
  });

  it('runs every .sql file as written while the dbt extension is not running', () => {
    withoutDbt();
    mockActiveFilePath = '/shop/models/orders.sql';
    renderView();

    expect(mockRunAction).toEqual(expect.objectContaining({ label: 'Run' }));
    expect(mockRunArrowsArgs.enabled).toBe(true);
  });
});

describe('SQL Editor file editor: with another extension’s additions on top', () => {
  it('hands the additions to the editor tab and keeps its own run controls', () => {
    mockActiveFilePath = PLAIN_FILE;
    const onExecuteQuery = jest.fn();
    const onExecuteCte = jest.fn();
    render(
      <SqlFileEditor
        project={project}
        sqlLanguage="jinja-sql"
        onExecuteQuery={onExecuteQuery}
        onExecuteCte={onExecuteCte}
        extraActions={<button type="button">AI</button>}
      />,
    );

    expect(mockEditorTabsProps).toEqual(
      expect.objectContaining({
        project,
        sqlLanguage: 'jinja-sql',
        onExecuteQuery,
        onExecuteCte,
      }),
    );
    expect(screen.getByText('AI')).toBeTruthy();
    expect(mockRunAction).toEqual(
      expect.objectContaining({ id: 'dbt.plainSql.run' }),
    );
  });
});
