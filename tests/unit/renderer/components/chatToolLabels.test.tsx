import React from 'react';
import { render, screen } from '@testing-library/react';
import { ToolCallRow } from '../../../../src/renderer/components/chat/ToolCallRow';
import { lastConnectionIdOf } from '../../../../src/renderer/components/chat/conversationConnection';

jest.mock('react-markdown', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => (
    <span>{children}</span>
  ),
}));
jest.mock('remark-gfm', () => () => undefined);
jest.mock('rehype-highlight', () => () => undefined);

// How the chat words the calls of Studio's own tools: for a user, not by
// tool name or toolset id.

const useToolsCall = (overrides: Record<string, unknown> = {}) => ({
  id: 'call-1',
  toolName: 'useTools',
  status: 'done' as const,
  args: { toolsets: ['notebooks.cells'] },
  result: {
    switchedOn: [
      { id: 'notebooks.cells', title: 'Notebooks', tools: ['notebooks_list'] },
    ],
  },
  ...overrides,
});

describe('the line of a useTools call', () => {
  it('names the toolsets the way the user knows them', () => {
    render(<ToolCallRow toolCall={useToolsCall()} />);

    expect(screen.getByText('Using Notebooks')).toBeTruthy();
    // The id of the set is not in the line (the raw result still has it)
    expect(screen.queryByText(/Switched on tools/u)).toBeNull();
    expect(screen.queryByText(/^Using notebooks\.cells/u)).toBeNull();
  });

  it('makes a name from the id for a call that came back without titles', () => {
    render(
      <ToolCallRow
        toolCall={useToolsCall({
          args: { toolsets: ['notebooks.cells', 'studio.cloud'] },
          result: {
            switchedOn: [
              { id: 'notebooks.cells', tools: [] },
              { id: 'studio.cloud', tools: [] },
            ],
          },
        })}
      />,
    );

    expect(screen.getByText('Using Notebooks, Cloud')).toBeTruthy();
  });

  it('says what it is getting ready while it runs', () => {
    render(
      <ToolCallRow
        toolCall={useToolsCall({ status: 'running', result: undefined })}
      />,
    );

    expect(screen.getByText('Getting Notebooks ready')).toBeTruthy();
  });

  it('says so when there was nothing to switch on', () => {
    render(
      <ToolCallRow
        toolCall={useToolsCall({
          args: { toolsets: ['charts'] },
          result: { switchedOn: [], unknown: ['charts'], available: [] },
        })}
      />,
    );

    expect(screen.getByText('Found no tools to use')).toBeTruthy();
  });
});

describe("the lines of Studio's own tools", () => {
  it('shows a query with the SQL badge', () => {
    render(
      <ToolCallRow
        toolCall={{
          id: 'call-2',
          toolName: 'studio_sql_query',
          status: 'done',
          args: { sql: 'select 1' },
          result: { ok: true, output: 'Query returned 0 rows.' },
        }}
      />,
    );

    expect(screen.getByText('Executed SQL query')).toBeTruthy();
    expect(screen.getByText('SQL')).toBeTruthy();
  });

  it('words the tools that had no line of their own', () => {
    const lineOf = (toolName: string, args: Record<string, unknown> = {}) => {
      const { unmount } = render(
        <ToolCallRow
          toolCall={{
            id: toolName,
            toolName,
            status: 'done',
            args,
            result: { ok: true },
          }}
        />,
      );
      const used = screen.queryByText(`Used ${toolName}`);
      unmount();
      return used;
    };

    expect(lineOf('studio_sql_get_agent_run_result')).toBeNull();
    expect(lineOf('studio_sql_get_query_results')).toBeNull();
    expect(
      lineOf('studio_keystore_register_placeholder', { name: 'TF_VAR_x' }),
    ).toBeNull();
    expect(lineOf('wiki_search', { query: 'orders' })).toBeNull();
    expect(lineOf('wiki_update')).toBeNull();
  });
});

describe('lastConnectionIdOf', () => {
  it('is the connection the last call that names one worked on', () => {
    expect(
      lastConnectionIdOf([
        { args: { connectionId: 'c1', sql: 'select 1' } },
        { args: { sql: 'select 2' }, result: { meta: { connectionId: 'c2' } } },
        { args: { path: 'models/a.sql' }, result: { ok: true } },
      ]),
    ).toBe('c2');
  });

  it('reads the connection a result reports in its data', () => {
    expect(
      lastConnectionIdOf([
        { args: { name: 'Sales' }, result: { data: { connectionId: 'c9' } } },
      ]),
    ).toBe('c9');
  });

  it('is undefined for a conversation that used no connection', () => {
    expect(lastConnectionIdOf([])).toBeUndefined();
    expect(
      lastConnectionIdOf([{ args: { connectionId: '  ' }, result: null }]),
    ).toBeUndefined();
  });
});
