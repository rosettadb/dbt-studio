import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  listAttachmentKinds,
  readAttachmentFile,
  registerAiAttachmentHandler,
} from '../../../../../src/main/services/ai/attachments/attachmentHandlers';
import { createAttachmentTools } from '../../../../../src/main/services/ai/attachments/readAttachmentTool';
import MainDatabaseService from '../../../../../src/main/services/mainDatabase.service';
import {
  CHAT_ATTACHMENT_INLINE_CHARS,
  CHAT_ATTACHMENT_READ_CHARS,
  MAX_CHAT_ATTACHMENT_FILE_BYTES,
  MAX_CHAT_ATTACHMENT_TEXT_CHARS,
  attachmentTextForModel,
} from '../../../../../src/types/chatAttachments';
import {
  estimateContextItemsTokens,
  estimateMessagesTokens,
} from '../../../../../src/main/services/ai/tokenEstimator';

jest.mock('../../../../../src/main/services/mainDatabase.service', () => ({
  __esModule: true,
  default: { getConversationContextItems: jest.fn() },
}));

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-attach-'));
const fileOf = (name: string, content = 'bytes'): string => {
  const filePath = path.join(root, name);
  fs.writeFileSync(filePath, content);
  return filePath;
};

const execute = (tool: any, input: Record<string, unknown>) =>
  tool.execute(input, { toolCallId: 'call', messages: [] });

describe('files attached to a chat as text', () => {
  const removers: Array<() => void> = [];
  const add = (handler: Parameters<typeof registerAiAttachmentHandler>[0]) => {
    removers.push(registerAiAttachmentHandler(handler));
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    removers.splice(0).forEach((remove) => remove());
  });

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('refuses a handler without an id or extensions, and a taken id', () => {
    const read = async () => ({ text: 'x' });
    expect(() =>
      registerAiAttachmentHandler({
        id: '',
        label: 'x',
        extensions: ['pdf'],
        read,
      }),
    ).toThrow('An attachment handler needs an id');
    expect(() =>
      registerAiAttachmentHandler({
        id: 'a',
        label: 'x',
        extensions: [],
        read,
      }),
    ).toThrow('needs file extensions in lowercase without the dot');
    expect(() =>
      registerAiAttachmentHandler({
        id: 'a',
        label: 'x',
        extensions: ['.PDF'],
        read,
      }),
    ).toThrow('(".PDF" is not one)');
    add({ id: 'acme.pdf', label: 'PDF documents', extensions: ['pdf'], read });
    expect(() =>
      registerAiAttachmentHandler({
        id: 'acme.pdf',
        label: 'x',
        extensions: ['pdf'],
        read,
      }),
    ).toThrow('There already is an attachment handler "acme.pdf"');
  });

  it('lists the kinds of file a chat can attach, by scope', () => {
    const read = async () => ({ text: 'x' });
    add({ id: 'acme.pdf', label: 'PDF documents', extensions: ['pdf'], read });
    add({
      id: 'acme.sheet',
      label: 'Spreadsheets',
      extensions: ['xlsx', 'xls'],
      scopes: ['analytics'],
      read,
    });

    expect(listAttachmentKinds('sql')).toEqual([
      { id: 'acme.pdf', label: 'PDF documents', extensions: ['pdf'] },
    ]);
    expect(listAttachmentKinds('analytics').map((kind) => kind.id)).toEqual([
      'acme.pdf',
      'acme.sheet',
    ]);
    removers.splice(0).forEach((remove) => remove());
    expect(listAttachmentKinds('analytics')).toEqual([]);
  });

  it('reads a file with the first handler of its extension', async () => {
    const filePath = fileOf('Report.PDF', '12345');
    const read = jest.fn(async () => ({
      text: '  The text of the report.  ',
      description: '3 pages',
    }));
    const later = jest.fn(async () => ({ text: 'other' }));
    add({ id: 'acme.pdf', label: 'PDF', extensions: ['pdf'], read });
    add({ id: 'other.pdf', label: 'PDF', extensions: ['pdf'], read: later });
    const context = { scope: 'sql', conversationId: 4 };

    await expect(readAttachmentFile(filePath, context)).resolves.toEqual({
      type: 'attachment',
      name: 'Report.PDF',
      description: '3 pages',
      content: 'The text of the report.',
      metadata: { path: filePath, handlerId: 'acme.pdf', byteSize: 5 },
    });
    expect(read).toHaveBeenCalledWith(
      { path: filePath, name: 'Report.PDF', size: 5 },
      context,
    );
    expect(later).not.toHaveBeenCalled();
  });

  it('says so when no handler reads the file, or it is not offered in the chat', async () => {
    add({
      id: 'acme.pdf',
      label: 'PDF',
      extensions: ['pdf'],
      scopes: ['sql'],
      read: async () => ({ text: 'x' }),
    });

    await expect(
      readAttachmentFile(fileOf('notes.docx'), { scope: 'sql' }),
    ).rejects.toThrow('notes.docx: this kind of file cannot be attached.');
    await expect(
      readAttachmentFile(fileOf('a.pdf'), { scope: 'notebooks' }),
    ).rejects.toThrow('a.pdf: this kind of file cannot be attached.');
  });

  it('refuses a folder, a file that is too large and one without text', async () => {
    const read = jest.fn(async () => ({ text: '   ' }));
    add({ id: 'acme.pdf', label: 'PDF', extensions: ['pdf'], read });
    const folder = path.join(root, 'folder.pdf');
    fs.mkdirSync(folder);
    const large = fileOf('large.pdf');
    fs.truncateSync(large, MAX_CHAT_ATTACHMENT_FILE_BYTES + 1);

    await expect(readAttachmentFile(folder, { scope: 'sql' })).rejects.toThrow(
      'folder.pdf is not a file.',
    );
    await expect(readAttachmentFile(large, { scope: 'sql' })).rejects.toThrow(
      'large.pdf is too large to attach (50.0 MB, the limit is 50.0 MB).',
    );
    expect(read).not.toHaveBeenCalled();
    await expect(
      readAttachmentFile(fileOf('scan.pdf'), { scope: 'sql' }),
    ).rejects.toThrow('scan.pdf: no text was found in the file.');
  });

  it('keeps the start of a text that is too long, and says it was cut', async () => {
    add({
      id: 'acme.pdf',
      label: 'PDF',
      extensions: ['pdf'],
      read: async () => ({
        text: 'x'.repeat(MAX_CHAT_ATTACHMENT_TEXT_CHARS + 10),
      }),
    });

    const attachment = await readAttachmentFile(fileOf('long.pdf'), {
      scope: 'sql',
    });

    expect(attachment.content).toHaveLength(MAX_CHAT_ATTACHMENT_TEXT_CHARS);
    expect(attachment.metadata.truncated).toBe(true);
    // Without a description of the handler: the size of the file.
    expect(attachment.description).toBe('1 KB');
  });

  it('gives the model a short attachment whole, and the start of a long one', () => {
    expect(attachmentTextForModel({ name: 'a.pdf', content: 'Short.' })).toBe(
      '<attachment name="a.pdf" characters="6">\nShort.\n</attachment>',
    );

    const long = 'y'.repeat(CHAT_ATTACHMENT_INLINE_CHARS + 500);
    const shown = attachmentTextForModel({ name: 'b.pdf', content: long });

    expect(shown).toContain(
      `<attachment name="b.pdf" characters="${long.length}">`,
    );
    expect(shown).toContain(
      `[Only the first ${CHAT_ATTACHMENT_INLINE_CHARS} of ${long.length} characters of "b.pdf" are shown. Read on with the readAttachment tool (offset ${CHAT_ATTACHMENT_INLINE_CHARS}).]`,
    );
    expect(shown.length).toBeLessThan(CHAT_ATTACHMENT_INLINE_CHARS + 400);
  });

  it('counts of an attachment only what the conversation carries', () => {
    const long = 'z'.repeat(CHAT_ATTACHMENT_INLINE_CHARS * 10);
    const attachment = { type: 'attachment', name: 'b.pdf', content: long };
    const carried = Math.ceil(attachmentTextForModel(attachment).length / 3);

    expect(estimateContextItemsTokens([attachment])).toBe(carried);
    expect(estimateContextItemsTokens(undefined)).toBe(0);
    expect(
      estimateMessagesTokens([
        { role: 'user', content: '', contextItems: [attachment] },
      ]),
    ).toBe(estimateMessagesTokens([{ role: 'user', content: '' }]) + carried);
    // Other context items count as before: with their whole content.
    expect(
      estimateMessagesTokens([
        {
          role: 'user',
          content: '',
          contextItems: [{ type: 'file', name: 'a.sql', content: 'abcdef' }],
        },
      ]),
    ).toBe(estimateMessagesTokens([{ role: 'user', content: '' }]) + 2);
  });

  describe('readAttachment', () => {
    const item = (name: string, content: string, id = 1) =>
      ({ id, messageId: 1, type: 'attachment', name, content }) as any;

    it('is not given to a conversation without attachments', async () => {
      jest
        .mocked(MainDatabaseService.getConversationContextItems)
        .mockResolvedValue([]);

      await expect(createAttachmentTools(9)).resolves.toEqual({});
      expect(
        MainDatabaseService.getConversationContextItems,
      ).toHaveBeenCalledWith(9, 'attachment');
    });

    it('reads on where the message stopped, in parts', async () => {
      const text =
        'a'.repeat(CHAT_ATTACHMENT_INLINE_CHARS) + 'b'.repeat(30_000);
      jest
        .mocked(MainDatabaseService.getConversationContextItems)
        .mockResolvedValue([item('long.pdf', text)]);
      const { readAttachment } = await createAttachmentTools(9);

      const first = await execute(readAttachment, { name: 'long.pdf' });

      expect(first).toEqual({
        name: 'long.pdf',
        offset: CHAT_ATTACHMENT_INLINE_CHARS,
        totalCharacters: text.length,
        text: 'b'.repeat(CHAT_ATTACHMENT_READ_CHARS),
        nextOffset: CHAT_ATTACHMENT_INLINE_CHARS + CHAT_ATTACHMENT_READ_CHARS,
      });
      const rest = await execute(readAttachment, {
        name: 'long.pdf',
        offset: first.nextOffset,
      });
      expect(rest.text).toBe('b'.repeat(10_000));
      expect(rest.nextOffset).toBeUndefined();
      await expect(
        execute(readAttachment, { name: 'long.pdf', offset: 0, length: 3 }),
      ).resolves.toMatchObject({ text: 'aaa', nextOffset: 3 });
    });

    it('reads the newest attachment of a name, and names the ones there are', async () => {
      jest
        .mocked(MainDatabaseService.getConversationContextItems)
        .mockResolvedValue([
          item('a.pdf', 'old text', 1),
          item('a.pdf', 'new text', 2),
          item('b.pdf', 'other', 3),
        ]);
      const { readAttachment } = await createAttachmentTools(9);

      await expect(
        execute(readAttachment, { name: 'a.pdf', offset: 0 }),
      ).resolves.toMatchObject({ text: 'new text' });
      await expect(execute(readAttachment, { name: 'c.pdf' })).resolves.toEqual(
        {
          error: 'There is no attachment "c.pdf" in this chat.',
          attachments: ['a.pdf', 'b.pdf'],
        },
      );
    });
  });
});
