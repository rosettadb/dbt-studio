import { ipcMain } from 'electron';
import AgentService from '../services/agent.service';
import { TerminalConfirmGate } from '../services/ai/tools/terminalConfirmGate';
import FileMutationRollbackService from '../services/ai/fileMutationRollback.service';
import ChatImageAttachmentService from '../services/ai/chatImageAttachment.service';
import type {
  AgentContextOverheadRequest,
  AgentRunRequest,
} from '../services/agent.service';

export const registerAgentHandlers = () => {
  ipcMain.handle('agent:run', async (event, request: AgentRunRequest) =>
    AgentService.runAgent(event, request),
  );

  ipcMain.handle(
    'agent:images:select',
    async (event, { conversationId, maxImages }) =>
      ChatImageAttachmentService.selectAndStage(
        event,
        conversationId,
        maxImages,
      ),
  );

  ipcMain.handle(
    'agent:images:preview',
    async (
      _event,
      { id, conversationId }: { id: string; conversationId: number },
    ) => ChatImageAttachmentService.previewAttachment(id, conversationId),
  );

  ipcMain.handle(
    'agent:images:release',
    async (_event, { conversationId, ids }) =>
      ChatImageAttachmentService.releaseStaged(conversationId, ids),
  );

  ipcMain.handle('agent:cancel', async (_event, { conversationId }) =>
    AgentService.cancelAgent(conversationId),
  );

  ipcMain.handle('agent:tools:list', async () => AgentService.listTools());

  ipcMain.handle(
    'agent:file-mutation:restore',
    async (_event, { mutationId }: { mutationId: string }) =>
      FileMutationRollbackService.restore(mutationId),
  );

  ipcMain.handle(
    'agent:file-mutation:release',
    async (_event, { mutationIds }: { mutationIds: string[] }) =>
      FileMutationRollbackService.release(mutationIds),
  );

  ipcMain.handle(
    'agent:context-overhead:get',
    async (_event, request: AgentContextOverheadRequest) =>
      AgentService.getContextOverhead(request),
  );

  ipcMain.handle('agent:terminal-resolve', async (_event, req) =>
    TerminalConfirmGate.resolve(req.requestId, req.allow, req.remember),
  );

  ipcMain.handle(
    'agent:autopilot:get',
    async (_event, { conversationId }: { conversationId: number }) =>
      AgentService.getAutopilot(conversationId),
  );

  ipcMain.handle(
    'agent:autopilot:set',
    async (
      _event,
      { conversationId, enabled }: { conversationId: number; enabled: boolean },
    ) => AgentService.setAutopilot(conversationId, enabled === true),
  );
};
