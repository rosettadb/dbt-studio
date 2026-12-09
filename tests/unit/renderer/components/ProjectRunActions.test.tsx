import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material';
import type { Project } from '../../../../src/types/backend';
import type { ProjectRunOption } from '../../../../src/types/projectTypes';
import type { PtySessionInfo } from '../../../../src/types/pty';
import type {
  ProjectMenuGroup,
  ProjectMenuItem,
} from '../../../../src/extensionApi/renderer';
import {
  projectMenuGroups,
  projectMenuItems,
} from '../../../../src/extensionHost/renderer/contributions.renderer';
import { ProjectRunActions } from '../../../../src/renderer/components/projectRun';
import { RunActionBar } from '../../../../src/renderer/components/runActions/RunActionBar';

let mockEnv: 'local' | 'cloud' = 'local';
// What the "dbt" group of the tests offers; null adds no group at all.
let groupOptions: ProjectRunOption[] | null = null;
let added: Array<{ dispose: () => void }> = [];
let mockSessions: Partial<PtySessionInfo>[] = [];
const mockUpdateProject = jest.fn();
const mockRunProjectCommand = jest.fn();
const mockStopProjectCommand = jest.fn();

jest.mock('../../../../src/renderer/hooks', () => ({
  useAppContext: () => ({ env: mockEnv }),
}));

const mockSettings = { rosettaPath: '/bin/rosetta' };

jest.mock('../../../../src/renderer/controllers', () => ({
  useUpdateProject: () => ({ mutate: mockUpdateProject, isLoading: false }),
  useGetSettings: () => ({ data: mockSettings }),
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
  { id: 'dbt.build', label: 'Build', run: jest.fn() },
  { id: 'dbt.run', label: 'Run', run: dbtRun, isDefault: true },
  { id: 'dbt.test', label: 'Test', run: dbtTest },
];

type GroupProps = React.ComponentProps<ProjectMenuGroup['Component']>;

// A group as an extension adds it: a component that hands over its options.
const addGroup = (
  id: string,
  options: () => ProjectRunOption[],
  rest: { order?: number; when?: (project: Project) => boolean } = {},
) => {
  const Component: React.FC<GroupProps> = ({ children }) => (
    <>{children(options())}</>
  );
  added.push(projectMenuGroups.add({ id, ...rest, Component }));
};

const addItem = (item: Partial<ProjectMenuItem> & { id: string }) =>
  added.push(
    projectMenuItems.add({
      name: item.id,
      subTitle: '',
      icon: () => null,
      onSelect: jest.fn(),
      ...item,
    }),
  );

const renderFor = (project: Project) => {
  if (groupOptions)
    addGroup('dbt.commands', () => groupOptions ?? [], { order: 0 });
  return render(
    <ThemeProvider theme={createTheme()}>
      <RunActionBar />
      <ProjectRunActions project={project} />
    </ThemeProvider>,
  );
};

const optionIds = () => {
  fireEvent.click(screen.getByTestId('run-action-menu-button'));
  return screen
    .getAllByRole('menuitem')
    .map((item) => item.getAttribute('data-testid'));
};

const button = () => screen.getByTestId('run-action-button');

describe('ProjectRunActions', () => {
  beforeEach(() => {
    mockEnv = 'local';
    groupOptions = dbtOptions();
    mockSessions = [];
    jest.clearAllMocks();
  });

  afterEach(() => {
    added.forEach((entry) => entry.dispose());
    added = [];
  });

  it('runs the default option until the user picks something else', () => {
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

  it('lists the project commands after what extensions added and runs one in a terminal', () => {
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
      'run-action-option-dbt.build',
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
    groupOptions = null;
    renderFor(baseProject);

    expect(button().textContent).toBe('Add Run Command');
    expect(screen.queryByTestId('run-action-menu-button')).toBeNull();
    fireEvent.click(button());

    expect(screen.getByTestId('run-commands-modal')).toBeTruthy();
  });

  it('shows no Run button for a project with nothing to run in the cloud', () => {
    mockEnv = 'cloud';
    groupOptions = null;
    renderFor(baseProject);

    expect(screen.queryByTestId('run-action-bar')).toBeNull();
  });

  it('puts the entries and groups of all extensions in one list, by order', () => {
    addItem({ id: 'rosetta.layer.raw', order: -300 });
    addItem({ id: 'pipeline.run-local', order: 200 });
    addGroup(
      'jobs',
      () => [{ id: 'jobs.run', label: 'Run Job', run: jest.fn() }],
      {
        order: 100,
      },
    );
    renderFor(baseProject);

    expect(optionIds()).toEqual([
      'run-action-option-rosetta.layer.raw',
      'run-action-option-dbt.build',
      'run-action-option-dbt.run',
      'run-action-option-dbt.test',
      'run-action-option-jobs.run',
      'run-action-option-pipeline.run-local',
      'run-action-option-project.edit-commands',
    ]);
  });

  it('leaves out what says it is not for this project', () => {
    groupOptions = null;
    const isShop = (project: Project) => project.name === 'Shop';
    addGroup('dbt.commands', dbtOptions, {
      when: (project) => !isShop(project),
    });
    addItem({ id: 'mine', when: isShop });
    addItem({ id: 'not-mine', when: (project) => !isShop(project) });
    renderFor(baseProject);

    expect(optionIds()).toEqual([
      'run-action-option-mine',
      'run-action-option-project.edit-commands',
    ]);
  });

  it('shows the entries of the environment Studio runs things in', () => {
    mockEnv = 'cloud';
    addItem({ id: 'local', localOnly: true });
    addItem({ id: 'cloud', cloudOnly: true });
    addItem({ id: 'both' });
    renderFor(baseProject);

    const ids = optionIds();
    expect(ids).toContain('run-action-option-cloud');
    expect(ids).toContain('run-action-option-both');
    expect(ids).not.toContain('run-action-option-local');
  });

  it('runs a picked entry with the project and the settings', () => {
    const onSelect = jest.fn();
    addItem({
      id: 'rosetta.layer.raw',
      name: 'Raw Layer',
      order: -300,
      onSelect,
    });
    const project = {
      ...baseProject,
      selectedRunOptionId: 'rosetta.layer.raw',
    };
    renderFor(project);

    expect(button().textContent).toBe('Raw Layer');
    fireEvent.click(button());

    expect(onSelect).toHaveBeenCalledWith({ project, settings: mockSettings });
  });

  it('starts with the entry that says it is the default', () => {
    groupOptions = null;
    addItem({ id: 'first', name: 'First', order: 1 });
    addItem({ id: 'second', name: 'Second', order: 2, isDefault: true });
    renderFor(baseProject);

    expect(button().textContent).toBe('Second');
  });

  it('starts with the first entry when none is the default', () => {
    groupOptions = null;
    addItem({ id: 'first', name: 'First', order: 1 });
    addItem({ id: 'second', name: 'Second', order: 2 });
    renderFor(baseProject);

    expect(button().textContent).toBe('First');
  });

  it('shows progress, and starts nothing, while a busy entry runs', () => {
    addItem({ id: 'rosetta.layer.raw', order: -300, useIsBusy: () => true });
    renderFor(baseProject);

    // dbt "Run" is what the button would run, and it waits.
    expect(button().textContent).toBe('Run');
    expect(button().getAttribute('data-running')).toBe('true');
    expect(button()).toBeDisabled();
  });

  it('keeps an independent option out of the waiting', () => {
    groupOptions = [
      { id: 'dbt.run', label: 'Run', run: dbtRun, isRunning: true },
      {
        id: 'dbt.docs-serve',
        label: 'Serve Docs',
        run: jest.fn(),
        independent: true,
      },
    ];
    renderFor({ ...baseProject, selectedRunOptionId: 'dbt.docs-serve' });

    expect(button().textContent).toBe('Serve Docs');
    expect(button().getAttribute('data-running')).toBe('false');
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
