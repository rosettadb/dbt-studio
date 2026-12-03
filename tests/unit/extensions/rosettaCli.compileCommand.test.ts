import { compileCommand } from '../../../src/extensions/rosetta-cli/renderer/layers/compileCommand';
import {
  installIpcRendererMock,
  setMockPlatform,
} from '../__setup__/ipcRenderer.mock';

afterEach(() => {
  // A test may switch the mocked platform to win32.
  installIpcRendererMock();
});

describe('compileCommand', () => {
  it('should cd into <project>/rosetta using the native path join', async () => {
    const project = {
      path: '/tmp/project',
      rosettaConnection: { name: 'conn' },
    } as any;
    const settings = { rosettaPath: '/bin/rosetta' };
    const command = {
      commandType: 'rosetta',
      command: 'run',
      arguments: new Map(),
    } as any;

    const result = await compileCommand(project, settings, command);

    expect(result).toContain('cd "/tmp/project/rosetta"');
    expect(result).toContain('"/bin/rosetta"');
    expect(result).toContain('run');
    expect(result).toContain('-s conn');
  });

  it('should produce a Windows path on Windows', async () => {
    setMockPlatform('win32');
    const project = {
      path: 'C:\\tmp\\project',
      rosettaConnection: { name: 'conn' },
    } as any;
    const command = {
      commandType: 'rosetta',
      command: 'run',
      arguments: new Map(),
    } as any;

    const result = await compileCommand(
      project,
      { rosettaPath: 'C:\\bin\\rosetta.exe' },
      command,
    );

    expect(result).toContain('cd "C:\\tmp\\project\\rosetta"');
  });
});
