import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material';
import type { Project } from '../../../../src/types/backend';
import type { ProjectRunOption } from '../../../../src/types/projectTypes';
import type { PtySessionInfo } from '../../../../src/types/pty';
import { ProjectRunActions } from '../../../../src/renderer/components/projectRun';
import { RunActionBar } from '../../../../src/renderer/components/runActions/RunActionBar';

let mockEnv: 'local' | 'cloud' = 'local';
let mockTypeOptions: ProjectRunOption[] | null = null;
let mockSessions: Partial<PtySessionInfo>[] = [];
const mockUpdateProject = jest.fn();
const mockRunProjectCommand = jest.fn();
const mockStopProjectCommand = jest.fn();

jest.mock('../../../../src/renderer/hooks', () => ({
  useAppContext: () => ({ env: mockEnv }),
}));

jest.mock('../../../../src/renderer/controllers', () => ({
  useUpdateProject: () => ({ mutate: mockUpdateProject, isLoading: false }),
}));

jest.mock('../../../../src/renderer/components/projectTypes', () => ({
  projectTypeUiOf: () => ({
    RunOptions: mockTypeOptions
      ? ({
          children,
        }: {
          children: (options: ProjectRunOption[]) => React.ReactNode;
        }) => children(mockTypeOptions ?? [])
      : undefined,
  }),
}));

jest.mock(
  '../../../../src/renderer/components/terminal/shell/shellSessions',
  () => ({ shellSessions: { init: () => Promise.resolve() } }),
);

jest.mock(
  '../../../../src/renderer/components/terminal/shell/useShellSessions',
  () => ({
    useProjectShellSessions: () => ({ sessions: mockSessions }),
    runProjectCommand: (...args: unknown[]) => mockRunProjectCommand(...args),
    stopProjectCommand: (...args: unknown[]) => mockStopProjectCommand(...args),
  }),
);

const apiCommand = {
  id: 'custom.api',
  name: 'Run API',
  command: 'uvicorn app:app',
};

const baseProject: Project = {
  id: 'p1',
  name: 'Shop',
  path: '/projects/shop',
  createdAt: '2026-01-01',
  connectionId: 'c1',
};

const dbtRun = jest.fn();
const dbtTest = jest.fn();
const dbtOptions = (): ProjectRunOption[] => [
  { id: 'rosetta.raw-layer', label: 'Raw Layer', run: jest.fn() },
  { id: 'dbt.run', label: 'Run', run: dbtRun },
  { id: 'dbt.test', label: 'Test', run: dbtTest },
];

const renderFor = (project: Project) =>
  render(
    <ThemeProvider theme={createTheme()}>
      <RunActionBar />
      <ProjectRunActions project={project} />
    </ThemeProvider>,
  );

const button = () => screen.getByTestId('run-action-button');

describe('ProjectRunActions', () => {
  beforeEach(() => {
    mockEnv = 'local';
    mockTypeOptions = dbtOptions();
    mockSessions = [];
    jest.clearAllMocks();
  });

  it('runs dbt "Run" until the user picks something else', () => {
    renderFor(baseProject);

    expect(button().textContent).toBe('Run');
    fireEvent.click(button());

    expect(dbtRun).toHaveBeenCalledTimes(1);
  });

  it('runs the option that was picked last', () => {
    renderFor({ ...baseProject, selectedRunOptionId: 'dbt.test' });

    expect(button().textContent).toBe('Test');
    fireEvent.click(button());

    expect(dbtTest).toHaveBeenCalledTimes(1);
    expect(dbtRun).not.toHaveBeenCalled();
  });

  it('remembers a picked option on the project without running it', () => {
    renderFor(baseProject);

    fireEvent.click(screen.getByTestId('run-action-menu-button'));
    fireEvent.click(screen.getByTestId('run-action-option-dbt.test'));

    expect(mockUpdateProject).toHaveBeenCalledWith(
      { ...baseProject, selectedRunOptionId: 'dbt.test' },
      expect.anything(),
    );
    expect(dbtTest).not.toHaveBeenCalled();
  });

  it('falls back to the default when the picked option is gone', () => {
    renderFor({ ...baseProject, selectedRunOptionId: 'custom.deleted' });

    expect(button().textContent).toBe('Run');
  });

  it('lists the project commands after the type options and runs one in a terminal', () => {
    const project = {
      ...baseProject,
      runCommands: [apiCommand],
      selectedRunOptionId: apiCommand.id,
    };
    renderFor(project);

    expect(button().textContent).toBe('Run API');
    fireEvent.click(button());
    expect(mockRunProjectCommand).toHaveBeenCalledWith(project, apiCommand);

    fireEvent.click(screen.getByTestId('run-action-menu-button'));
    const ids = screen
      .getAllByRole('menuitem')
      .map((item) => item.getAttribute('data-testid'));
    expect(ids).toEqual([
      'run-action-option-rosetta.raw-layer',
      'run-action-option-dbt.run',
      'run-action-option-dbt.test',
      'run-action-option-custom.api',
      'run-action-option-project.edit-commands',
    ]);
  });

  it('is Stop while the command has a live terminal session', () => {
    mockSessions = [{ id: 's1', runId: apiCommand.id, exited: false }];
    renderFor({
      ...baseProject,
      runCommands: [apiCommand],
      selectedRunOptionId: apiCommand.id,
    });

    expect(button().getAttribute('data-running')).toBe('true');
    fireEvent.click(button());

    expect(mockStopProjectCommand).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'p1' }),
      apiCommand.id,
    );
    expect(mockRunProjectCommand).not.toHaveBeenCalled();
  });

  it('is Run again once the session of the command has exited', () => {
    mockSessions = [{ id: 's1', runId: apiCommand.id, exited: true }];
    renderFor({
      ...baseProject,
      runCommands: [apiCommand],
      selectedRunOptionId: apiCommand.id,
    });

    expect(button().getAttribute('data-running')).toBe('false');
  });

  it('has no project commands in the cloud environment', () => {
    mockEnv = 'cloud';
    renderFor({
      ...baseProject,
      runCommands: [apiCommand],
      selectedRunOptionId: apiCommand.id,
    });

    expect(button().textContent).toBe('Run');
    fireEvent.click(screen.getByTestId('run-action-menu-button'));
    expect(screen.queryByTestId('run-action-option-custom.api')).toBeNull();
    expect(
      screen.queryByTestId('run-action-option-project.edit-commands'),
    ).toBeNull();
  });

  it('offers to add a command when the project has nothing to run', () => {
    mockTypeOptions = null;
    renderFor(baseProject);

    expect(button().textContent).toBe('Add Run Command');
    expect(screen.queryByTestId('run-action-menu-button')).toBeNull();
    fireEvent.click(button());

    expect(screen.getByTestId('run-commands-modal')).toBeTruthy();
  });

  it('shows no Run button for a project with nothing to run in the cloud', () => {
    mockEnv = 'cloud';
    mockTypeOptions = null;
    renderFor(baseProject);

    expect(screen.queryByTestId('run-action-bar')).toBeNull();
  });

  it('saves the edited commands on the project', () => {
    renderFor(baseProject);

    fireEvent.click(screen.getByTestId('run-action-menu-button'));
    fireEvent.click(
      screen.getByTestId('run-action-option-project.edit-commands'),
    );
    fireEvent.click(screen.getByTestId('run-commands-add'));
    // An empty command is not saved
    fireEvent.click(screen.getByTestId('run-commands-save'));
    expect(mockUpdateProject).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Name'), {
      target: { value: 'Main' },
    });
    fireEvent.change(screen.getByLabelText('Command'), {
      target: { value: 'python main.py' },
    });
    fireEvent.change(screen.getByLabelText('Environment variables'), {
      target: { value: 'PORT=8000' },
    });
    fireEvent.click(screen.getByTestId('run-commands-save'));

    expect(mockUpdateProject).toHaveBeenCalledTimes(1);
    const [saved] = mockUpdateProject.mock.calls[0];
    expect(saved).toMatchObject({ id: 'p1', connectionId: 'c1' });
    expect(saved.runCommands).toEqual([
      {
        id: expect.stringMatching(/^custom\./),
        name: 'Main',
        command: 'python main.py',
        env: { PORT: '8000' },
      },
    ]);
  });
});
