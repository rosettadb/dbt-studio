import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Link, MemoryRouter } from 'react-router-dom';
import { TelemetryDialog } from '../../../src/renderer/components/modals/telemetryDialog';
import { TelemetrySettings } from '../../../src/renderer/components/settings/TelemetrySettings';
import { useReportOpenTool } from '../../../src/renderer/hooks/useReportOpenTool';
import { watchWindowErrors } from '../../../src/renderer/services/telemetry.service';
import '../../../src/renderer/components/sidebar/elements';

const { ipcRenderer } = (window as any).electron;
const OFF = { usage: false, crash: false };

const answerWith = (needsAnswer: boolean, choice = OFF) =>
  ipcRenderer.invoke.mockImplementation(async (channel: string) =>
    channel === 'telemetry:choice:get' ? { needsAnswer, choice } : undefined,
  );

beforeEach(() => {
  ipcRenderer.invoke.mockReset();
  ipcRenderer.sendMessage.mockReset();
});

describe('the popup', () => {
  it.each([
    ['Save', { usage: true, crash: true }],
    ['No thanks', OFF],
    ['close', OFF],
  ])('saves the answer of %s', async (button, choice) => {
    answerWith(true);
    render(<TelemetryDialog />);
    await screen.findByText('Help improve Rosetta DBT Studio');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: button }));
    });
    expect(ipcRenderer.invoke).toHaveBeenLastCalledWith(
      'telemetry:choice:set',
      choice,
    );
  });

  it('shows both options alike, and saves only the ticked one', async () => {
    answerWith(true);
    render(<TelemetryDialog />);
    const usage = await screen.findByText('Anonymous Usage Analytics');
    const crash = screen.getByText('Crash & Error Diagnostics');
    expect(crash.className).toBe(usage.className);
    fireEvent.click(crash);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    expect(ipcRenderer.invoke).toHaveBeenLastCalledWith(
      'telemetry:choice:set',
      { usage: true, crash: false },
    );
  });

  it('stays away once answered', async () => {
    answerWith(false);
    await act(async () => {
      render(<TelemetryDialog />);
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

it('the settings page has two switches that save', async () => {
  answerWith(false, { usage: true, crash: true });
  await act(async () => {
    render(<TelemetrySettings />);
  });
  const switches = screen.getAllByRole('checkbox');
  expect(switches).toHaveLength(2);
  await act(async () => {
    fireEvent.click(switches[1]);
  });
  expect(ipcRenderer.invoke).toHaveBeenLastCalledWith('telemetry:choice:set', {
    usage: true,
    crash: false,
  });
  expect(switches[1]).not.toBeChecked();
});

it('reports the tool on screen', () => {
  const Tool = ({ over }: { over: string | null }) => {
    useReportOpenTool(over);
    return <Link to="/app/data-lake/instances/secret-name">go</Link>;
  };
  const view = (over: string | null) => (
    <MemoryRouter initialEntries={['/app']}>
      <Tool over={over} />
    </MemoryRouter>
  );
  const { rerender, unmount } = render(view(null));
  fireEvent.click(screen.getByText('go'));
  rerender(view('ai-workspace'));
  unmount();
  expect(ipcRenderer.sendMessage.mock.calls).toEqual([
    ['telemetry:tool', 'home'],
    ['telemetry:tool', 'data-lake'],
    ['telemetry:tool', 'ai-workspace'],
    ['telemetry:tool', null],
  ]);
});

it('reports window errors without their message', () => {
  watchWindowErrors();
  const failWith = (error: unknown) =>
    window.dispatchEvent(
      Object.assign(new Event('unhandledrejection'), { reason: error }),
    );
  failWith(Object.assign(new Error('Canceled'), { name: 'Canceled' }));
  failWith('text');
  expect(ipcRenderer.sendMessage).not.toHaveBeenCalled();
  failWith(new TypeError('salaries'));
  expect(ipcRenderer.sendMessage).toHaveBeenCalledWith('telemetry:error', {
    name: 'TypeError',
    code: undefined,
    // Only the lines that say where it happened.
    stack: expect.stringMatching(/^(\n +at .+)+$/),
  });
  failWith(Object.assign(new RangeError('salaries'), { stack: 5 }));
  expect(ipcRenderer.sendMessage).toHaveBeenLastCalledWith('telemetry:error', {
    name: 'RangeError',
    code: undefined,
    stack: undefined,
  });
});
