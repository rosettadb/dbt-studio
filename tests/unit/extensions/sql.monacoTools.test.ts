import { createStudioMonacoTools } from '../../../src/extensions/sql/main/monaco.tools';
import { askSqlEditor } from '../../../src/extensions/sql/main/sqlEditorBridge';
import AgentService from '../../../src/main/services/agent.service';

jest.mock('../../../src/extensions/sql/main/sqlEditorBridge', () => ({
  askSqlEditor: jest.fn(),
}));
jest.mock('../../../src/main/services/agent.service', () => ({
  __esModule: true,
  default: { getAgentContext: jest.fn() },
}));
jest.mock('../../../src/main/services/ai/tools/toolRegistry', () => ({
  isToolEnabled: jest.fn(() => true),
}));
jest.mock('../../../src/main/services/ai/tokenEstimator', () => ({
  truncateToolResult: (text: string) => text,
}));

const ask = askSqlEditor as jest.Mock;
const run = (tool: any, input: Record<string, unknown>) =>
  tool.execute(input, { toolCallId: 't', messages: [] });

describe('the tools for the text of the SQL Editor', () => {
  beforeEach(() => {
    ask.mockReset();
    (AgentService.getAgentContext as jest.Mock).mockReturnValue({
      connectionId: 'chat-connection',
    });
  });

  it('reads the editor of the connection the chat is attached to', async () => {
    ask.mockResolvedValue({ open: true, data: { content: 'select 1' } });
    const tools = createStudioMonacoTools(7);

    const result = await run(tools.studio_monaco_read, {});

    expect(ask).toHaveBeenCalledWith(7, {
      op: 'read',
      connectionId: 'chat-connection',
    });
    expect(result).toMatchObject({
      ok: true,
      data: { content: 'select 1', length: 8 },
    });
  });

  it('takes the connection it is called with over the one it was made for, and that over the chat', async () => {
    ask.mockResolvedValue({ open: true, data: { content: '' } });
    const tools = createStudioMonacoTools(7, { connectionId: 'made-for' });

    await run(tools.studio_monaco_read, {});
    expect(ask).toHaveBeenLastCalledWith(7, {
      op: 'read',
      connectionId: 'made-for',
    });

    await run(tools.studio_monaco_update, {
      content: 'select 2',
      connectionId: 'named',
    });
    expect(ask).toHaveBeenLastCalledWith(7, {
      op: 'write',
      connectionId: 'named',
      args: { content: 'select 2' },
    });
  });

  it('says that the editor is not open instead of waiting for it', async () => {
    ask.mockResolvedValue({ open: false });
    const tools = createStudioMonacoTools(7);

    const read = await run(tools.studio_monaco_read, {});
    expect(read.ok).toBe(false);
    expect(read.error).toMatch(/SQL Editor is not open for this connection/);
    expect(read.error).toMatch(/studio_sql_query/);

    const update = await run(tools.studio_monaco_update, { content: 'x' });
    expect(update).toMatchObject({ ok: false, meta: { applied: false } });
  });

  it('needs a connection', async () => {
    (AgentService.getAgentContext as jest.Mock).mockReturnValue(null);
    const tools = createStudioMonacoTools(7);

    const result = await run(tools.studio_monaco_read, {});

    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/Pass connectionId/);
    expect(ask).not.toHaveBeenCalled();
  });

  it('reports what the editor failed with', async () => {
    ask.mockRejectedValue(new Error('the editor broke'));
    const tools = createStudioMonacoTools(7);

    await expect(
      run(tools.studio_monaco_update, { content: 'x' }),
    ).resolves.toMatchObject({ ok: false, error: 'the editor broke' });
  });
});
