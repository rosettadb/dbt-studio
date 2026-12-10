import React from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { CreateProviderDialog } from '../../../../../src/renderer/components/ai/CreateProviderDialog';
import { ProviderCard } from '../../../../../src/renderer/components/ai/ProviderCard';
import { TestProviderConnection } from '../../../../../src/renderer/components/ai/TestProviderConnection';
import {
  registerAiProviderUi,
  type AiProviderFormSectionProps,
  type AiProviderUi,
} from '../../../../../src/renderer/components/ai/providers/aiProviderUi';
import {
  useCreateAIProvider,
  useTestTemporaryProvider,
  useUpdateAIProvider,
} from '../../../../../src/renderer/controllers/aiProviders.controller';
import { aiProvidersService } from '../../../../../src/renderer/services/aiProviders.service';

jest.mock('react-toastify', () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));
jest.mock(
  '../../../../../src/renderer/controllers/aiProviders.controller',
  () => {
    const idle = () => ({ mutate: jest.fn(), isLoading: false });
    return {
      useCreateAIProvider: jest.fn(),
      useUpdateAIProvider: jest.fn(),
      useTestTemporaryProvider: jest.fn(),
      useSetActiveAIProvider: jest.fn(idle),
      useDeactivateAllAIProviders: jest.fn(idle),
      useDeleteAIProvider: jest.fn(idle),
      useTestAIProvider: jest.fn(idle),
      useGetProviderModels: jest.fn(() => ({ data: [], isLoading: false })),
    };
  },
);
jest.mock('../../../../../src/renderer/services/aiProviders.service', () => ({
  aiProvidersService: { getProviderCredential: jest.fn() },
}));

const createProvider = jest.fn();
const updateProvider = jest.fn();
const testTemporaryProvider = jest.fn();

/** A sign-in in place of an API key, as an extension would add it. */
let signIn: (() => void) | undefined;
let sectionUnmounted: jest.Mock;
const SignInSection: React.FC<AiProviderFormSectionProps> = ({
  selected,
  provider,
  savedConfig,
  onChange,
}) => {
  const [login, setLogin] = React.useState<string | null>(null);
  signIn = () => setLogin('L1');
  React.useEffect(() => () => sectionUnmounted(), []);
  const state = React.useMemo(
    () => ({
      ready: Boolean(login) || (Boolean(provider) && !savedConfig.signedOut),
      config: login ? { pendingLoginId: login, account: 'a@b.c' } : {},
      credentials: login ? { pendingLoginId: login } : undefined,
      models: login
        ? [{ id: 'acme-large', name: 'Acme Large', supportsStreaming: true }]
        : undefined,
    }),
    [login, provider, savedConfig],
  );
  React.useEffect(() => onChange(state), [state, onChange]);
  return selected ? <div>the sign-in of Acme</div> : null;
};

const keyed: AiProviderUi = {
  type: 'keyed',
  label: 'Keyed AI',
  order: 100,
  icon: 'keyed.svg',
  apiKey: { required: true, label: 'Keyed API Key', placeholder: 'kk-...' },
  testRequirement: 'Enter Keyed API key to test',
};
const local: AiProviderUi = {
  type: 'local',
  label: 'Local AI',
  order: 200,
  icon: 'local.svg',
  monochromeIcon: false,
  apiKey: {
    required: false,
    label: 'Token (optional)',
    placeholder: 'if the server wants one',
    helperText: 'Only for a server behind a login',
  },
  baseUrl: {
    placeholder: 'http://localhost:9999',
    helperText: 'Where it runs',
  },
  testRequirement: 'Blank URL uses the local server',
  Info: () => <div>how to start the local server</div>,
};
const signedIn: AiProviderUi = {
  type: 'signin',
  label: 'Acme (subscription)',
  menuLabel: 'Acme (subscription) · Experimental',
  order: 300,
  icon: 'acme.svg',
  defaultName: 'Acme',
  testRequirement: 'Sign in with Acme to test',
  FormSection: SignInSection,
  card: {
    detail: (config) => (config.signedOut ? 'Signed out' : config.account),
    activationBlocked: (config) =>
      config.signedOut ? 'Sign in to activate' : null,
    Actions: ({ config, onEdit }) => (
      <button type="button" onClick={onEdit}>
        {config.signedOut ? 'Sign in' : 'Sign out'}
      </button>
    ),
  },
};

// The Provider Type select is the first of the dialog (the second is the
// model). `hidden`: the dialog is hidden from roles while a list closes.
const typeSelect = () => screen.getAllByRole('combobox', { hidden: true })[0];
const chooseType = async (label: string) => {
  fireEvent.mouseDown(typeSelect());
  fireEvent.click(within(await screen.findByRole('listbox')).getByText(label));
};
/** The switch that makes a provider the active one. */
const activeSwitch = () => screen.getByRole('checkbox') as HTMLInputElement;
const typeInto = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const submitButton = (name: string) => screen.getByRole('button', { name });

describe('the kinds of AI provider in the settings', () => {
  let registered: Array<{ dispose: () => void }>;

  beforeEach(() => {
    jest.clearAllMocks();
    signIn = undefined;
    sectionUnmounted = jest.fn();
    registered = [signedIn, local, keyed].map(registerAiProviderUi);
    (useCreateAIProvider as jest.Mock).mockReturnValue({
      mutate: createProvider,
      isLoading: false,
    });
    (useUpdateAIProvider as jest.Mock).mockReturnValue({
      mutate: updateProvider,
      isLoading: false,
    });
    (useTestTemporaryProvider as jest.Mock).mockReturnValue({
      mutate: testTemporaryProvider,
      isLoading: false,
    });
    (aiProvidersService.getProviderCredential as jest.Mock).mockResolvedValue(
      'stored-key',
    );
  });
  afterEach(() => registered.forEach((kind) => kind.dispose()));

  describe('Add AI Provider', () => {
    it('lists the kinds by their order, starts on the first, and shows the fields of the chosen one', async () => {
      render(<CreateProviderDialog open onClose={jest.fn()} />);

      // The first kind of the list is chosen: a key, no Base URL.
      expect(await screen.findByLabelText('Keyed API Key')).toBeTruthy();
      expect(screen.queryByLabelText('Base URL')).toBeNull();
      expect(screen.getByText('Stored securely and encrypted')).toBeTruthy();
      expect(screen.getByText('Enter Keyed API key to test')).toBeTruthy();

      fireEvent.mouseDown(typeSelect());
      const list = await screen.findByRole('listbox');
      expect(
        within(list)
          .getAllByRole('option')
          .map((option) => option.textContent),
      ).toEqual(['Keyed AI', 'Local AI', 'Acme (subscription) · Experimental']);
      fireEvent.click(within(list).getByText('Local AI'));

      expect(screen.getByLabelText('Token (optional)')).toBeTruthy();
      expect(screen.getByText('Only for a server behind a login')).toBeTruthy();
      expect(
        screen.getByLabelText('Base URL').getAttribute('placeholder'),
      ).toBe('http://localhost:9999');
      expect(screen.getByText('Where it runs')).toBeTruthy();
      expect(screen.getByText('how to start the local server')).toBeTruthy();
      // Nothing is needed to test a local server.
      expect(screen.queryByText('Blank URL uses the local server')).toBeNull();
    });

    it('saves the key, the Base URL and the model of a kind with fields', async () => {
      render(<CreateProviderDialog open onClose={jest.fn()} />);
      await screen.findByLabelText('Keyed API Key');

      await chooseType('Local AI');
      typeInto('Provider Name', 'My server');
      typeInto('Token (optional)', 'tok');
      typeInto('Base URL', 'http://10.0.0.5:9999');
      await waitFor(() =>
        expect(
          (submitButton('Create Provider') as HTMLButtonElement).disabled,
        ).toBe(false),
      );
      fireEvent.click(submitButton('Create Provider'));

      await waitFor(() => expect(createProvider).toHaveBeenCalled());
      expect(createProvider.mock.calls[0][0]).toEqual({
        name: 'My server',
        type: 'local',
        config: JSON.stringify({
          apiKey: 'tok',
          baseUrl: 'http://10.0.0.5:9999',
        }),
        isActive: false,
      });
    });

    it('lets a kind with its own part hold a sign-in: named, blocked until signed in, saved with what the part says', async () => {
      render(<CreateProviderDialog open onClose={jest.fn()} />);
      await screen.findByLabelText('Keyed API Key');
      // Its part is there from the start, but shows only when chosen.
      expect(screen.queryByText('the sign-in of Acme')).toBeNull();

      await chooseType('Acme (subscription) · Experimental');

      expect(screen.getByText('the sign-in of Acme')).toBeTruthy();
      // No key, no Base URL; the name is filled in.
      expect(screen.queryByLabelText('Keyed API Key')).toBeNull();
      expect(screen.queryByLabelText('Base URL')).toBeNull();
      expect(
        (screen.getByLabelText('Provider Name') as HTMLInputElement).value,
      ).toBe('Acme');
      expect(screen.getByText('Sign in with Acme to test')).toBeTruthy();
      await waitFor(() =>
        expect(
          (submitButton('Create Provider') as HTMLButtonElement).disabled,
        ).toBe(true),
      );

      act(() => signIn?.());

      await waitFor(() =>
        expect(
          (submitButton('Create Provider') as HTMLButtonElement).disabled,
        ).toBe(false),
      );
      // Test Connection sends what the part holds.
      expect(screen.queryByText('Sign in with Acme to test')).toBeNull();
      fireEvent.click(submitButton('Test Connection'));
      expect(testTemporaryProvider).toHaveBeenCalledWith({
        config: expect.objectContaining({ type: 'signin' }),
        credentials: { pendingLoginId: 'L1' },
      });

      fireEvent.click(submitButton('Create Provider'));
      await waitFor(() => expect(createProvider).toHaveBeenCalled());
      expect(createProvider.mock.calls[0][0]).toEqual({
        name: 'Acme',
        type: 'signin',
        // No key and no Base URL: what the part reported.
        config: JSON.stringify({ pendingLoginId: 'L1', account: 'a@b.c' }),
        isActive: false,
      });
    });

    it('keeps a sign-in while another type is looked at, and takes the part down with the dialog', async () => {
      const { rerender } = render(
        <CreateProviderDialog open onClose={jest.fn()} />,
      );
      await screen.findByLabelText('Keyed API Key');
      await chooseType('Acme (subscription) · Experimental');
      act(() => signIn?.());

      await chooseType('Local AI');
      expect(screen.queryByText('the sign-in of Acme')).toBeNull();
      expect(sectionUnmounted).not.toHaveBeenCalled();
      await chooseType('Acme (subscription) · Experimental');
      // Still signed in: it can be saved.
      await waitFor(() =>
        expect(
          (submitButton('Create Provider') as HTMLButtonElement).disabled,
        ).toBe(false),
      );

      rerender(<CreateProviderDialog open={false} onClose={jest.fn()} />);
      await waitFor(() => expect(sectionUnmounted).toHaveBeenCalled());
    });
  });

  describe('Edit AI Provider', () => {
    it('loads the stored key of a kind that has one', async () => {
      render(
        <CreateProviderDialog
          open
          onClose={jest.fn()}
          provider={{
            id: 5,
            name: 'Mine',
            type: 'keyed',
            config: JSON.stringify({ model: 'm' }),
            isActive: true,
          }}
        />,
      );

      await waitFor(() =>
        expect(
          (screen.getByLabelText('Keyed API Key') as HTMLInputElement).value,
        ).toBe('stored-key'),
      );
      expect(aiProvidersService.getProviderCredential).toHaveBeenCalledWith(
        5,
        'keyed',
      );
    });

    it('reads no key for a kind with a sign-in, keeps its type, and saves it without a new sign-in', async () => {
      render(
        <CreateProviderDialog
          open
          onClose={jest.fn()}
          provider={{
            id: 6,
            name: 'Acme',
            type: 'signin',
            config: JSON.stringify({ model: 'acme-large' }),
            isActive: false,
          }}
        />,
      );

      expect(await screen.findByText('the sign-in of Acme')).toBeTruthy();
      expect(aiProvidersService.getProviderCredential).not.toHaveBeenCalled();
      expect(typeSelect().getAttribute('aria-disabled')).toBe('true');

      await waitFor(() =>
        expect(
          (submitButton('Update Provider') as HTMLButtonElement).disabled,
        ).toBe(false),
      );
      fireEvent.click(submitButton('Update Provider'));
      await waitFor(() => expect(updateProvider).toHaveBeenCalled());
      expect(updateProvider.mock.calls[0][0]).toEqual({
        id: 6,
        updates: {
          name: 'Acme',
          type: 'signin',
          config: JSON.stringify({ model: 'acme-large' }),
          isActive: false,
        },
      });
    });

    it('shows a saved provider whose kind is not available by its type', async () => {
      render(
        <CreateProviderDialog
          open
          onClose={jest.fn()}
          provider={{
            id: 7,
            name: 'Old',
            type: 'gone',
            config: '{}',
            isActive: false,
          }}
        />,
      );

      await waitFor(() => expect(typeSelect().textContent).toBe('gone'));
      expect(screen.getByText('Select provider type first')).toBeTruthy();
    });
  });

  describe('Test Connection', () => {
    it('needs a typed key only where the kind says so', () => {
      const { rerender } = render(
        <TestProviderConnection providerType="keyed" />,
      );
      const button = () =>
        screen.getByRole('button', {
          name: 'Test Connection',
        }) as HTMLButtonElement;

      expect(button().disabled).toBe(true);
      expect(screen.getByText('Enter Keyed API key to test')).toBeTruthy();

      rerender(<TestProviderConnection providerType="keyed" apiKey="kk-1" />);
      expect(button().disabled).toBe(false);
      fireEvent.click(button());
      expect(testTemporaryProvider).toHaveBeenCalledWith({
        config: {
          name: 'Test Provider',
          type: 'keyed',
          config: JSON.stringify({}),
          isActive: false,
        },
        credentials: { apiKey: 'kk-1' },
      });

      rerender(<TestProviderConnection providerType="local" />);
      expect(button().disabled).toBe(false);

      rerender(<TestProviderConnection providerType="signin" />);
      expect(button().disabled).toBe(true);
      expect(screen.getByText('Sign in with Acme to test')).toBeTruthy();

      rerender(<TestProviderConnection providerType="gone" apiKey="x" />);
      expect(button().disabled).toBe(true);
      expect(screen.getByText('Select provider type first')).toBeTruthy();
    });
  });

  describe('the card of a saved provider', () => {
    const card = (type: string, config: Record<string, unknown> = {}) =>
      render(
        <ProviderCard
          provider={{
            id: 3,
            name: 'Mine',
            type,
            config: JSON.stringify({ model: 'm-1', ...config }),
            isActive: false,
          }}
          isActive={false}
          onEdit={onEdit}
          onRefresh={jest.fn()}
        />,
      );
    const onEdit = jest.fn();

    it('shows the name and the image of its kind', () => {
      card('local');

      expect(screen.getByText('Local AI')).toBeTruthy();
      expect(screen.getByAltText('local logo').getAttribute('src')).toBe(
        'local.svg',
      );
      expect(screen.getByText('Model: m-1')).toBeTruthy();
      expect(activeSwitch().getAttribute('aria-label')).toBe('Set active');
    });

    it("adds the kind's own detail, buttons and reason it cannot be made active", () => {
      const { unmount } = card('signin', { account: 'a@b.c' });
      expect(screen.getByText('Model: m-1 · a@b.c')).toBeTruthy();
      expect(activeSwitch().disabled).toBe(false);
      expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
      unmount();

      card('signin', { signedOut: true });
      expect(screen.getByText('Model: m-1 · Signed out')).toBeTruthy();
      expect(activeSwitch().getAttribute('aria-label')).toBe(
        'Sign in to activate',
      );
      expect(activeSwitch().disabled).toBe(true);
      fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
      expect(onEdit).toHaveBeenCalledWith(
        expect.objectContaining({ id: 3, type: 'signin' }),
      );
    });

    it('still shows a provider whose kind is not available: its type, the general image', () => {
      card('gone');

      expect(screen.getByText('Gone')).toBeTruthy();
      expect(screen.getByAltText('gone logo')).toBeTruthy();
      expect(screen.getByText('Model: m-1')).toBeTruthy();
    });
  });
});
