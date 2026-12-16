import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import {
  boardOfCall,
  chartsChatWidget,
} from '../../../src/extensions/dbt-charts/renderer/chartsChatWidget';
import {
  ChatPreviewProvider,
  type ChatPreviewHost,
} from '../../../src/renderer/components/chat/chatPreviewPanel';
import type {
  ChatToolCall,
  ChatToolWidgetProps,
} from '../../../src/extensionApi/renderer';

jest.mock('react-markdown', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => (
    <span>{children}</span>
  ),
}));
jest.mock('remark-gfm', () => () => undefined);
jest.mock('rehype-raw', () => () => undefined);
jest.mock('rehype-highlight', () => () => undefined);
jest.mock('rehype-sanitize', () => () => undefined);

// The live board of the project screen: here it says what it was given.
const mockPreviewPane = jest.fn();
jest.mock(
  '../../../src/extensions/dbt-charts/renderer/ChartsPreviewPane',
  () => ({
    ChartsPreviewPane: (props: { boardPath: string; reloadKey: number }) => {
      mockPreviewPane(props);
      const { boardPath, reloadKey } = props;
      return (
        <div data-testid="board" data-reload={reloadKey}>
          {boardPath}
        </div>
      );
    },
  }),
);
// The project's board server: asking for it is what starts it.
const mockBoardServer = jest.fn();
jest.mock(
  '../../../src/extensions/dbt-charts/renderer/useChartsBoardServer',
  () => ({
    useChartsBoardServer: (projectPath: string) => mockBoardServer(projectPath),
  }),
);
let toolResultListener:
  | ((payload: { toolName: string; result: unknown }) => void)
  | undefined;
jest.mock('../../../src/renderer/services/agentEvents.service', () => ({
  subscribeToToolResult: (
    listener: (payload: { toolName: string; result: unknown }) => void,
  ) => {
    toolResultListener = listener;
    return () => {
      toolResultListener = undefined;
    };
  },
}));
const mockOpenFileInIde = jest.fn();
jest.mock('../../../src/renderer/components/chat/useOpenFileInIde', () => ({
  useOpenFileInIde: () => mockOpenFileInIde,
}));

// The card of a chart board in the full-window chat: which board a call
// validated or refreshed, the live board in the side panel, the way to
// its file.

const PROJECT = '/work/shop';

const callOf = (
  toolName: string,
  args: Record<string, unknown>,
  result: unknown,
): ChatToolCall => ({ id: 'call-1', toolName, args, result, status: 'done' });

const validated = callOf(
  'studio_charts_validate',
  { path: 'charts/sales.yml' },
  {
    ok: true,
    data: {
      path: 'charts/sales.yml',
      errorCount: 2,
      warningCount: 1,
      diagnostics: [],
    },
  },
);
const refreshed = callOf(
  'studio_charts_refresh_preview',
  { path: 'charts/sales.yml' },
  {
    ok: true,
    mutation: 'dbt-charts-preview-refresh',
    relativePath: 'charts/sales.yml',
  },
);

let target: HTMLElement;
beforeEach(() => {
  mockPreviewPane.mockClear();
  mockOpenFileInIde.mockClear();
  mockBoardServer.mockReset();
  mockBoardServer.mockReturnValue({
    server: { state: 'running', url: 'http://127.0.0.1:4010' },
    setup: null,
  });
  toolResultListener = undefined;
  target = document.createElement('div');
  document.body.appendChild(target);
});
afterEach(() => target.remove());

const hostOf = (shown: boolean): ChatPreviewHost => ({
  available: true,
  target: shown ? target : null,
  ownerKey: shown ? 'call-1' : null,
  setTarget: jest.fn(),
  show: jest.fn(),
  hide: jest.fn(),
});

const renderCard = (
  call: ChatToolCall,
  host: ChatPreviewHost,
  projectPath: string | undefined = PROJECT,
) => {
  const props: ChatToolWidgetProps = {
    scope: 'studio',
    toolMode: 'agent',
    isStreaming: false,
    projectPath,
    call,
  };
  return render(
    <ChatPreviewProvider value={host}>
      {/* eslint-disable-next-line react/jsx-props-no-spreading */}
      <chartsChatWidget.Component {...props} />
    </ChatPreviewProvider>,
  );
};

describe('boardOfCall', () => {
  it('is the board a call validated, with what the validation counted', () => {
    expect(boardOfCall(validated)).toEqual({
      relativePath: 'charts/sales.yml',
      errorCount: 2,
      warningCount: 1,
    });
  });

  it('is the board a call refreshed', () => {
    expect(boardOfCall(refreshed)).toEqual({
      relativePath: 'charts/sales.yml',
    });
  });

  it('is nothing for a call that failed', () => {
    expect(
      boardOfCall(
        callOf(
          'studio_charts_validate',
          { path: 'charts/sales.yml' },
          { ok: false, error: 'dbt Charts is not installed' },
        ),
      ),
    ).toBeNull();
  });
});

describe('the card of a chart board', () => {
  it('is for the full-window chat only', () => {
    const chat = { toolMode: 'agent' as const, isStreaming: false };
    expect(chartsChatWidget.when?.({ ...chat, scope: 'studio' })).toBe(true);
    expect(chartsChatWidget.when?.({ ...chat, scope: 'project' })).toBe(false);
  });

  it('names the board and how its validation came out, and starts no server in the conversation', () => {
    const host = hostOf(false);
    renderCard(validated, host);

    expect(screen.getByText('charts/sales.yml · 2 errors')).toBeTruthy();
    // The server is asked for only once the card is in the side panel
    expect(mockBoardServer).not.toHaveBeenCalled();
    expect(mockPreviewPane).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole('button', { name: 'Show the board in the side panel' }),
    );
    expect(host.show).toHaveBeenCalledWith('call-1');
  });

  it('shows the live board of the project in the side panel', () => {
    renderCard(validated, hostOf(true));

    expect(mockBoardServer).toHaveBeenCalledWith(PROJECT);
    expect(within(target).getByTestId('board').textContent).toBe('/sales/');
    expect(mockPreviewPane).toHaveBeenLastCalledWith(
      expect.objectContaining({
        boardPath: '/sales/',
        folderPath: '/',
        isPartial: false,
        serverState: 'running',
        serverUrl: 'http://127.0.0.1:4010',
        errorCount: 2,
        setup: null,
      }),
    );
  });

  it('shows what dbt Charts needs first in place of the board', () => {
    const setup = <div>Install dbt Charts</div>;
    mockBoardServer.mockReturnValue({ server: { state: 'stopped' }, setup });
    renderCard(refreshed, hostOf(true));

    expect(mockPreviewPane).toHaveBeenLastCalledWith(
      expect.objectContaining({ serverState: 'stopped', setup }),
    );
  });

  it('reloads when the assistant refreshes this board again, and only this board', () => {
    renderCard(refreshed, hostOf(true));
    const reloads = () =>
      within(target).getByTestId('board').getAttribute('data-reload');
    expect(reloads()).toBe('0');

    act(() =>
      toolResultListener?.({
        toolName: 'studio_charts_refresh_preview',
        result: { ok: true, relativePath: 'charts/other.yml' },
      }),
    );
    expect(reloads()).toBe('0');

    act(() =>
      toolResultListener?.({
        toolName: 'studio_charts_refresh_preview',
        result: { ok: true, relativePath: 'charts/sales.yml' },
      }),
    );
    expect(reloads()).toBe('1');
  });

  it('opens the board file in the project screen', () => {
    renderCard(validated, hostOf(false));

    fireEvent.click(screen.getByRole('button', { name: 'Open in IDE' }));

    expect(mockOpenFileInIde).toHaveBeenCalledWith(
      `${PROJECT}/charts/sales.yml`,
    );
  });

  it('is left out for a failed call, a path outside charts/, and a chat without a project', () => {
    const failed = renderCard(
      callOf(
        'studio_charts_validate',
        { path: 'charts/sales.yml' },
        { ok: false, error: 'No such file' },
      ),
      hostOf(false),
    );
    expect(failed.container.textContent).toBe('');
    failed.unmount();

    const outside = renderCard(
      callOf(
        'studio_charts_refresh_preview',
        { path: 'models/x.yml' },
        {
          ok: true,
          mutation: 'dbt-charts-preview-refresh',
          relativePath: 'models/x.yml',
        },
      ),
      hostOf(false),
    );
    expect(outside.container.textContent).toBe('');
    outside.unmount();

    const noProject = render(
      <ChatPreviewProvider value={hostOf(false)}>
        <chartsChatWidget.Component
          scope="studio"
          toolMode="agent"
          isStreaming={false}
          call={validated}
        />
      </ChatPreviewProvider>,
    );
    expect(noProject.container.textContent).toBe('');
  });
});
