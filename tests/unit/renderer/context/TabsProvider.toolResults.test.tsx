import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import {
  TabsProvider,
  useTabs,
} from '../../../../src/renderer/context/TabsProvider';
import { chatToolCallRenderers } from '../../../../src/renderer/components/chat/contributions';

type ToolResult = {
  conversationId: number;
  toolCallId: string;
  toolName: string;
  args: Record<string, unknown>;
  result: unknown;
  status: 'done';
};

// What the provider listens with for finished tool calls of the assistant.
let mockToolResultListener: ((event: ToolResult) => void) | undefined;

// ESM-only packages below how the chat shows Studio's own tools; not under
// test.
jest.mock('react-markdown', () => ({ __esModule: true, default: () => null }));
jest.mock('remark-gfm', () => () => undefined);
jest.mock('rehype-highlight', () => () => undefined);

jest.mock('../../../../src/renderer/controllers', () => ({
  useGetSelectedProject: () => ({
    data: { id: 'test-project', path: '/proj' },
  }),
  useGetConnectionById: () => ({ data: undefined }),
}));

jest.mock('../../../../src/renderer/hooks/useRefreshProjectFiles', () => ({
  useRefreshProjectFiles: () => jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../../../../src/renderer/services', () => ({
  projectsServices: {
    getFileContent: jest.fn().mockResolvedValue('on disk'),
  },
}));

jest.mock('../../../../src/renderer/services/agentEvents.service', () => ({
  subscribeToToolResult: (listener: (event: ToolResult) => void) => {
    mockToolResultListener = listener;
    return () => {
      mockToolResultListener = undefined;
    };
  },
}));

jest.mock('../../../../src/renderer/lib/monaco/modelStore', () => ({
  disposeModelForPath: jest.fn(),
  renameModel: jest.fn(),
}));

jest.mock('../../../../src/renderer/lib/monaco/viewStateStore', () => ({
  clearViewState: jest.fn(),
}));

const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <TabsProvider>{children}</TabsProvider>
);

const finished = (
  toolName: string,
  args: Record<string, unknown>,
  result: unknown,
): ToolResult => ({
  conversationId: 1,
  toolCallId: `${toolName}-1`,
  toolName,
  args,
  result,
  status: 'done',
});

const paths = (tabs: ReadonlyArray<{ path?: string }>) =>
  tabs.map((tab) => tab.path);

describe('TabsProvider - files the assistant wrote', () => {
  beforeEach(() => localStorage.clear());

  it('opens the file a finished write of Studio wrote', async () => {
    const { result } = renderHook(() => useTabs(), { wrapper });
    await waitFor(() => expect(mockToolResultListener).toBeDefined());

    await act(async () => {
      mockToolResultListener?.(
        finished(
          'writeFile',
          { filePath: 'models/a.sql' },
          { success: true, created: true },
        ),
      );
    });

    await waitFor(() =>
      expect(paths(result.current.tabs)).toEqual(['/proj/models/a.sql']),
    );
  });

  it('leaves the tabs alone for a write that failed, a path outside the project and a tool that writes no file', async () => {
    const { result } = renderHook(() => useTabs(), { wrapper });
    await waitFor(() => expect(mockToolResultListener).toBeDefined());

    await act(async () => {
      mockToolResultListener?.(
        finished(
          'writeFile',
          { filePath: 'models/a.sql' },
          { error: 'Pipeline files must be written with the pipeline tools.' },
        ),
      );
      mockToolResultListener?.(
        finished(
          'writeFile',
          { filePath: '/elsewhere/a.sql' },
          { success: true, created: true },
        ),
      );
      mockToolResultListener?.(
        finished('readFile', { filePath: 'models/a.sql' }, { content: 'x' }),
      );
    });

    expect(result.current.tabs).toEqual([]);
  });

  it('opens the file a tool of an extension says it wrote, while its renderer is registered', async () => {
    const registration = chatToolCallRenderers.add({
      id: 'acme.write',
      tools: ['acme_write'],
      fileChange: (call, projectPath) => ({
        path: `${projectPath}/${String(call.args.name)}`,
        added: 1,
        removed: 0,
      }),
    });
    const { result } = renderHook(() => useTabs(), { wrapper });
    await waitFor(() => expect(mockToolResultListener).toBeDefined());

    await act(async () => {
      mockToolResultListener?.(
        finished('acme_write', { name: 'acme.yml' }, { ok: true }),
      );
    });
    await waitFor(() =>
      expect(paths(result.current.tabs)).toEqual(['/proj/acme.yml']),
    );

    registration.dispose();
    await act(async () => {
      mockToolResultListener?.(
        finished('acme_write', { name: 'other.yml' }, { ok: true }),
      );
    });

    expect(paths(result.current.tabs)).toEqual(['/proj/acme.yml']);
  });
});
