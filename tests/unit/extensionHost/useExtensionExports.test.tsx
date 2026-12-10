import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { extensionHostRenderer } from '../../../src/extensionHost/renderer/index.renderer';
import { useExtensionExports } from '../../../src/extensionHost/renderer/useExtensionExports.renderer';
import {
  createRegistry,
  useRegistry,
} from '../../../src/extensionHost/renderer/registry.renderer';
import type { ExtensionDescription } from '../../../src/extensionHost/shared/manifest.shared';

// A component that builds on another extension: it shows what that
// extension offers, and what Studio has when it is off.
type Offered = { greeting: string };

const description = (
  state: 'active' | 'disabled',
  name = 'base',
): ExtensionDescription =>
  ({
    id: `acme.${name}`,
    manifest: {
      name,
      publisher: 'acme',
      version: '1.0.0',
      engines: { rosettaStudio: '*' },
      renderer: 'renderer/index',
    },
    source: 'builtin',
    enabled: state === 'active',
    state,
  }) as ExtensionDescription;

// Something the extension adds while it starts. A screen that lists these
// is drawn again the moment one is added, which is before the extension
// counts as running.
const contributions = createRegistry<{ id: string }>();

const OnTop: React.FC = () => {
  useRegistry(contributions);
  const offered = useExtensionExports<Offered>('acme.base');
  return <div data-testid="shown">{offered?.greeting ?? 'plain'}</div>;
};

const shown = () => screen.getByTestId('shown').textContent;

beforeAll(() => {
  extensionHostRenderer.registerBuiltin(
    { publisher: 'acme', name: 'base' },
    {
      activate: (api) => {
        api.subscriptions.push(contributions.add({ id: 'acme.base.view' }));
        return { greeting: 'hello' };
      },
    },
  );
  extensionHostRenderer.registerBuiltin(
    { publisher: 'acme', name: 'other' },
    { activate: () => ({ greeting: 'other' }) },
  );
});

afterEach(async () => {
  await act(() => extensionHostRenderer.apply([]));
});

describe('useExtensionExports', () => {
  it('is undefined while the extension is not running', () => {
    render(<OnTop />);

    expect(shown()).toBe('plain');
  });

  it('gives what the extension offers when it is switched on while the component is on screen', async () => {
    render(<OnTop />);

    await act(() => extensionHostRenderer.apply([description('active')]));

    expect(shown()).toBe('hello');
  });

  it('goes back to undefined when the extension is switched off', async () => {
    await act(() => extensionHostRenderer.apply([description('active')]));
    render(<OnTop />);
    expect(shown()).toBe('hello');

    await act(() => extensionHostRenderer.apply([description('disabled')]));

    expect(shown()).toBe('plain');
  });

  it('follows only the extension it asked for', async () => {
    render(<OnTop />);

    await act(() =>
      extensionHostRenderer.apply([description('active', 'other')]),
    );

    expect(shown()).toBe('plain');
  });
});
