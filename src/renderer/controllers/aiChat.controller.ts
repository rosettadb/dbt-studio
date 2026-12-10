import { useQuery } from 'react-query';
import * as aiChatService from '../services/aiChat.service';

/**
 * The slash commands of the main process for a chat (extension commands,
 * skills, MCP prompts). Asked for while a command is being typed.
 */
export const useAiCommands = (scope: string, enabled: boolean) =>
  useQuery(
    ['ai-chat', 'commands', scope],
    () => aiChatService.listAiCommands(scope),
    { enabled },
  );

/**
 * The kinds of file a chat can attach as text. Asked for again each time
 * the "+" menu opens, so what an extension added or took away shows.
 */
export const useAttachmentKinds = (scope: string, enabled: boolean) =>
  useQuery(
    ['ai-chat', 'attachment-kinds', scope],
    () => aiChatService.listAttachmentKinds(scope),
    { enabled },
  );
