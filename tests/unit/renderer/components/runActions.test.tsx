import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material';
import {
  getActiveRunAction,
  registerRunAction,
  useRunAction,
  type RunAction,
} from '../../../../src/renderer/components/runActions/store';
import { RunActionBar } from '../../../../src/renderer/components/runActions/RunActionBar';

const Registrar: React.FC<{ action: RunAction | null }> = ({ action }) => {
  useRunAction(action);
  return null;
};

const renderBar = (children?: React.ReactNode) =>
  render(
    <ThemeProvider theme={createTheme()}>
      <RunActionBar />
      {children}
    </ThemeProvider>,
  );

describe('run action store', () => {
  it('shows the highest priority, and among equals the latest', () => {
    const run = jest.fn();
    const removeProject = registerRunAction({
      id: 'project',
      label: 'Build',
      run,
    });
    expect(getActiveRunAction()?.label).toBe('Build');

    const removeFile = registerRunAction({
      id: 'file',
      label: 'Run Pipeline',
      priority: 100,
      run,
    });
    expect(getActiveRunAction()?.label).toBe('Run Pipeline');

    // Changing the lower one does not take the button back
    registerRunAction({ id: 'project', label: 'Test', run });
    expect(getActiveRunAction()?.label).toBe('Run Pipeline');

    removeFile();
    expect(getActiveRunAction()?.label).toBe('Test');

    const removeOther = registerRunAction({ id: 'other', label: 'Other', run });
    expect(getActiveRunAction()?.label).toBe('Other');

    removeOther();
    // The disposer of a replaced registration no longer removes anything
    removeProject();
    expect(getActiveRunAction()?.label).toBe('Test');
    registerRunAction({ id: 'project', label: 'Test', run })();
    expect(getActiveRunAction()).toBeNull();
  });
});

describe('RunActionBar', () => {
  it('renders nothing while nothing can be run', () => {
    renderBar();

    expect(screen.queryByTestId('run-action-bar')).toBeNull();
  });

  it('shows the registered action and removes it on unmount', () => {
    const run = jest.fn();
    const view = renderBar(
      <Registrar action={{ id: 'sql.run', label: 'Run', run }} />,
    );

    fireEvent.click(screen.getByTestId('run-action-button'));
    expect(run).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('run-action-button').textContent).toBe('Run');
    expect(screen.queryByTestId('run-action-menu-button')).toBeNull();

    view.rerender(
      <ThemeProvider theme={createTheme()}>
        <RunActionBar />
      </ThemeProvider>,
    );
    expect(screen.queryByTestId('run-action-bar')).toBeNull();
  });

  it('calls the latest handler without registering again', () => {
    const first = jest.fn();
    const second = jest.fn();
    const view = renderBar(
      <Registrar action={{ id: 'a', label: 'Run', run: first }} />,
    );
    const before = getActiveRunAction();

    view.rerender(
      <ThemeProvider theme={createTheme()}>
        <RunActionBar />
        <Registrar action={{ id: 'a', label: 'Run', run: second }} />
      </ThemeProvider>,
    );
    fireEvent.click(screen.getByTestId('run-action-button'));

    expect(getActiveRunAction()).toBe(before);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('turns into Stop while a stoppable action runs', () => {
    const run = jest.fn();
    const stop = jest.fn();
    renderBar(
      <Registrar
        action={{ id: 'a', label: 'Run All', run, stop, isRunning: true }}
      />,
    );

    const button = screen.getByTestId('run-action-button');
    expect(button.getAttribute('data-running')).toBe('true');
    fireEvent.click(button);

    expect(stop).toHaveBeenCalledTimes(1);
    expect(run).not.toHaveBeenCalled();
  });

  it('only shows progress while an action that cannot be stopped runs', () => {
    const run = jest.fn();
    renderBar(
      <Registrar
        action={{ id: 'a', label: 'Run All', run, isRunning: true }}
      />,
    );

    expect(screen.getByTestId('run-action-button')).toBeDisabled();
    expect(screen.getByRole('progressbar')).toBeTruthy();
  });

  it('disables the button of an action that cannot run now', () => {
    renderBar(
      <Registrar
        action={{ id: 'a', label: 'Run', run: jest.fn(), disabled: true }}
      />,
    );

    expect(screen.getByTestId('run-action-button')).toBeDisabled();
  });

  it('lists the options and reports the one that is picked', () => {
    const onSelectOption = jest.fn();
    const run = jest.fn();
    renderBar(
      <Registrar
        action={{
          id: 'project.run',
          label: 'Run',
          run,
          selectedOptionId: 'dbt.run',
          onSelectOption,
          options: [
            { id: 'dbt.run', label: 'Run' },
            { id: 'dbt.test', label: 'Test' },
            {
              id: 'edit',
              label: 'Edit Commands…',
              selectable: false,
              dividerBefore: true,
            },
          ],
        }}
      />,
    );

    fireEvent.click(screen.getByTestId('run-action-menu-button'));
    expect(screen.getByTestId('run-action-option-dbt.run').className).toContain(
      'Mui-selected',
    );
    expect(
      screen.getByTestId('run-action-option-dbt.test').className,
    ).not.toContain('Mui-selected');

    act(() => {
      fireEvent.click(screen.getByTestId('run-action-option-dbt.test'));
    });

    expect(onSelectOption).toHaveBeenCalledWith('dbt.test');
    // Picking an option only selects it
    expect(run).not.toHaveBeenCalled();
  });
});
