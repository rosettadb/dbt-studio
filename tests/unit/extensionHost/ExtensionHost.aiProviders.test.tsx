import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { app } from 'electron';
import { ExtensionHostMain } from '../../../src/extensionHost/main/ExtensionHost.main';
import { ExtensionHostRenderer } from '../../../src/extensionHost/renderer/ExtensionHost.renderer';
import type {
  AiProviderDefinition,
  ExtensionMainModule,
} from '../../../src/extensionApi/main';
import type {
  AiProviderUi,
  ExtensionRendererModule,
} from '../../../src/extensionApi/renderer';
import type { ExtensionDescription } from '../../../src/extensionHost/shared/manifest.shared';
import {
  findAiProvider,
  listAiProviders,
} from '../../../src/main/services/ai/providers/aiProviders';
import {
  aiProviderIconOf,
  findAiProviderUi,
  listAiProviderUis,
} from '../../../src/renderer/components/ai/providers/aiProviderUi';

// ESM-only packages somewhere below Studio's components; not under test.
jest.mock('react-markdown', () => ({ __esModule: true, default: () => null }));
jest.mock('remark-gfm', () => () => undefined);
jest.mock('rehype-raw', () => () => undefined);
jest.mock('rehype-highlight', () => () => undefined);
jest.mock('rehype-sanitize', () => () => undefined);

const manifest = {
  name: 'models',
  publisher: 'acme',
  version: '1.0.0',
  engines: { rosettaStudio: '*' },
  main: 'main.js',
  renderer: 'renderer.js',
};

const acme: AiProviderDefinition = {
  type: 'acme',
  createModel: () => {
    throw new Error('not under test');
  },
  defaultModel: () => 'acme-1',
  listModels: async () => [],
  prepareTest: async () => ({ error: 'not under test' }),
};

const acmeUi: AiProviderUi = {
  type: 'acme',
  label: 'Acme AI',
  icon: 'acme.svg',
  monochromeIcon: false,
  testRequirement: 'Enter the Acme key to test',
};

describe('api.ai.providers', () => {
  let userData: string;

  beforeEach(() => {
    userData = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-ext-'));
    (app.getPath as jest.Mock).mockReturnValue(userData);
  });
  afterEach(() => {
    fs.removeSync(userData);
  });

  it('main half: a kind of provider is there while its extension runs, and gone after', async () => {
    const host = new ExtensionHostMain({ studioVersion: '1.7.8' });
    const extension: ExtensionMainModule = {
      activate: (api) => {
        api.ai.providers.add(acme);
      },
    };
    host.registerBuiltin(manifest, extension);

    expect(findAiProvider('acme')).toBeUndefined();
    await host.start();
    expect(host.list()).toMatchObject([{ id: 'acme.models', state: 'active' }]);
    expect(findAiProvider('acme')).toBe(acme);

    await host.setEnabled('acme.models', false);
    expect(findAiProvider('acme')).toBeUndefined();
    expect(listAiProviders()).toEqual([]);

    // Switched on again, it is back.
    await host.setEnabled('acme.models', true);
    expect(findAiProvider('acme')).toBe(acme);

    await host.deactivateAll();
    expect(listAiProviders()).toEqual([]);
  });

  it('main half: a type another extension already added is refused, and that extension fails to start', async () => {
    const host = new ExtensionHostMain({ studioVersion: '1.7.8' });
    host.registerBuiltin(manifest, {
      activate: (api) => {
        api.ai.providers.add(acme);
      },
    });
    host.registerBuiltin(
      { ...manifest, name: 'copycat' },
      {
        activate: (api) => {
          api.ai.providers.add({ ...acme });
        },
      },
    );
    jest.spyOn(console, 'error').mockImplementation(() => undefined);

    await host.start();

    expect(
      host.list().find((extension) => extension.id === 'acme.copycat'),
    ).toMatchObject({
      state: 'failed',
      error: expect.stringContaining('There already is an AI provider "acme"'),
    });
    // The first one stays.
    expect(findAiProvider('acme')).toBe(acme);

    await host.deactivateAll();
    expect(listAiProviders()).toEqual([]);
    jest.restoreAllMocks();
  });

  it('UI half: how a kind of provider shows is there while its extension runs, and gone after', async () => {
    const host = new ExtensionHostRenderer();
    const extension: ExtensionRendererModule = {
      activate: (api) => {
        api.ai.providers.add(acmeUi);
      },
    };
    host.registerBuiltin(manifest, extension);
    const description = (
      state: 'active' | 'disabled',
    ): ExtensionDescription => ({
      id: 'acme.models',
      manifest,
      source: 'builtin',
      enabled: state === 'active',
      state,
    });

    await host.apply([description('active')]);

    expect(findAiProviderUi(listAiProviderUis(), 'acme')).toMatchObject({
      label: 'Acme AI',
      testRequirement: 'Enter the Acme key to test',
    });
    expect(aiProviderIconOf(listAiProviderUis(), 'acme')).toEqual({
      src: 'acme.svg',
      monochrome: false,
    });

    await host.apply([description('disabled')]);

    expect(listAiProviderUis()).toEqual([]);
    // A saved provider of a kind that is gone still shows, with the
    // general icon, turned white in dark mode like any flat image.
    expect(aiProviderIconOf(listAiProviderUis(), 'acme')).toEqual({
      src: expect.any(String),
      monochrome: true,
    });
  });
});
