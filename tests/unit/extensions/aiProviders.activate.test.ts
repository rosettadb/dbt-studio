import fs from 'fs';
import path from 'path';
import { ipcMain } from 'electron';
import { ExtensionHostMain } from '../../../src/extensionHost/main/ExtensionHost.main';
import { ExtensionHostRenderer } from '../../../src/extensionHost/renderer/ExtensionHost.renderer';
import { parseExtensionManifest } from '../../../src/extensionHost/shared/manifest.shared';
import { aiProvidersManifest } from '../../../src/extensions/ai-providers/manifest.shared';
import { aiProvidersMain } from '../../../src/extensions/ai-providers/main';
import { aiProvidersRenderer } from '../../../src/extensions/ai-providers/renderer';
import ChatGptAuthService from '../../../src/extensions/ai-providers/main/chatgpt/chatgptAuth.service';
import { chatGptAuthService } from '../../../src/extensions/ai-providers/renderer/chatgpt/chatgptAuth.service';
import { listAiProviders } from '../../../src/main/services/ai/providers/aiProviders';
import { getContextWindow } from '../../../src/main/services/ai/tokenEstimator';
import {
  aiProviderIconOf,
  aiProviderLabelOf,
  findAiProviderError,
  findAiProviderUi,
  listAiProviderUis,
} from '../../../src/renderer/components/ai/providers/aiProviderUi';
import { parseAgentError } from '../../../src/renderer/utils/agentErrorParser';

// ESM-only packages somewhere below Studio's components; not under test.
jest.mock('react-markdown', () => ({ __esModule: true, default: () => null }));
jest.mock('remark-gfm', () => () => undefined);
jest.mock('rehype-raw', () => () => undefined);
jest.mock('rehype-highlight', () => () => undefined);
jest.mock('rehype-sanitize', () => () => undefined);
// The sign-in itself has its own tests; here only that it is reached.
jest.mock(
  '../../../src/extensions/ai-providers/main/chatgpt/chatgptAuth.service',
  () => ({
    __esModule: true,
    default: {
      startLogin: jest.fn(),
      cancelLogin: jest.fn(),
      discardPendingLogin: jest.fn(),
      signOut: jest.fn(),
      cleanupPendingLogins: jest.fn(async () => undefined),
    },
  }),
);

const SEVEN = [
  'openai',
  'openai-codex',
  'anthropic',
  'gemini',
  'ollama',
  'lmstudio',
  'openai-compatible',
];

const description = (state: 'active' | 'disabled') => {
  const parsed = parseExtensionManifest(aiProvidersManifest);
  if (!parsed.ok) throw new Error(parsed.errors.join('; '));
  return {
    id: 'rosetta.ai-providers',
    manifest: parsed.manifest,
    source: 'builtin' as const,
    enabled: state === 'active',
    state,
  };
};

describe('AI Providers extension', () => {
  it('has a valid manifest', () => {
    expect(parseExtensionManifest(aiProvidersManifest)).toMatchObject({
      ok: true,
    });
  });

  it('ships inside Studio as an extension that cannot be switched off', () => {
    const source = (file: string) =>
      fs.readFileSync(
        path.join(__dirname, '../../../src/extensionHost', file),
        'utf8',
      );
    expect(source('main/builtinExtensions.main.ts')).toContain(
      '{ manifest: aiProvidersManifest, module: aiProvidersMain, locked: true }',
    );
    expect(source('renderer/builtinExtensions.renderer.ts')).toContain(
      '{ manifest: aiProvidersManifest, module: aiProvidersRenderer }',
    );
  });

  it('main half: adds the seven kinds of provider and the ChatGPT sign-in, and takes them back', async () => {
    (ipcMain.handle as jest.Mock).mockClear();
    (ipcMain.removeHandler as jest.Mock).mockClear();
    const host = new ExtensionHostMain({ studioVersion: '1.7.8' });
    host.registerBuiltin(aiProvidersManifest, aiProvidersMain, {
      locked: true,
    });

    expect(listAiProviders()).toEqual([]);
    await host.start();

    expect(host.list()).toMatchObject([
      { id: 'rosetta.ai-providers', state: 'active', locked: true },
    ]);
    expect(listAiProviders().map((provider) => provider.type)).toEqual(SEVEN);
    // The caps of a ChatGPT sign-in reach Studio's context window lookup.
    expect(getContextWindow('gpt-5.4', 'chatgpt')).toBe(272_000);
    expect(getContextWindow('gpt-5.4', 'openai.responses')).toBe(1_000_000);

    // The channels of the sign-in, under the names they always had.
    const handlers = new Map<string, (...args: any[]) => unknown>(
      (ipcMain.handle as jest.Mock).mock.calls as any,
    );
    expect(Array.from(handlers.keys())).toEqual([
      'ai:chatgpt-auth:start',
      'ai:chatgpt-auth:cancel',
      'ai:chatgpt-auth:discard-pending',
      'ai:chatgpt-auth:sign-out',
    ]);
    // A pending sign-in of an earlier run belongs to no dialog.
    expect(ChatGptAuthService.cleanupPendingLogins).toHaveBeenCalledTimes(1);

    // Lifecycle events go to the window that started the sign-in.
    const sender = { send: jest.fn() };
    (ChatGptAuthService.startLogin as jest.Mock).mockImplementation(
      async (_request, emit) => {
        emit({ correlationId: 'c1', status: 'started' });
        return { ok: false, message: 'Sign-in cancelled.' };
      },
    );
    await expect(
      handlers.get('ai:chatgpt-auth:start')?.(
        { sender },
        { correlationId: 'c1' },
      ),
    ).resolves.toEqual({ ok: false, message: 'Sign-in cancelled.' });
    expect(ChatGptAuthService.startLogin).toHaveBeenCalledWith(
      { correlationId: 'c1' },
      expect.any(Function),
    );
    expect(sender.send).toHaveBeenCalledWith('ai:chatgpt-auth:event', {
      correlationId: 'c1',
      status: 'started',
    });
    handlers.get('ai:chatgpt-auth:cancel')?.({}, 'c1');
    expect(ChatGptAuthService.cancelLogin).toHaveBeenCalledWith('c1');
    handlers.get('ai:chatgpt-auth:discard-pending')?.({}, 'L1');
    expect(ChatGptAuthService.discardPendingLogin).toHaveBeenCalledWith('L1');
    handlers.get('ai:chatgpt-auth:sign-out')?.({}, 7);
    expect(ChatGptAuthService.signOut).toHaveBeenCalledWith(7);

    await host.deactivateAll();

    expect(listAiProviders()).toEqual([]);
    expect(getContextWindow('gpt-5.4', 'chatgpt')).toBe(1_000_000);
    expect(
      (ipcMain.removeHandler as jest.Mock).mock.calls.map(
        ([channel]) => channel,
      ),
    ).toEqual(expect.arrayContaining(Array.from(handlers.keys())));
    expect(ChatGptAuthService.cleanupPendingLogins).toHaveBeenCalledTimes(2);
  });

  it('UI half: says how the seven kinds show, and takes it back', async () => {
    const host = new ExtensionHostRenderer();
    host.registerBuiltin(aiProvidersManifest, aiProvidersRenderer);

    await host.apply([description('active')]);

    const kinds = listAiProviderUis();
    // The order of the Provider Type list, with the texts it always had.
    expect(
      kinds.map((kind) => [kind.type, kind.menuLabel ?? kind.label]),
    ).toEqual([
      ['openai', 'OpenAI'],
      ['openai-codex', 'ChatGPT (subscription) · Experimental'],
      ['anthropic', 'Anthropic Claude'],
      ['gemini', 'Google Gemini'],
      ['ollama', 'Ollama'],
      ['lmstudio', 'LM Studio'],
      ['openai-compatible', 'OpenAI Compatible'],
    ]);
    expect(aiProviderLabelOf(kinds, 'openai-codex')).toBe(
      'ChatGPT (subscription)',
    );
    // The API key field: needed, optional, or none (a sign-in).
    expect(
      Object.fromEntries(
        kinds.map((kind) => [kind.type, kind.apiKey?.required ?? null]),
      ),
    ).toEqual({
      openai: true,
      'openai-codex': null,
      anthropic: true,
      gemini: true,
      ollama: false,
      lmstudio: false,
      'openai-compatible': false,
    });
    // The Base URL field, for the servers one runs oneself.
    expect(
      kinds.filter((kind) => kind.baseUrl).map((kind) => kind.type),
    ).toEqual(['ollama', 'lmstudio', 'openai-compatible']);
    // Only the Google and the LM Studio logo keep their colours in dark mode.
    expect(
      kinds
        .filter((kind) => !aiProviderIconOf(kinds, kind.type).monochrome)
        .map((kind) => kind.type),
    ).toEqual(['gemini', 'lmstudio']);

    // The ChatGPT sign-in is its own part of the dialog and of the card.
    const chatGpt = findAiProviderUi(kinds, 'openai-codex');
    expect(kinds.filter((kind) => kind.FormSection)).toEqual([chatGpt]);
    expect(chatGpt).toMatchObject({
      defaultName: 'ChatGPT',
      testRequirement: 'Sign in with ChatGPT to test',
    });
    expect(chatGpt?.card?.detail?.({ accountEmail: 'a@b.c' })).toBe('a@b.c');
    expect(chatGpt?.card?.detail?.({})).toBe('ChatGPT account');
    expect(chatGpt?.card?.detail?.({ signedOut: true })).toBe('Signed out');
    expect(chatGpt?.card?.activationBlocked?.({ signedOut: true })).toBe(
      'Sign in to activate',
    );
    expect(chatGpt?.card?.activationBlocked?.({})).toBeNull();
    expect(typeof chatGpt?.card?.Actions).toBe('function');

    // Its two errors, as the chat words them.
    expect(
      parseAgentError(new Error('Your ChatGPT plan limit is reached.')),
    ).toMatchObject({
      type: 'chatgptUsageLimit',
      title: 'ChatGPT Plan Limit Reached',
      statusCode: 429,
    });
    expect(findAiProviderError(kinds, 'chatgptUsageLimit')).toMatchObject({
      severity: 'warning',
      Action: expect.any(Function),
    });
    expect(findAiProviderError(kinds, 'chatgptSignedOut')).toBeDefined();

    // Its own code reaches the main half through `api.ipc`, bound when the
    // extension is activated.
    const invoke = jest
      .spyOn(window.electron.ipcRenderer, 'invoke')
      .mockResolvedValue(undefined as never);
    await chatGptAuthService.signOut(7);
    expect(invoke).toHaveBeenCalledWith('ai:chatgpt-auth:sign-out', 7);
    invoke.mockRestore();

    await host.apply([description('disabled')]);

    expect(listAiProviderUis()).toEqual([]);
    // Without the extension the same error is one of Studio's general ones.
    expect(
      parseAgentError(new Error('Your ChatGPT plan limit is reached.')).type,
    ).toBe('generic');
    expect(findAiProviderError(listAiProviderUis(), 'chatgptUsageLimit')).toBe(
      undefined,
    );
  });
});
