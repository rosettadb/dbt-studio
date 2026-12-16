// What the chat input asks the main process for: the slash commands that
// send a prompt, and the files that can be attached as text.
import { client } from '../config/client';
import type {
  AiCommandContext,
  AiCommandInfo,
} from '../../main/services/ai/commands/aiCommands';
import type {
  ChatAttachmentKind,
  ChatTextAttachment,
} from '../../types/chatAttachments';

export type { AiCommandContext, AiCommandInfo };

/** The commands of the main process a chat of this scope has. */
export const listAiCommands = async (
  scope: string,
): Promise<AiCommandInfo[]> => {
  const { data } = await client.post<{ scope: string }, AiCommandInfo[]>(
    'ai:commands:list',
    { scope },
  );
  return data;
};

/**
 * The text a command of the main process sends, or null when the chat has
 * no command of that name.
 */
export const resolveAiCommandPrompt = async (
  name: string,
  args: string,
  context: AiCommandContext,
): Promise<string | null> => {
  const { data } = await client.post<
    { name: string; args: string; context: AiCommandContext },
    string | null
  >('ai:commands:prompt', { name, args, context });
  return data;
};

/** The kinds of file a chat of this scope can attach as text. */
export const listAttachmentKinds = async (
  scope: string,
): Promise<ChatAttachmentKind[]> => {
  const { data } = await client.post<{ scope: string }, ChatAttachmentKind[]>(
    'ai:attachments:kinds',
    { scope },
  );
  return data;
};

/** Opens the file dialog and returns the picked files as text. */
export const selectAttachments = async (
  scope: string,
  conversationId: number,
  max: number,
): Promise<ChatTextAttachment[]> => {
  const { data } = await client.post<
    { scope: string; conversationId: number; max: number },
    ChatTextAttachment[]
  >('ai:attachments:select', { scope, conversationId, max });
  return data;
};

/** An error of the main process without Electron's "Error invoking…" lead. */
export const ipcErrorMessage = (error: unknown, fallback: string): string => {
  const message = (
    error instanceof Error ? error.message : String(error ?? '')
  ).replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/, '');
  return message || fallback;
};
