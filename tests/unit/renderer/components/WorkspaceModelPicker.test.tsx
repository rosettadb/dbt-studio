import React from 'react';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import {
  WorkspaceModelPicker,
  effortLabelOf,
} from '../../../../src/renderer/components/chat/WorkspaceModelPicker';
import {
  getSessionModel,
  resetSessionModelsStore,
  setSessionModel,
} from '../../../../src/renderer/services/sessionModels.store';
import type {
  AIModel,
  AIProvider,
} from '../../../../src/renderer/controllers/aiProviders.controller';

// The model of a conversation of the AI workspace, picked in its input: a
// saved provider, one of its models, and how hard the model thinks.

let mockProviders: AIProvider[] = [];
let mockActiveProvider: AIProvider | null = null;
let mockModels: Record<string, AIModel[]> = {};
let mockLoadingModelsOf: string | undefined;
const mockModelsAskedFor = jest.fn();
jest.mock(
  '../../../../src/renderer/controllers/aiProviders.controller',
  () => ({
    useGetAIProviders: () => ({ data: mockProviders }),
    useGetActiveAIProvider: () => ({ data: mockActiveProvider }),
    useGetProviderModels: (
      providerId: string | undefined,
      options: { enabled?: boolean },
    ) => {
      if (!providerId || options?.enabled === false) {
        return { data: undefined, isLoading: false };
      }
      mockModelsAskedFor(providerId);
      if (mockLoadingModelsOf === providerId) {
        return { data: undefined, isLoading: true };
      }
      return { data: mockModels[providerId] ?? [], isLoading: false };
    },
  }),
);
jest.mock(
  '../../../../src/renderer/components/ai/providers/aiProviderUi',
  () => ({
    useAiProviderUis: () => [],
    aiProviderIconOf: () => ({ src: 'icon.svg', monochrome: true }),
  }),
);
jest.mock('../../../../src/renderer/components/chat/contributions', () => ({
  aiSettingsPath: (tab: string) => `/app/settings/ai-providers?tab=${tab}`,
}));

const provider = (
  id: number,
  name: string,
  type: string,
  model: string,
  isActive = false,
): AIProvider => ({
  id,
  name,
  type,
  config: JSON.stringify({ model }),
  isActive,
});

const model = (id: string, name: string, efforts?: string[]): AIModel => ({
  id,
  name,
  maxTokens: 100_000,
  supportsStreaming: true,
  efforts,
});

const openai = provider(1, 'Work OpenAI', 'openai', 'gpt-5', true);
const anthropic = provider(2, 'Claude', 'anthropic', 'claude-opus-5-5');
const local = provider(3, 'Local', 'ollama', 'llama3');

const RouteProbe: React.FC = () => {
  const location = useLocation();
  return (
    <output aria-label="Route">{`${location.pathname}${location.search}`}</output>
  );
};

const renderPicker = (
  props: React.ComponentProps<typeof WorkspaceModelPicker> = { sessionId: 7 },
) =>
  render(
    <MemoryRouter initialEntries={['/app/editor']}>
      <RouteProbe />
      <WorkspaceModelPicker {...props} />
    </MemoryRouter>,
  );

// hidden: while its list is open, everything behind the list is hidden
// from assistive technology, the chip included.
const chip = () =>
  screen.getByRole('button', {
    name: 'Model of this conversation',
    hidden: true,
  });
const open = () => {
  fireEvent.click(chip());
  return screen
    .getByRole('presentation')
    .querySelector(
      '[aria-label="Model of this conversation"].MuiPaper-root',
    ) as HTMLElement;
};
const group = (name: string) => screen.getByRole('group', { name });
/** Opens a provider that is folded; one is open at a time. */
const openProvider = (name: string) => {
  const [toggle] = within(group(name)).getAllByRole('button');
  if (toggle.getAttribute('aria-expanded') !== 'true') fireEvent.click(toggle);
  return group(name);
};
const modelsOf = (name: string) =>
  within(group(name))
    .getAllByRole('menuitem')
    .map((item) => item.textContent);

// jsdom lays nothing out: the list is not scrolled to the model in use,
// and the menu is not moved when its size changes.
beforeAll(() => {
  Element.prototype.scrollIntoView = jest.fn();
  (global as any).ResizeObserver = jest.fn(() => ({
    observe: jest.fn(),
    unobserve: jest.fn(),
    disconnect: jest.fn(),
  }));
});

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  resetSessionModelsStore();
  mockProviders = [openai, anthropic, local];
  mockActiveProvider = openai;
  mockLoadingModelsOf = undefined;
  mockModels = {
    '1': [
      model('gpt-5', 'GPT-5', ['low', 'medium', 'high']),
      model('gpt-5-mini', 'GPT-5 mini', ['low', 'medium', 'high']),
      model('gpt-4.1', 'GPT-4.1'),
    ],
    '2': [
      model('claude-opus-5-5', 'Claude Opus 5.5', [
        'low',
        'medium',
        'high',
        'xhigh',
        'max',
      ]),
      model('claude-haiku-4-5', 'Claude Haiku 4.5'),
    ],
    '3': [],
  };
});

describe('effortLabelOf', () => {
  it('reads as a word', () => {
    expect(effortLabelOf('low')).toBe('Low');
    expect(effortLabelOf('medium')).toBe('Medium');
    expect(effortLabelOf('xhigh')).toBe('Extra high');
    expect(effortLabelOf('max')).toBe('Max');
  });
});

describe('WorkspaceModelPicker', () => {
  it('shows the model the conversation runs on: the active provider until one is picked', () => {
    renderPicker();

    expect(chip()).toHaveTextContent('gpt-5');
    expect(chip()).toHaveAttribute('aria-expanded', 'false');
    // Nothing is asked of the providers before the list is opened
    expect(mockModelsAskedFor).not.toHaveBeenCalled();
  });

  it('shows what was picked for the conversation, with its effort', () => {
    setSessionModel(7, {
      providerId: 2,
      model: 'claude-opus-5-5',
      effort: 'xhigh',
    });
    renderPicker();

    expect(chip()).toHaveTextContent('claude-opus-5-5');
    expect(chip()).toHaveTextContent('Extra high');
  });

  it('says so when Studio has no AI provider', () => {
    mockProviders = [];
    mockActiveProvider = null;
    renderPicker();
    expect(chip()).toHaveTextContent('No AI provider');

    const popover = open();
    expect(
      within(popover).getByText('No AI provider is set up yet.'),
    ).toBeInTheDocument();
    expect(
      within(popover).getByRole('menuitem', { name: 'Manage providers' }),
    ).toBeInTheDocument();
  });

  it('lists the models of every saved provider, one provider open at a time, the one in use marked', () => {
    renderPicker();
    open();

    expect(chip()).toHaveAttribute('aria-expanded', 'true');
    // The provider in use is open, the others are folded
    expect(modelsOf('Work OpenAI')).toEqual([
      'GPT-5set up',
      'GPT-5 mini',
      'GPT-4.1',
    ]);
    expect(
      within(group('Work OpenAI')).getByRole('menuitem', {
        name: /^GPT-5\s*set up$/u,
      }),
    ).toHaveClass('Mui-selected');
    expect(within(group('Claude')).queryAllByRole('menuitem')).toEqual([]);

    openProvider('Claude');
    expect(modelsOf('Claude')).toEqual([
      'Claude Opus 5.5set up',
      'Claude Haiku 4.5',
    ]);
    expect(
      within(group('Claude')).getByRole('menuitem', { name: /Opus/u }),
    ).not.toHaveClass('Mui-selected');
    expect(within(group('Work OpenAI')).queryAllByRole('menuitem')).toEqual([]);
  });

  it('always offers the model a provider was set up with, also when the provider lists none', () => {
    renderPicker();
    open();

    // Ollama lists nothing here; what it was set up with can still be picked
    openProvider('Local');
    expect(modelsOf('Local')).toEqual(['llama3set up']);
  });

  it('offers the model a provider was set up with first when the provider does not list it', () => {
    mockProviders = [provider(4, 'Old setup', 'openai', 'gpt-3.5')];
    mockActiveProvider = mockProviders[0];
    mockModels['4'] = [model('gpt-5', 'GPT-5')];
    renderPicker();
    open();

    expect(modelsOf('Old setup')).toEqual(['gpt-3.5set up', 'GPT-5']);
  });

  it('says so for a provider that lists no models and was set up with none', () => {
    mockProviders = [{ ...local, config: '{}' }];
    mockActiveProvider = null;
    renderPicker();
    open();

    expect(
      within(openProvider('Local')).getByText('This provider lists no models.'),
    ).toBeInTheDocument();
  });

  it('shows that the models of a provider are being asked for', () => {
    mockLoadingModelsOf = '2';
    renderPicker();
    open();

    expect(
      within(openProvider('Claude')).getByRole('progressbar'),
    ).toBeInTheDocument();
    // What it was set up with is there meanwhile
    expect(modelsOf('Claude')).toEqual(['claude-opus-5-5set up']);
  });

  it('picks a model for this conversation only', () => {
    renderPicker();
    open();

    fireEvent.click(
      within(openProvider('Claude')).getByRole('menuitem', { name: /Haiku/u }),
    );

    expect(getSessionModel(7)).toEqual({
      providerId: 2,
      model: 'claude-haiku-4-5',
      effort: undefined,
    });
    expect(getSessionModel(8)).toBeUndefined();
    expect(chip()).toHaveTextContent('claude-haiku-4-5');
    // The list stays open: the effort is picked next
    expect(
      within(group('Claude')).getByRole('menuitem', { name: /Haiku/u }),
    ).toHaveClass('Mui-selected');
  });

  it('finds models by what is typed: their name, their id, or their provider', () => {
    renderPicker();
    const popover = open();
    const search = within(popover).getByRole('textbox', {
      name: 'Search models',
    });

    fireEvent.change(search, { target: { value: 'MINI' } });
    expect(modelsOf('Work OpenAI')).toEqual(['GPT-5 mini']);
    expect(screen.queryByRole('group', { name: 'Claude' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Local' })).toBeNull();

    fireEvent.change(search, { target: { value: 'claude' } });
    expect(screen.queryByRole('group', { name: 'Work OpenAI' })).toBeNull();
    expect(modelsOf('Claude')).toHaveLength(2);

    fireEvent.change(search, { target: { value: 'haiku-4' } });
    expect(modelsOf('Claude')).toEqual(['Claude Haiku 4.5']);
  });

  describe('the effort', () => {
    const effortButtons = () =>
      within(screen.getByRole('group', { name: 'Effort' }))
        .getAllByRole('button')
        .map((button) => button.textContent);

    it('offers the levels of the model in use, with the default of the model first', () => {
      renderPicker();
      open();

      expect(effortButtons()).toEqual(['Default', 'Low', 'Medium', 'High']);
      expect(screen.getByRole('button', { name: 'Default' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    });

    it('offers none for a model that cannot be told how hard to think', () => {
      setSessionModel(7, { providerId: 1, model: 'gpt-4.1' });
      renderPicker();
      open();

      expect(screen.queryByRole('group', { name: 'Effort' })).toBeNull();
    });

    it('picks a level: the conversation then runs on that provider and model with it', () => {
      renderPicker();
      open();

      fireEvent.click(screen.getByRole('button', { name: 'High' }));

      expect(getSessionModel(7)).toEqual({
        providerId: 1,
        model: 'gpt-5',
        effort: 'high',
      });
      expect(chip()).toHaveTextContent('High');
      expect(screen.getByRole('button', { name: 'High' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    });

    it('goes back to the default of the model', () => {
      setSessionModel(7, { providerId: 1, model: 'gpt-5', effort: 'low' });
      renderPicker();
      open();

      fireEvent.click(screen.getByRole('button', { name: 'Default' }));

      expect(getSessionModel(7)).toEqual({
        providerId: 1,
        model: 'gpt-5',
        effort: undefined,
      });
    });

    it('changes nothing with a click on the level that is in use', () => {
      setSessionModel(7, { providerId: 1, model: 'gpt-5', effort: 'low' });
      renderPicker();
      open();

      fireEvent.click(screen.getByRole('button', { name: 'Low' }));

      expect(getSessionModel(7)).toEqual({
        providerId: 1,
        model: 'gpt-5',
        effort: 'low',
      });
    });

    it('keeps the level for another model that has it, and drops it for one that has not', () => {
      setSessionModel(7, { providerId: 1, model: 'gpt-5', effort: 'high' });
      renderPicker();
      open();

      fireEvent.click(
        within(openProvider('Claude')).getByRole('menuitem', { name: /Opus/u }),
      );
      expect(getSessionModel(7)).toEqual({
        providerId: 2,
        model: 'claude-opus-5-5',
        effort: 'high',
      });
      expect(effortButtons()).toEqual([
        'Default',
        'Low',
        'Medium',
        'High',
        'Extra high',
        'Max',
      ]);

      fireEvent.click(screen.getByRole('button', { name: 'Max' }));
      fireEvent.click(
        within(openProvider('Work OpenAI')).getByRole('menuitem', {
          name: /GPT-5 mini/u,
        }),
      );
      // GPT-5 mini has no "max"
      expect(getSessionModel(7)).toEqual({
        providerId: 1,
        model: 'gpt-5-mini',
        effort: undefined,
      });
    });
  });

  it('goes back to the active provider', async () => {
    setSessionModel(7, { providerId: 2, model: 'claude-opus-5-5' });
    renderPicker();
    const popover = open();

    fireEvent.click(
      within(popover).getByRole('menuitem', {
        name: 'Use the active provider again',
      }),
    );

    expect(getSessionModel(7)).toBeUndefined();
    expect(chip()).toHaveTextContent('gpt-5');
    await waitFor(() =>
      expect(chip()).toHaveAttribute('aria-expanded', 'false'),
    );
  });

  it('has nothing to go back to while the active provider is in use', () => {
    renderPicker();
    const popover = open();

    expect(
      within(popover).getByRole('menuitem', {
        name: 'Using the active provider',
      }),
    ).toHaveAttribute('aria-disabled', 'true');
  });

  it('opens the providers of the settings', () => {
    renderPicker();
    const popover = open();

    fireEvent.click(
      within(popover).getByRole('menuitem', { name: 'Manage providers' }),
    );

    expect(screen.getByLabelText('Route')).toHaveTextContent(
      '/app/settings/ai-providers?tab=Providers',
    );
  });

  it('opens with the keyboard', () => {
    renderPicker();
    expect(chip()).toHaveAttribute('tabindex', '0');

    fireEvent.keyDown(chip(), { key: 'Enter' });

    expect(chip()).toHaveAttribute('aria-expanded', 'true');
  });

  it('does not open while the assistant works, or without a conversation', () => {
    const { unmount } = renderPicker({ sessionId: 7, disabled: true });
    expect(chip()).toHaveAttribute('aria-disabled', 'true');
    expect(chip()).toHaveAttribute('tabindex', '-1');
    fireEvent.click(chip());
    fireEvent.keyDown(chip(), { key: 'Enter' });
    expect(chip()).toHaveAttribute('aria-expanded', 'false');
    // Still says what the conversation runs on
    expect(chip()).toHaveTextContent('gpt-5');
    unmount();

    renderPicker({ sessionId: undefined });
    expect(chip()).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(chip());
    expect(chip()).toHaveAttribute('aria-expanded', 'false');
  });
});
