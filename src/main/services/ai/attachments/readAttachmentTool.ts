import { tool } from 'ai';
import { z } from 'zod';
import MainDatabaseService from '../../mainDatabase.service';
import {
  CHAT_ATTACHMENT_CONTEXT_TYPE,
  CHAT_ATTACHMENT_INLINE_CHARS,
  CHAT_ATTACHMENT_READ_CHARS,
} from '../../../../types/chatAttachments';

/**
 * The tool an agent reads a long attachment with. A message carries only
 * the start of an attached file's text; the rest stays in the database and
 * is read in parts, when the assistant needs it.
 *
 * Returns no tool for a conversation without attachments.
 */
export async function createAttachmentTools(
  conversationId: number,
): Promise<Record<string, any>> {
  const attached = await MainDatabaseService.getConversationContextItems(
    conversationId,
    CHAT_ATTACHMENT_CONTEXT_TYPE,
  );
  if (attached.length === 0) return {};

  return {
    readAttachment: tool({
      description:
        'Read more of a file the user attached to this chat. A message shows only the start of an attachment; this returns the text from a character offset on.',
      inputSchema: z.object({
        name: z
          .string()
          .describe('The file name of the attachment, as in its tag'),
        offset: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe(
            `Character to start at. Defaults to ${CHAT_ATTACHMENT_INLINE_CHARS}, where the part shown in the message ends.`,
          ),
        length: z
          .number()
          .int()
          .min(1)
          .max(CHAT_ATTACHMENT_READ_CHARS)
          .optional()
          .describe(
            `How many characters to return, at most ${CHAT_ATTACHMENT_READ_CHARS} (the default).`,
          ),
      }),
      execute: async ({ name, offset, length }) => {
        // Read again: files attached later in the same run are found too.
        const items = await MainDatabaseService.getConversationContextItems(
          conversationId,
          CHAT_ATTACHMENT_CONTEXT_TYPE,
        );
        // The newest attachment of that name counts.
        const item = [...items]
          .reverse()
          .find((candidate) => candidate.name === name);
        if (!item) {
          return {
            error: `There is no attachment "${name}" in this chat.`,
            attachments: Array.from(new Set(items.map((i) => i.name))),
          };
        }
        const start = offset ?? CHAT_ATTACHMENT_INLINE_CHARS;
        const end = start + (length ?? CHAT_ATTACHMENT_READ_CHARS);
        const text = item.content.slice(start, end);
        return {
          name,
          offset: start,
          totalCharacters: item.content.length,
          text,
          ...(end < item.content.length ? { nextOffset: end } : {}),
        };
      },
    }),
  };
}
