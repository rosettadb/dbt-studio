import { EventEmitter } from 'events';
import { spawn } from 'child_process';
import SettingsService from '../../../../../src/main/services/settings.service';
import { executeDbtCommand } from '../../../../../src/extensions/dbt/main/agent/dbt.tools';

jest.mock('child_process', () => ({
  spawn: jest.fn(),
  exec: jest.fn(),
  execFile: jest.fn(),
  execFileSync: jest.fn(),
}));
jest.mock('../../../../../src/main/services/settings.service', () => ({
  __esModule: true,
  default: { loadSettings: jest.fn() },
}));
jest.mock(
  '../../../../../src/extensions/dbt/main/runtime/dbtCoreVersion.service',
  () => ({
    DbtCoreVersionService: {
      checkProjectAdapterCompatibility: jest.fn().mockResolvedValue({
        adapter: { canExecute: true },
      }),
    },
  }),
);
jest.mock('../../../../../src/main/services/agent.service', () => ({
  __esModule: true,
  default: {
    currentAgentContext: null,
    getAgentContext: jest.fn(),
  },
}));

const spawnMock = spawn as jest.MockedFunction<typeof spawn>;
// dbt sits next to the Python of the managed environment.
const loadSettingsMock = SettingsService.loadSettings as jest.Mock;

describe('executeDbtCommand', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    loadSettingsMock.mockResolvedValue({ pythonPath: '/managed/python' });
  });

  it('returns a failed envelope with output and exit code', async () => {
    const child = new EventEmitter() as any;
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    spawnMock.mockImplementation(() => {
      queueMicrotask(() => {
        child.stdout.emit('data', Buffer.from('Summary: 8 total | 4 error\n'));
        child.emit('close', 1);
      });
      return child;
    });

    const command = executeDbtCommand({
      command: 'run',
      projectPath: '/project',
      toolName: 'studio_cli_run_dbt',
      requireApproval: false,
    });

    await expect(command).resolves.toEqual(
      expect.objectContaining({
        ok: false,
        exitCode: 1,
        error: 'Command failed with code 1',
        output: expect.stringContaining('4 error'),
      }),
    );
  });
});
