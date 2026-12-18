import React from 'react';
import { act, render, screen } from '@testing-library/react';
import {
  aiSettingsPath,
  chatCodeBlockRenderers,
  chatHeaderMenuItems,
  chatScopes,
  chatToolCallRenderers,
  ChatContextProvider,
  findCodeBlockRenderer,
  findToolCallRenderer,
  useChatContext,
  useChatScope,
  visibleIn,
} from '../../../../src/renderer/components/chat/contributions';
import type { ChatContext } from '../../../../src/renderer/components/chat/contributions';

jest.mock('react-markdown', () => ({ __esModule: true, default: () => null }));
jest.mock('remark-gfm', () => () => undefined);
jest.mock('rehype-highlight', () => () => undefined);

const Noop: React.FC = () => null;

const chat = (extra: Partial<ChatContext> = {}): ChatContext => ({
  scope: 'project',
  toolMode: 'agent',
  isStreaming: false,
  ...extra,
});

describe('what the chat is built from', () => {
  it('has the entries of the header menu from Studio, in their order', () => {
    expect(chatHeaderMenuItems.list().map((item) => item.label)).toEqual([
      'AI Providers',
      'AI Settings',
      'MCP Servers',
      'Skills',
      'Edit Memories',
    ]);

    const navigate = jest.fn();
    chatHeaderMenuItems
      .get('studio.mcp-servers')
      ?.onSelect({ ...chat(), navigate });
    expect(navigate).toHaveBeenCalledWith(aiSettingsPath('MCP Servers'));
    expect(aiSettingsPath('MCP Servers')).toBe(
      '/app/settings/ai-providers?tab=MCP%20Servers',
    );
  });

  it("shows Studio's own tools and leaves the tools of extensions to them", () => {
    const shown = chatToolCallRenderers
      .list()
      .flatMap((renderer) => renderer.tools);

    expect(shown).toEqual([
      'readFile',
      'writeFile',
      'listDirectory',
      'pathExists',
      'studio_ducklake_schema_extract',
      'studio_sql_schema_extract',
      'studio_ducklake_query',
      'studio_sql_query',
      'loadSkill',
      'readSkillFile',
      'readAttachment',
      'studio_sql_get_query_results',
      'studio_sql_get_agent_run_result',
      'studio_keystore_register_placeholder',
      'wiki_search',
      'wiki_read',
      'wiki_status',
      'wiki_update',
      'wiki_archive',
      'useTools',
      'studio_projects_list',
      'studio_projects_create',
      'studio_projects_select',
      'studio_connections_list',
      'studio_connections_test',
      'studio_cloud_connection_test',
      'studio_cloud_list_objects',
      'studio_cloud_preview_data',
    ]);
    // dbt, pipeline and SQL editor tools are registered by their extensions.
    expect(shown.filter((tool) => /dbt|pipeline|monaco/iu.test(tool))).toEqual(
      [],
    );
  });

  it('names the screen of the sidebar each of its tools works in', () => {
    const renderers = chatToolCallRenderers.list();
    const screenOf = (tool: string) =>
      findToolCallRenderer(renderers, tool)?.navigationItemId;

    expect(screenOf('readFile')).toBe('project');
    expect(screenOf('writeFile')).toBe('project');
    // Creating or selecting a project changes what the Project screen shows
    expect(screenOf('studio_projects_create')).toBe('project');
    expect(screenOf('studio_projects_select')).toBe('project');
    // A query straight on a connection does not happen in the SQL Editor
    expect(screenOf('studio_sql_query')).toBeUndefined();
    expect(screenOf('studio_sql_schema_extract')).toBe('sql');
    expect(screenOf('studio_connections_test')).toBe('connections');
    expect(screenOf('studio_cloud_preview_data')).toBe('cloud-explorer');
    // A tool that works in no screen
    expect(screenOf('wiki_search')).toBeUndefined();
  });

  it('counts a query as run, so its screen gets the dot of new work', () => {
    const renderers = chatToolCallRenderers.list();

    expect(findToolCallRenderer(renderers, 'studio_sql_query')?.kind).toBe(
      'run',
    );
    expect(findToolCallRenderer(renderers, 'studio_ducklake_query')?.kind).toBe(
      'run',
    );
  });

  it('gives a tool to the first renderer registered for it', () => {
    const first = chatToolCallRenderers.add({
      id: 'test.first',
      tools: ['acme_lookup'],
    });
    const second = chatToolCallRenderers.add({
      id: 'test.second',
      tools: ['acme_lookup', 'acme_other'],
    });
    const renderers = chatToolCallRenderers.list();

    expect(findToolCallRenderer(renderers, 'acme_lookup')?.id).toBe(
      'test.first',
    );
    expect(findToolCallRenderer(renderers, 'acme_other')?.id).toBe(
      'test.second',
    );
    expect(findToolCallRenderer(renderers, 'nobody')).toBeUndefined();

    first.dispose();
    second.dispose();
  });

  it('picks the code block renderer of a language by order, where it applies', () => {
    const registrations = [
      chatCodeBlockRenderers.add({
        id: 'test.late',
        order: 200,
        languages: ['sql'],
        Component: Noop,
      }),
      chatCodeBlockRenderers.add({
        id: 'test.sql-screen-only',
        order: 100,
        languages: ['sql', 'mermaid'],
        when: (context) => context.scope === 'sql',
        Component: Noop,
      }),
    ];
    const renderers = chatCodeBlockRenderers.list();

    expect(
      findCodeBlockRenderer(renderers, 'sql', chat({ scope: 'sql' }))?.id,
    ).toBe('test.sql-screen-only');
    expect(findCodeBlockRenderer(renderers, 'sql', chat())?.id).toBe(
      'test.late',
    );
    expect(findCodeBlockRenderer(renderers, 'mermaid', chat())).toBeUndefined();
    // A block without a language is Studio's.
    expect(findCodeBlockRenderer(renderers, '', chat())).toBeUndefined();

    registrations.forEach((registration) => registration.dispose());
  });

  it('leaves out what does not apply to a chat', () => {
    const items = [
      { id: 'always' },
      { id: 'agent-only', when: (c: ChatContext) => c.toolMode === 'agent' },
      { id: 'with-project', when: (c: ChatContext) => Boolean(c.projectId) },
    ];

    expect(visibleIn(items, chat()).map((item) => item.id)).toEqual([
      'always',
      'agent-only',
    ]);
    expect(
      visibleIn(items, chat({ toolMode: 'chat', projectId: 1 })).map(
        (item) => item.id,
      ),
    ).toEqual(['always', 'with-project']);
  });

  it('hands a chat its scope and context, and follows what is registered', () => {
    const Probe: React.FC = () => {
      const context = useChatContext();
      const scope = useChatScope(context.scope);
      return (
        <span>
          {context.scope}:{scope?.badge?.label ?? 'no badge'}
        </span>
      );
    };
    render(
      <ChatContextProvider value={chat({ scope: 'acme' })}>
        <Probe />
      </ChatContextProvider>,
    );
    expect(screen.getByText('acme:no badge')).toBeTruthy();

    let registration: { dispose: () => void };
    act(() => {
      registration = chatScopes.add({
        id: 'acme',
        badge: { label: 'ACME', color: '#000', tooltip: () => 'Acme' },
      });
    });
    expect(screen.getByText('acme:ACME')).toBeTruthy();

    act(() => registration.dispose());
    expect(screen.getByText('acme:no badge')).toBeTruthy();
  });

  it('is a project chat in agent mode outside of a chat window', () => {
    const Probe: React.FC = () => {
      const context = useChatContext();
      return (
        <span>
          {context.scope}/{context.toolMode}/{String(context.isStreaming)}
        </span>
      );
    };
    render(<Probe />);

    expect(screen.getByText('project/agent/false')).toBeTruthy();
  });
});
