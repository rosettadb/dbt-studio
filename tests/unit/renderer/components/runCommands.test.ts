import {
  formatEnvText,
  fromDraft,
  parseEnvText,
  toDraft,
  validateDraft,
} from '../../../../src/renderer/components/projectRun/runCommands';

describe('run command drafts', () => {
  it('reads NAME=value lines, keeping everything after the first "="', () => {
    expect(
      parseEnvText('PORT=8000\n\n# comment\n  URL=http://x/?a=b \nEMPTY='),
    ).toEqual({
      env: { PORT: '8000', URL: 'http://x/?a=b', EMPTY: '' },
      errors: [],
    });
  });

  it('reports lines that are not a variable', () => {
    expect(parseEnvText('PORT\n=5\nMY VAR=1\nOK=1')).toEqual({
      env: { OK: '1' },
      errors: ['PORT', '=5', 'MY VAR=1'],
    });
  });

  it('round-trips a command through its draft', () => {
    const command = {
      id: 'custom.1',
      name: 'Run API',
      command: 'uvicorn app:app --reload',
      cwd: 'services/api',
      env: { PORT: '8000', DEBUG: '1' },
    };

    expect(toDraft(command).env).toBe('PORT=8000\nDEBUG=1');
    expect(fromDraft(toDraft(command))).toEqual(command);
  });

  it('stores no empty folder or environment', () => {
    expect(
      fromDraft({
        id: 'custom.2',
        name: ' Main ',
        command: ' python main.py ',
        cwd: '  ',
        env: '',
      }),
    ).toEqual({ id: 'custom.2', name: 'Main', command: 'python main.py' });
    expect(formatEnvText(undefined)).toBe('');
  });

  it('requires a name and a command and a readable environment', () => {
    expect(
      validateDraft({ id: 'x', name: ' ', command: '', cwd: '', env: 'oops' }),
    ).toEqual({
      name: 'A name is required',
      command: 'A command is required',
      env: 'Not a NAME=value line: oops',
    });
    expect(
      validateDraft({
        id: 'x',
        name: 'Main',
        command: 'python main.py',
        cwd: '',
        env: 'A=1',
      }),
    ).toEqual({});
  });
});
