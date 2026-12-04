let gitMock: any;

jest.mock('simple-git', () => ({
  __esModule: true,
  default: jest.fn(() => gitMock),
}));

jest.mock('../../../../src/main/services/settings.service', () => ({
  __esModule: true,
  default: {
    loadSettings: jest.fn().mockResolvedValue({ projectsDirectory: '/tmp' }),
  },
}));

jest.mock('../../../../src/main/services/connectors.service', () => ({
  __esModule: true,
  default: {
    configureConnection: jest.fn(),
  },
}));

jest.mock('../../../../src/main/services/projectTypes.service', () => ({
  __esModule: true,
  default: {
    readCloned: jest.fn().mockResolvedValue(null),
  },
}));

import GitService, {
  isAuthError,
} from '../../../../src/main/services/git.service';
// eslint-disable-next-line import/first
import ConnectorsService from '../../../../src/main/services/connectors.service';
// eslint-disable-next-line import/first
import ProjectTypesService from '../../../../src/main/services/projectTypes.service';

describe('GitService (main)', () => {
  beforeEach(() => {
    gitMock = {
      status: jest.fn(),
      clone: jest.fn().mockResolvedValue(undefined),
      raw: jest.fn(),
      getRemotes: jest.fn(),
      log: jest.fn(),
      fetch: jest.fn(),
    };

    jest.clearAllMocks();
  });

  describe('isAuthError', () => {
    it('returns true for known auth error messages', () => {
      expect(
        isAuthError({ message: 'fatal: Authentication failed for https://x' }),
      ).toBe(true);

      expect(isAuthError({ stderr: 'Permission denied (publickey).' })).toBe(
        true,
      );
    });

    it('returns false when error has no message/stderr', () => {
      expect(isAuthError({})).toBe(false);
      expect(isAuthError(null)).toBe(false);
    });
  });

  describe('isRepoInitialized', () => {
    it('returns true when git.status succeeds', async () => {
      gitMock.status.mockResolvedValue({});

      const service = new GitService();
      await expect(service.isRepoInitialized('/tmp/repo')).resolves.toBe(true);
      expect(gitMock.status).toHaveBeenCalled();
    });

    it('returns false when git.status throws', async () => {
      gitMock.status.mockRejectedValue(new Error('not a git repository'));

      const service = new GitService();
      await expect(service.isRepoInitialized('/tmp/repo')).resolves.toBe(false);
    });
  });

  describe('getAheadBehindCount', () => {
    it('returns null when tracking is not set', async () => {
      const service = new GitService();
      jest.spyOn(service, 'isTrackingSet').mockResolvedValue(false);

      await expect(
        service.getAheadBehindCount('/tmp/repo'),
      ).resolves.toBeNull();
      expect(gitMock.raw).not.toHaveBeenCalled();
    });

    it('parses ahead/behind values when tracking is set', async () => {
      const service = new GitService();
      jest.spyOn(service, 'isTrackingSet').mockResolvedValue(true);

      gitMock.raw.mockResolvedValue('2\t3');

      await expect(service.getAheadBehindCount('/tmp/repo')).resolves.toEqual({
        ahead: 2,
        behind: 3,
      });

      expect(gitMock.raw).toHaveBeenCalledWith([
        'rev-list',
        '--left-right',
        '--count',
        'HEAD...@{upstream}',
      ]);
    });

    it('returns null when git rev-list fails', async () => {
      const service = new GitService();
      jest.spyOn(service, 'isTrackingSet').mockResolvedValue(true);

      const consoleErrorSpy = jest
        .spyOn(console, 'error')
        .mockImplementation(() => undefined);

      gitMock.raw.mockRejectedValue(new Error('no upstream configured'));

      await expect(
        service.getAheadBehindCount('/tmp/repo'),
      ).resolves.toBeNull();

      consoleErrorSpy.mockRestore();
    });
  });

  describe('getProjectGitSummary', () => {
    it('returns the active branch', async () => {
      gitMock.status.mockResolvedValue({ current: 'feature/icons' });

      await expect(
        new GitService().getProjectGitSummary('/tmp/repo'),
      ).resolves.toEqual({ currentBranch: 'feature/icons' });
    });

    it('returns no branch name when Git cannot name one', async () => {
      gitMock.status.mockResolvedValue({ current: null });

      await expect(
        new GitService().getProjectGitSummary('/tmp/repo'),
      ).resolves.toEqual({ currentBranch: null });
    });

    it('only reads the status, so it stays fast and cannot trigger a login prompt', async () => {
      gitMock.status.mockResolvedValue({ current: 'main' });

      await new GitService().getProjectGitSummary('/tmp/repo');

      expect(gitMock.status).toHaveBeenCalledTimes(1);
      expect(gitMock.fetch).not.toHaveBeenCalled();
      expect(gitMock.getRemotes).not.toHaveBeenCalled();
      expect(gitMock.log).not.toHaveBeenCalled();
    });

    it('returns null when the folder is not a Git repository', async () => {
      gitMock.status.mockRejectedValue(new Error('not a git repository'));

      await expect(
        new GitService().getProjectGitSummary('/tmp/repo'),
      ).resolves.toBeNull();
    });
  });

  // What a cloned repository holds is read by the project type that
  // recognizes it (dbt: dbt_project.yml and profiles.yml).
  describe('cloneRepo', () => {
    const url = 'https://example.com/acme/shop-repo.git';
    const readCloned = ProjectTypesService.readCloned as jest.Mock;
    const configureConnection =
      ConnectorsService.configureConnection as jest.Mock;

    it('returns the repository folder when no project type recognizes it', async () => {
      readCloned.mockResolvedValue(null);

      await expect(new GitService().cloneRepo(url)).resolves.toEqual({
        path: '/tmp/shop_repo',
        name: 'shop_repo',
        connectionId: undefined,
      });
      expect(readCloned).toHaveBeenCalledWith('/tmp/shop_repo');
      expect(configureConnection).not.toHaveBeenCalled();
    });

    it("returns the project's own folder, its fields and the connection its files describe", async () => {
      const connectionInput = { type: 'duckdb', name: 'shop' };
      readCloned.mockResolvedValue({
        root: '/tmp/shop_repo/analytics',
        connectionInput,
        fields: { dbtConnection: { type: 'duckdb' } },
      });
      configureConnection.mockResolvedValue('connection-1');

      await expect(new GitService().cloneRepo(url)).resolves.toEqual({
        path: '/tmp/shop_repo/analytics',
        name: 'shop_repo',
        dbtConnection: { type: 'duckdb' },
        connectionId: 'connection-1',
      });
      expect(configureConnection).toHaveBeenCalledWith({
        connection: connectionInput,
      });
    });

    it('saves no connection when the project files describe none', async () => {
      readCloned.mockResolvedValue({ root: '/tmp/shop_repo', fields: {} });

      await expect(new GitService().cloneRepo(url)).resolves.toEqual({
        path: '/tmp/shop_repo',
        name: 'shop_repo',
        connectionId: undefined,
      });
      expect(configureConnection).not.toHaveBeenCalled();
    });
  });
});
