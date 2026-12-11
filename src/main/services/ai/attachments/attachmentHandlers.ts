/**
 * The files a chat can attach as text. An extension registers a handler for
 * the kinds of file it can read (PDF, Word, …); the chat offers "Attach
 * file" as soon as one handler is there, hands every picked file to the
 * handler of its extension, and keeps the text on the user's message.
 */
import fs from 'fs';
import path from 'path';
import {
  CHAT_ATTACHMENT_CONTEXT_TYPE,
  MAX_CHAT_ATTACHMENT_FILE_BYTES,
  MAX_CHAT_ATTACHMENT_TEXT_CHARS,
  type ChatAttachmentKind,
  type ChatTextAttachment,
} from '../../../../types/chatAttachments';

/** The file a handler is asked to read. */
export interface AiAttachmentFile {
  /** Absolute path. */
  path: string;
  /** File name with extension. */
  name: string;
  /** Size in bytes. */
  size: number;
}

/** The chat a file is attached in. */
export interface AiAttachmentContext {
  /** The kind of chat: `project`, `sql`, …. */
  scope: string;
  conversationId?: number;
}

/** What a handler makes of a file. */
export interface AiAttachmentContent {
  /** The text of the file, as the assistant should read it. */
  text: string;
  /** One line under the file name in the chat: "12 pages". */
  description?: string;
}

export interface AiAttachmentHandler {
  id: string;
  /** The kind of file, as the file dialog names it: `PDF documents`. */
  label: string;
  /** The file extensions it reads, lowercase, without the dot: `['pdf']`. */
  extensions: ReadonlyArray<string>;
  /** The chats it is offered in. Without it: every chat. */
  scopes?: ReadonlyArray<string>;
  /** Reads the file. Throw with a message the user can act on. */
  read: (
    file: AiAttachmentFile,
    context: AiAttachmentContext,
  ) => AiAttachmentContent | Promise<AiAttachmentContent>;
}

const EXTENSION = /^[a-z0-9]+$/;

const handlers = new Map<string, AiAttachmentHandler>();

/**
 * Adds a handler. Returns the function that removes it again. An id that
 * is taken is refused.
 */
export const registerAiAttachmentHandler = (
  handler: AiAttachmentHandler,
): (() => void) => {
  if (!handler.id) throw new Error('An attachment handler needs an id');
  if (handlers.has(handler.id)) {
    throw new Error(`There already is an attachment handler "${handler.id}"`);
  }
  const invalid = handler.extensions.find(
    (extension) => !EXTENSION.test(extension),
  );
  if (handler.extensions.length === 0 || invalid !== undefined) {
    throw new Error(
      `The attachment handler "${handler.id}" needs file extensions in lowercase without the dot${invalid !== undefined ? ` ("${invalid}" is not one)` : ''}`,
    );
  }
  handlers.set(handler.id, handler);
  return () => {
    if (handlers.get(handler.id) === handler) handlers.delete(handler.id);
  };
};

const handlersOf = (scope: string): AiAttachmentHandler[] =>
  Array.from(handlers.values()).filter(
    (handler) => !handler.scopes || handler.scopes.includes(scope),
  );

/** The kinds of file a chat of this scope can attach. */
export const listAttachmentKinds = (scope: string): ChatAttachmentKind[] =>
  handlersOf(scope).map(({ id, label, extensions }) => ({
    id,
    label,
    extensions: [...extensions],
  }));

const formatBytes = (bytes: number): string =>
  bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/**
 * Reads one file with the handler of its extension (the first one
 * registered for it). Rejects with a message for the user when no handler
 * reads the file, the file is too large, or the handler finds no text.
 */
export async function readAttachmentFile(
  filePath: string,
  context: AiAttachmentContext,
): Promise<ChatTextAttachment> {
  const name = path.basename(filePath);
  const extension = path.extname(filePath).slice(1).toLowerCase();
  const handler = handlersOf(context.scope).find((candidate) =>
    candidate.extensions.includes(extension),
  );
  if (!handler) {
    throw new Error(`${name}: this kind of file cannot be attached.`);
  }

  const stat = await fs.promises.stat(filePath);
  if (!stat.isFile()) throw new Error(`${name} is not a file.`);
  if (stat.size > MAX_CHAT_ATTACHMENT_FILE_BYTES) {
    throw new Error(
      `${name} is too large to attach (${formatBytes(stat.size)}, the limit is ${formatBytes(MAX_CHAT_ATTACHMENT_FILE_BYTES)}).`,
    );
  }

  const content = await handler.read(
    { path: filePath, name, size: stat.size },
    context,
  );
  const text = typeof content?.text === 'string' ? content.text.trim() : '';
  if (!text) throw new Error(`${name}: no text was found in the file.`);

  const truncated = text.length > MAX_CHAT_ATTACHMENT_TEXT_CHARS;
  return {
    type: CHAT_ATTACHMENT_CONTEXT_TYPE,
    name,
    description: content.description?.trim() || formatBytes(stat.size),
    content: truncated ? text.slice(0, MAX_CHAT_ATTACHMENT_TEXT_CHARS) : text,
    metadata: {
      path: filePath,
      handlerId: handler.id,
      byteSize: stat.size,
      ...(truncated ? { truncated: true } : {}),
    },
  };
}
