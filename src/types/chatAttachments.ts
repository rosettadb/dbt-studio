export type ChatImageMediaType = 'image/png' | 'image/jpeg' | 'image/webp';

export interface ChatImageAttachment {
  id: string;
  conversationId: number;
  messageId: number | null;
  name: string;
  mediaType: ChatImageMediaType;
  byteSize: number;
  width: number;
  height: number;
  createdAt: string | null;
}

export const MAX_CHAT_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_CHAT_IMAGES_PER_MESSAGE = 4;
export const CHAT_IMAGE_TOKEN_ESTIMATE = 1_024;

/**
 * Files turned into text ("attachments"). An extension says which files it
 * can read (`api.ai.attachments.add`); the chat keeps the text as a context
 * item of this type on the user's message.
 */
export const CHAT_ATTACHMENT_CONTEXT_TYPE = 'attachment';
export const MAX_CHAT_ATTACHMENTS_PER_MESSAGE = 5;
export const MAX_CHAT_ATTACHMENT_FILE_BYTES = 50 * 1024 * 1024;
/** What is kept of a file's text; the rest is cut off. */
export const MAX_CHAT_ATTACHMENT_TEXT_CHARS = 1_000_000;
/**
 * How much of an attachment goes into the conversation itself. The
 * assistant reads the rest in parts with the `readAttachment` tool, so a
 * long document does not fill the context on every turn.
 */
export const CHAT_ATTACHMENT_INLINE_CHARS = 12_000;
/** The most `readAttachment` returns in one call. */
export const CHAT_ATTACHMENT_READ_CHARS = 20_000;

/** A kind of file the chat can attach, for the file dialog. */
export interface ChatAttachmentKind {
  id: string;
  /** "PDF documents" */
  label: string;
  /** Lowercase, without the dot. */
  extensions: string[];
}

/** A file's text, as it waits in the composer and as it is stored. */
export interface ChatTextAttachment {
  type: typeof CHAT_ATTACHMENT_CONTEXT_TYPE;
  /** The file name; `readAttachment` finds the attachment by it. */
  name: string;
  description: string;
  /** The text of the file. */
  content: string;
  metadata: {
    path: string;
    handlerId: string;
    byteSize: number;
    /** True when the text was longer than what is kept. */
    truncated?: boolean;
  };
}

export const isChatTextAttachment = (item: { type?: string | null }): boolean =>
  item.type === CHAT_ATTACHMENT_CONTEXT_TYPE;

/**
 * An attachment as the assistant gets it with the message: the start of
 * the text, and how to read on when there is more.
 */
export const attachmentTextForModel = (item: {
  name: string;
  content?: string | null;
}): string => {
  const text = item.content ?? '';
  const shown = text.slice(0, CHAT_ATTACHMENT_INLINE_CHARS);
  const lines = [
    `<attachment name=${JSON.stringify(item.name)} characters="${text.length}">`,
    shown,
    '</attachment>',
  ];
  if (text.length > shown.length) {
    lines.push(
      `[Only the first ${shown.length} of ${text.length} characters of ${JSON.stringify(item.name)} are shown. Read on with the readAttachment tool (offset ${shown.length}).]`,
    );
  }
  return lines.join('\n');
};
