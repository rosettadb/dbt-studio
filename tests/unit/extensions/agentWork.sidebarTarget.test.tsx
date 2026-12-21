import { act, renderHook } from '@testing-library/react';
import {
  forgetNotebookAgentWork,
  listenToNotebookAgentWork,
  openRequestFromSearch as notebookFromSearch,
} from '../../../src/extensions/notebooks/renderer/agentNotebookWork';
import { notebooksNavigationItem } from '../../../src/extensions/notebooks/renderer/contributions';
import {
  forgetAnalyticsAgentWork,
  listenToAnalyticsAgentWork,
  openRequestFromSearch as analyticsFromSearch,
} from '../../../src/extensions/analytics/renderer/agentAnalyticsWork';
import { analyticsNavigationItem } from '../../../src/extensions/analytics/renderer/contributions';

// Where the Notebooks and Analytics entries of the sidebar go: the notebook
// or page the AI assistant last worked on, until the user opened it; else
// the screen as it was left.

// The main half's events, sent by hand here.
const mockListeners: Record<string, (...args: unknown[]) => void> = {};
const mockIpc = {
  on: (channel: string, listener: (...args: unknown[]) => void) => {
    mockListeners[channel] = listener;
    return () => undefined;
  },
};
jest.mock('../../../src/extensions/notebooks/renderer/ipc', () => ({
  ipc: { on: (...args: Parameters<typeof mockIpc.on>) => mockIpc.on(...args) },
}));
jest.mock('../../../src/extensions/analytics/renderer/ipc', () => ({
  ipc: { on: (...args: Parameters<typeof mockIpc.on>) => mockIpc.on(...args) },
}));

const send = (channel: string, payload: unknown) =>
  act(() => mockListeners[channel](payload));

describe('the Notebooks entry of the sidebar', () => {
  beforeAll(() => listenToNotebookAgentWork());

  it('opens the notebook the assistant worked on, at its cell, until it is opened', () => {
    const { result } = renderHook(() =>
      notebooksNavigationItem.useTargetPath!(),
    );
    expect(result.current).toBe('/app/notebooks');

    send('notebooks:agent:worked', {
      connectionId: 'c2',
      notebookId: 'py-1',
      cellId: 'cell 3',
    });
    expect(result.current).toBe(
      '/app/notebooks?connection=c2&notebook=py-1&cell=cell+3',
    );
    // The address gives the notebook back
    expect(notebookFromSearch(result.current.split('?')[1])).toEqual({
      connectionId: 'c2',
      notebookId: 'py-1',
      cellId: 'cell 3',
    });

    // Another notebook opened: still pointing at the assistant's one
    act(() => forgetNotebookAgentWork('other'));
    expect(result.current).toContain('notebook=py-1');

    act(() => forgetNotebookAgentWork('py-1'));
    expect(result.current).toBe('/app/notebooks');
  });

  it('ignores an event without a notebook', () => {
    const { result } = renderHook(() =>
      notebooksNavigationItem.useTargetPath!(),
    );
    send('notebooks:agent:worked', { connectionId: 'c2' });
    send('notebooks:agent:worked', undefined);
    expect(result.current).toBe('/app/notebooks');
    expect(notebookFromSearch('?connection=c2')).toBeUndefined();
  });
});

describe('the Analytics entry of the sidebar', () => {
  beforeAll(() => listenToAnalyticsAgentWork());

  it('opens the page the assistant worked on, on its connection, until it is opened', () => {
    const { result } = renderHook(() =>
      analyticsNavigationItem.useTargetPath!(),
    );
    expect(result.current).toBe('/app/analytics');

    send('analytics:agent:worked', { connectionId: 'c1', pageId: 'p7' });
    expect(result.current).toBe('/app/analytics?connection=c1&page=p7');
    expect(analyticsFromSearch(result.current.split('?')[1])).toEqual({
      connectionId: 'c1',
      pageId: 'p7',
    });

    // The last page the assistant worked on wins
    send('analytics:agent:worked', { connectionId: 'c2', pageId: 'p8' });
    expect(result.current).toBe('/app/analytics?connection=c2&page=p8');

    act(() => forgetAnalyticsAgentWork({ connectionId: 'c2', pageId: 'p7' }));
    expect(result.current).toContain('page=p8');

    // An example page has the same id on another connection
    act(() => forgetAnalyticsAgentWork({ connectionId: 'c1', pageId: 'p8' }));
    expect(result.current).toContain('page=p8');

    act(() => forgetAnalyticsAgentWork({ connectionId: 'c2', pageId: 'p8' }));
    expect(result.current).toBe('/app/analytics');
  });

  it('ignores an event without a page', () => {
    const { result } = renderHook(() =>
      analyticsNavigationItem.useTargetPath!(),
    );
    send('analytics:agent:worked', { connectionId: 'c1' });
    expect(result.current).toBe('/app/analytics');
    expect(analyticsFromSearch('?page=p7')).toBeUndefined();
  });
});
