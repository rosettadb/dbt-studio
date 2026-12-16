import type React from 'react';
import {
  byOrder,
  createRegistry,
  useRegistry,
} from '../../../../extensionHost/renderer/registry.renderer';
import type { Disposable } from '../../../../extensionHost/shared/protocol.shared';
import { defaultIcon } from '../../../../../assets/connectionIcons';
import type {
  AIModel,
  AIProvider,
} from '../../../controllers/aiProviders.controller';

/** A field of the Add/Edit AI Provider dialog that holds the API key. */
export interface AiProviderApiKeyField {
  /** True when Test Connection needs a key typed in. */
  required: boolean;
  label: string;
  placeholder: string;
  /** Under the field. Without it: "Stored securely and encrypted". */
  helperText?: string;
}

/** The Base URL field of the Add/Edit AI Provider dialog. */
export interface AiProviderBaseUrlField {
  placeholder: string;
  /** Under the field. */
  helperText: string;
}

/** A model the dialog offers: at least its id and its name. */
export type AiProviderOfferedModel = Pick<AIModel, 'id' | 'name'> &
  Partial<AIModel>;

/**
 * What a provider's own part of the Add/Edit dialog tells the dialog. The
 * part calls `onChange` with it whenever it changes.
 */
export interface AiProviderFormState {
  /** False while the provider cannot be saved yet (nobody signed in). */
  ready: boolean;
  /** Added to the settings that are saved. */
  config?: Record<string, unknown>;
  /**
   * Sent with Test Connection. While it is undefined the connection cannot
   * be tested.
   */
  credentials?: Record<string, unknown>;
  /** Models to offer without a connection test. */
  models?: AiProviderOfferedModel[];
}

/** What a provider's own part of the Add/Edit dialog gets. */
export interface AiProviderFormSectionProps {
  /**
   * True while its type is the chosen one. The part stays mounted for as
   * long as the dialog is open, so what it holds (a sign-in) survives a
   * look at another type; it shows nothing while this is false.
   */
  selected: boolean;
  /** The provider being edited, of whatever type. Null in the Add dialog. */
  provider: AIProvider | null;
  /** The saved settings of that provider. Empty in the Add dialog. */
  savedConfig: Record<string, any>;
  /** True while the provider is being saved. */
  disabled: boolean;
  onChange: (state: AiProviderFormState) => void;
}

/** What a provider's own buttons on its card get. */
export interface AiProviderCardActionsProps {
  provider: AIProvider;
  /** The saved settings of the provider. */
  config: Record<string, any>;
  /** Opens the Edit dialog of the provider. */
  onEdit: () => void;
  /** Reloads the list of providers. */
  onRefresh: () => void;
}

/** An error of a provider that the chat shows in the provider's words. */
export interface AiProviderErrorKind {
  /** The `type` of the parsed error: `chatgptUsageLimit`. */
  id: string;
  /**
   * What the chat says about the raw text of an error, or null when the
   * error is not of this kind.
   */
  parse: (
    raw: string,
  ) => { title: string; body: string; statusCode?: number } | null;
  /** How the alert looks. `error` without it. */
  severity?: 'error' | 'warning' | 'info';
  /** A button in the alert. `onDone` closes the alert. */
  Action?: React.ComponentType<{ onDone?: () => void }>;
}

/**
 * How a kind of AI provider shows in Studio: in the Add/Edit dialog, on its
 * card in the settings and in the model picker of the chat. The main half
 * of the same extension adds the same `type` with `api.ai.providers.add`.
 */
export interface AiProviderUi {
  /** The `type` of the provider rows it shows: `openai`. */
  type: string;
  /** The name of the kind: the chip on a provider's card. */
  label: string;
  /** Its entry in the Provider Type list, when that is not `label`. */
  menuLabel?: string;
  /** Position in the Provider Type list, lowest first. */
  order?: number;
  /** The image next to a provider of this kind (a URL). */
  icon: string;
  /**
   * The image is one flat colour: Studio turns it white in dark mode.
   * False for an image with its own colours.
   */
  monochromeIcon?: boolean;
  /** Fills an empty Provider Name when the type is chosen. */
  defaultName?: string;
  /** The API key field. A kind without it stores no API key. */
  apiKey?: AiProviderApiKeyField;
  /** The Base URL field. A kind without it has no Base URL. */
  baseUrl?: AiProviderBaseUrlField;
  /** Next to a greyed-out Test Connection: what is still missing. */
  testRequirement: string;
  /** Notes under the fields of the dialog (links, known addresses). */
  Info?: React.ComponentType;
  /**
   * The kind's own part of the dialog, for what is not a field (a
   * sign-in). The type of a saved provider of such a kind cannot be
   * changed.
   */
  FormSection?: React.ComponentType<AiProviderFormSectionProps>;
  /** What the kind adds to a provider's card in the settings. */
  card?: {
    /** After the model: "Signed out", the account. */
    detail?: (config: Record<string, any>) => string | undefined;
    /**
     * Why the provider cannot be made the active one right now (shown as
     * the tooltip of its switch), or null.
     */
    activationBlocked?: (config: Record<string, any>) => string | null;
    /** Buttons before Test. */
    Actions?: React.ComponentType<AiProviderCardActionsProps>;
  };
  /** Errors of this kind's providers that the chat words differently. */
  errors?: ReadonlyArray<AiProviderErrorKind>;
}

type RegisteredAiProviderUi = AiProviderUi & { id: string };

/** The kinds of AI provider the UI knows, in the order of the type list. */
const registry = createRegistry<RegisteredAiProviderUi>({ compare: byOrder });

/**
 * Adds how a kind of AI provider shows. A kind that is added again
 * replaces the earlier one.
 */
export const registerAiProviderUi = (definition: AiProviderUi): Disposable =>
  registry.add({ ...definition, id: definition.type });

/** The kinds, in the order of the Provider Type list. */
export const listAiProviderUis = (): ReadonlyArray<AiProviderUi> =>
  registry.list();

/** The same list for a component: it renders again when the list changes. */
export const useAiProviderUis = (): ReadonlyArray<AiProviderUi> =>
  useRegistry(registry);

/** The kind of a provider type, or undefined when nobody added it. */
export const findAiProviderUi = (
  kinds: ReadonlyArray<AiProviderUi>,
  type: string | undefined,
): AiProviderUi | undefined =>
  type ? kinds.find((kind) => kind.type === type) : undefined;

/** The name of a kind; of one nobody added, its type with a capital. */
export const aiProviderLabelOf = (
  kinds: ReadonlyArray<AiProviderUi>,
  type: string,
): string =>
  findAiProviderUi(kinds, type)?.label ??
  type.charAt(0).toUpperCase() + type.slice(1);

/**
 * The image of a provider type and whether Studio turns it white in dark
 * mode. A type nobody added gets Studio's general icon.
 */
export const aiProviderIconOf = (
  kinds: ReadonlyArray<AiProviderUi>,
  type: string | undefined,
): { src: string; monochrome: boolean } => {
  const kind = findAiProviderUi(kinds, type);
  return {
    src: kind?.icon || defaultIcon,
    monochrome: kind ? kind.monochromeIcon !== false : true,
  };
};

/**
 * The raw text of an error read by the provider that words it itself: the
 * first error kind that recognises it, with what the chat says. Null when
 * no provider does.
 */
export const parseAiProviderError = (
  raw: string,
): {
  kind: AiProviderErrorKind;
  title: string;
  body: string;
  statusCode?: number;
} | null => {
  let found: ReturnType<typeof parseAiProviderError> = null;
  listAiProviderUis().some((provider) =>
    (provider.errors ?? []).some((kind) => {
      const parsed = kind.parse(raw);
      if (parsed) found = { kind, ...parsed };
      return Boolean(parsed);
    }),
  );
  return found;
};

/** The error kind a parsed error was read as, or undefined. */
export const findAiProviderError = (
  kinds: ReadonlyArray<AiProviderUi>,
  id: string,
): AiProviderErrorKind | undefined =>
  kinds
    .flatMap((provider) => provider.errors ?? [])
    .find((kind) => kind.id === id);
