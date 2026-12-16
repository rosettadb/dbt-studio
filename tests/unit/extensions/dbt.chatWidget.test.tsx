import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from 'react-query';
import {
  dbtModelChatWidget,
  modelFileOfCall,
} from '../../../src/extensions/dbt/renderer/dbtChatWidget';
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

// The lineage of a model as the project screen shows it: here it says
// what it was given.
const mockLineageView = jest.fn();
jest.mock('../../../src/extensions/dbt/renderer/lineage/LineageView', () => ({
  LineageView: (props: { filePath?: string }) => {
    mockLineageView(props);
    const { filePath } = props;
    return <div data-testid="lineage-view">{filePath}</div>;
  },
}));
const mockGetProjects = jest.fn();
jest.mock('../../../src/renderer/services', () => ({
  projectsServices: {
    getProjects: (...args: unknown[]) => mockGetProjects(...args),
  },
}));
const mockOpenFileInIde = jest.fn();
jest.mock('../../../src/renderer/components/chat/useOpenFileInIde', () => ({
  useOpenFileInIde: () => mockOpenFileInIde,
}));

// The card of a dbt model in the full-window chat: which model a call read
// or wrote, its lineage in the side panel, the way to its file.

const PROJECT = '/work/shop';
const MODEL = `${PROJECT}/models/staging/stg_orders.sql`;

const callOf = (
  toolName: string,
  args: Record<string, unknown>,
  result: unknown,
): ChatToolCall => ({ id: 'call-1', toolName, args, result, status: 'done' });

const read = callOf(
  'readDbtModel',
  { filePath: MODEL },
  { success: true, filePath: MODEL, content: 'select 1', size: 8 },
);

let target: HTMLElement;
beforeEach(() => {
  mockLineageView.mockClear();
  mockOpenFileInIde.mockClear();
  mockGetProjects.mockReset();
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

const renderCard = (call: ChatToolCall, host: ChatPreviewHost) => {
  const props: ChatToolWidgetProps = {
    scope: 'studio',
    toolMode: 'agent',
    isStreaming: false,
    // The chat names the project by a number and by its folder
    projectId: 12,
    projectPath: PROJECT,
    call,
  };
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ChatPreviewProvider value={host}>
        {/* eslint-disable-next-line react/jsx-props-no-spreading */}
        <dbtModelChatWidget.Component {...props} />
      </ChatPreviewProvider>
    </QueryClientProvider>,
  );
};

describe('modelFileOfCall', () => {
  it('is the model a call read or wrote', () => {
    expect(modelFileOfCall(read)).toBe(MODEL);
    expect(
      modelFileOfCall(
        callOf(
          'writeDbtModel',
          { filePath: MODEL, content: 'select 2' },
          { success: true, filePath: MODEL, bytesWritten: 8, created: false },
        ),
      ),
    ).toBe(MODEL);
  });

  it('is nothing for a failed call, which the dbt tools answer without `success`', () => {
    expect(
      modelFileOfCall(
        callOf('readDbtModel', { filePath: MODEL }, { error: 'Not found' }),
      ),
    ).toBeUndefined();
  });

  it('is nothing for a file that is not a model', () => {
    const schema = `${PROJECT}/models/schema.yml`;
    expect(
      modelFileOfCall(
        callOf(
          'readDbtModel',
          { filePath: schema },
          { success: true, filePath: schema, content: 'version: 2', size: 10 },
        ),
      ),
    ).toBeUndefined();
  });
});

describe('the card of a dbt model', () => {
  it('is for the full-window chat only', () => {
    const chat = { toolMode: 'agent' as const, isStreaming: false };
    expect(dbtModelChatWidget.when?.({ ...chat, scope: 'studio' })).toBe(true);
    expect(dbtModelChatWidget.when?.({ ...chat, scope: 'project' })).toBe(
      false,
    );
  });

  it('names the model as the project does, and asks for nothing until it is in the panel', () => {
    const host = hostOf(false);
    renderCard(read, host);

    expect(screen.getByText('models/staging/stg_orders.sql')).toBeTruthy();
    expect(mockGetProjects).not.toHaveBeenCalled();
    expect(mockLineageView).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Show the lineage in the side panel',
      }),
    );
    expect(host.show).toHaveBeenCalledWith('call-1');
  });

  it('shows the lineage of the model in the side panel, by the stored id of the project', async () => {
    mockGetProjects.mockResolvedValue([
      { id: 'other', path: '/work/other' },
      { id: 'p-12', path: PROJECT },
    ]);
    renderCard(read, hostOf(true));

    expect(
      (await within(target).findByTestId('lineage-view')).textContent,
    ).toBe(MODEL);
    expect(mockLineageView).toHaveBeenLastCalledWith({
      stacked: true,
      projectId: 'p-12',
      filePath: MODEL,
    });
  });

  it('says so when Studio has no project in that folder', async () => {
    mockGetProjects.mockResolvedValue([{ id: 'other', path: '/work/other' }]);
    renderCard(read, hostOf(true));

    expect(
      await within(target).findByText(
        'The project of this conversation is not in Studio any more.',
      ),
    ).toBeTruthy();
    expect(mockLineageView).not.toHaveBeenCalled();
  });

  it('opens the model in the project screen', () => {
    renderCard(read, hostOf(false));

    fireEvent.click(screen.getByRole('button', { name: 'Open in IDE' }));

    expect(mockOpenFileInIde).toHaveBeenCalledWith(MODEL);
  });

  it('is left out for a call that failed', () => {
    const { container } = renderCard(
      callOf('readDbtModel', { filePath: MODEL }, { error: 'Not found' }),
      hostOf(false),
    );

    expect(container.textContent).toBe('');
  });
});
