import { renderHook } from '@testing-library/react';
import useDbt from '../../../src/extensions/dbt/renderer/run/useDbt';

// --- what useDbt uses from Studio, with dbt's output under our control -----

const mockRunCommand = jest.fn();

jest.mock('react-toastify', () => ({
  toast: {
    info: jest.fn(),
    error: jest.fn(),
    warning: jest.fn(),
    success: jest.fn(),
  },
}));
jest.mock('../../../src/extensionApi/studio/connectionsRegistry', () => ({
  getConnectionUi: () => undefined,
  envFieldValueFor: jest.fn(),
}));
jest.mock('../../../src/extensionApi/studio/cli', () => ({
  useCli: () => ({
    runCommand: (command: string) => mockRunCommand(command),
    stopCommand: jest.fn(),
    isRunning: false,
  }),
}));
jest.mock('../../../src/extensionApi/studio/hooks', () => ({
  useAppContext: () => ({ env: 'local' }),
  useSecureStorage: () => ({
    getDatabaseUsername: async () => undefined,
    getDatabasePassword: async () => undefined,
    getDatabaseToken: async () => undefined,
    getBigQueryServiceAccountKey: async () => undefined,
    getConnectionField: async () => undefined,
  }),
}));
jest.mock('../../../src/extensionApi/studio/controllers', () => ({
  useApiKey: () => ({ data: undefined }),
  useGetConnections: () => ({
    data: [{ id: 'c1', connection: { type: 'postgres', name: 'warehouse' } }],
  }),
  useGetSettings: () => ({ data: { dbtPath: '/venv/bin/dbt' } }),
  useSetConnectionEnvVariable: () => ({ mutateAsync: jest.fn() }),
}));
jest.mock('../../../src/extensionApi/studio/connectorsService', () => ({
  materializeSnowflakeToken: jest.fn(),
}));
jest.mock('../../../src/extensionApi/studio/installTasks', () => ({
  DBT_RUNTIME_CHANGING_MESSAGE: 'dbt is changing',
  isDbtRuntimeChangeTask: () => false,
}));
jest.mock('../../../src/extensionApi/studio/taskManager', () => ({
  TaskManagerContext: jest.requireActual('react').createContext(undefined),
}));
jest.mock(
  '../../../src/extensions/dbt/renderer/runtime/dbtVersions.controller',
  () => ({
    useCheckProjectAdapterCompatibility: () => async () => ({
      adapter: { canExecute: true },
    }),
  }),
);
jest.mock(
  '../../../src/extensions/dbt/renderer/runHistory/useDbtRunHistory',
  () => ({
    useDbtRunHistory: () => ({
      recordCommandStart: jest.fn(),
      recordCommandFinished: jest.fn(),
      recordCommandFailed: jest.fn(),
    }),
  }),
);

const project = {
  id: 'p1',
  name: 'shop',
  path: '/shop',
  connectionId: 'c1',
} as any;

/** What `dbt compile` prints, after the command line the CLI echoes */
const dbtPrints = (...lines: string[]) =>
  mockRunCommand.mockResolvedValue({
    output: ['cd "/shop" && "/venv/bin/dbt" compile', ...lines],
    error: [],
    exitCode: 0,
  });

const compile = (selector: string) => {
  const { result } = renderHook(() => useDbt());
  return result.current.compile(project, selector);
};

describe('dbt compile: reading the compiled SQL', () => {
  beforeEach(() => jest.clearAllMocks());

  it('passes the selector to dbt, e.g. an analysis by its file path', async () => {
    dbtPrints("12:00:00  Compiled node 'orders' is:", 'select 1 as id');

    await compile('"path:analyses/orders.sql"');

    expect(mockRunCommand).toHaveBeenCalledWith(
      'cd "/shop" && "/venv/bin/dbt" compile --select "path:analyses/orders.sql"',
    );
  });

  it("returns the selected node's SQL", async () => {
    dbtPrints(
      '12:00:00  Running with dbt=1.9.0',
      "12:00:01  Compiled node 'orders' is:",
      'select id',
      'from raw.orders',
    );

    await expect(compile('orders')).resolves.toBe('select id\nfrom raw.orders');
  });

  it("keeps only the first node's SQL when dbt prints two", async () => {
    // A model and an analysis both named "orders", both matched
    dbtPrints(
      "12:00:01  Compiled node 'orders' is:",
      'select 1 as from_the_model',
      "12:00:01  Compiled node 'orders' is:",
      'select 2 as from_the_analysis',
    );

    await expect(compile('orders')).resolves.toBe('select 1 as from_the_model');
  });
});
