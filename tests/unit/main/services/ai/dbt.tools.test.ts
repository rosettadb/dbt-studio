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

describe('executeDbtCommand: project agent and Studio agent', () => {
  const succeed = () => {
    const child = new EventEmitter() as any;
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    spawnMock.mockImplementation(() => {
      queueMicrotask(() => {
        child.stdout.emit('data', Buffer.from('Done.\n'));
        child.emit('close', 0);
      });
      return child;
    });
  };
  const run = (command: string, more: Record<string, unknown> = {}) =>
    executeDbtCommand({
      command,
      projectPath: '/project',
      toolName: 'runDbtCommand',
      requireApproval: false,
      ...more,
    });

  beforeEach(() => {
    jest.clearAllMocks();
    loadSettingsMock.mockResolvedValue({ pythonPath: '/managed/python' });
  });

  describe('project agent (unchanged)', () => {
    it.each(['build', 'show', 'ls', 'parse', 'retry', 'run-operation'])(
      'refuses dbt %s',
      async (command) => {
        await expect(run(command)).resolves.toEqual(
          expect.objectContaining({ ok: false }),
        );
        expect(spawnMock).not.toHaveBeenCalled();
      },
    );

    it('keeps the studio_cli_run_dbt list', async () => {
      await expect(
        run('build', {
          toolName: 'studio_cli_run_dbt',
          allowedCommands: ['run', 'test'],
        }),
      ).resolves.toEqual(expect.objectContaining({ ok: false }));
    });

    it('runs dbt with its usual environment', async () => {
      const previous = process.env.DBT_USE_COLORS;
      process.env.DBT_USE_COLORS = 'true';
      try {
        succeed();
        await run('run');
        const options = spawnMock.mock.calls[0][2] as any;
        expect(options.env.DBT_USE_COLORS).toBe('true');
      } finally {
        if (previous === undefined) {
          delete process.env.DBT_USE_COLORS;
        } else {
          process.env.DBT_USE_COLORS = previous;
        }
      }
    });
  });

  describe('Studio agent', () => {
    const studio = { studioAgent: true };

    it('runs dbt build', async () => {
      succeed();
      await expect(run('build', studio)).resolves.toEqual(
        expect.objectContaining({ ok: true }),
      );
      expect(spawnMock.mock.calls[0][1]).toEqual(
        expect.arrayContaining(['build']),
      );
    });

    it.each(['show', 'ls', 'list', 'parse', 'retry', 'run-operation'])(
      'refuses postponed dbt %s',
      async (command) => {
        await expect(run(command, studio)).resolves.toEqual(
          expect.objectContaining({ ok: false }),
        );
        expect(spawnMock).not.toHaveBeenCalled();
      },
    );

    it('runs build through the studio_cli_run_dbt list too', async () => {
      succeed();
      await expect(
        run('build', {
          ...studio,
          toolName: 'studio_cli_run_dbt',
          allowedCommands: ['run', 'test'],
        }),
      ).resolves.toEqual(expect.objectContaining({ ok: true }));
    });

    it('accepts a command written with the dbt prefix', async () => {
      succeed();
      await run('dbt build --select student_gpa', studio);
      const args = spawnMock.mock.calls[0][1] as string[];
      expect(args).toEqual(expect.arrayContaining(['build', 'student_gpa']));
      expect(args).not.toContain('dbt');
    });

    it('runs dbt without terminal colours', async () => {
      succeed();
      await run('run', studio);
      const options = spawnMock.mock.calls[0][2] as any;
      expect(options.env.DBT_USE_COLORS).toBe('false');
    });

    it('refuses docs serve, which never ends', async () => {
      await expect(run('docs serve', studio)).resolves.toEqual(
        expect.objectContaining({
          ok: false,
          error: expect.stringContaining('docs serve'),
        }),
      );
      expect(spawnMock).not.toHaveBeenCalled();
    });

    it('refuses docs serve when serve is passed in extraArgs', async () => {
      await expect(
        run('docs', { ...studio, extraArgs: 'serve --port 8081' }),
      ).resolves.toEqual(
        expect.objectContaining({
          ok: false,
          error: expect.stringContaining('docs serve'),
        }),
      );
      expect(spawnMock).not.toHaveBeenCalled();
    });

    it('permits docs generate', async () => {
      succeed();
      await expect(
        run('docs', { ...studio, extraArgs: 'generate' }),
      ).resolves.toEqual(expect.objectContaining({ ok: true }));
      expect(spawnMock.mock.calls[0][1]).toEqual(['docs', 'generate']);
    });

    it('still refuses commands that are not dbt subcommands', async () => {
      await expect(run('init', studio)).resolves.toEqual(
        expect.objectContaining({ ok: false }),
      );
      expect(spawnMock).not.toHaveBeenCalled();
    });
  });
});
