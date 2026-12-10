import React from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  TextField,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Box,
  Typography,
  IconButton,
  InputAdornment,
} from '@mui/material';
import { Close, Visibility, VisibilityOff } from '@mui/icons-material';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'react-toastify';
import {
  useCreateAIProvider,
  useUpdateAIProvider,
} from '../../controllers/aiProviders.controller';
import { aiProvidersService } from '../../services/aiProviders.service';
import { SmartModelSelector } from './SmartModelSelector';
import { TestProviderConnection } from './TestProviderConnection';
import {
  findAiProviderUi,
  useAiProviderUis,
  type AiProviderFormState,
  type AiProviderUi,
} from './providers/aiProviderUi';
import type {
  AIProvider,
  NewAIProvider,
} from '../../controllers/aiProviders.controller';

export const providerSchema = z.object({
  name: z.string().min(1, 'Name is required').max(50, 'Name too long'),
  // The kinds of provider are added by extensions (`api.ai.providers.add`).
  type: z.string().min(1, 'Please select a provider type'),
  apiKey: z.string().optional(),
  baseUrl: z.string().url('Invalid URL').optional().or(z.literal('')),
  model: z.string().optional(),
});

type ProviderFormData = z.infer<typeof providerSchema>;

interface CreateProviderDialogProps {
  open: boolean;
  onClose: () => void;
  provider?: AIProvider | null;
}

interface ProviderFormSectionSlotProps {
  kind: AiProviderUi;
  selected: boolean;
  provider: AIProvider | null;
  savedConfig: Record<string, any>;
  disabled: boolean;
  onStateChange: (type: string, state: AiProviderFormState) => void;
}

/**
 * A kind's own part of the dialog (a sign-in). Mounted for every kind that
 * has one for as long as the dialog is open, so what it holds survives a
 * look at another type; closing the dialog takes it down.
 */
const ProviderFormSectionSlot: React.FC<ProviderFormSectionSlotProps> = ({
  kind,
  selected,
  provider,
  savedConfig,
  disabled,
  onStateChange,
}) => {
  const { type, FormSection } = kind;
  const onChange = React.useCallback(
    (state: AiProviderFormState) => onStateChange(type, state),
    [type, onStateChange],
  );
  if (!FormSection) return null;
  return (
    <FormSection
      selected={selected}
      provider={provider}
      savedConfig={savedConfig}
      disabled={disabled}
      onChange={onChange}
    />
  );
};

export const CreateProviderDialog: React.FC<CreateProviderDialogProps> = ({
  open,
  onClose,
  provider,
}) => {
  const [showApiKey, setShowApiKey] = React.useState(false);
  const [discoveredModels, setDiscoveredModels] = React.useState<any[]>([]);
  const isEdit = Boolean(provider);
  // The kinds of provider, in the order of the Provider Type list.
  const providerKinds = useAiProviderUis();
  const defaultType = providerKinds[0]?.type ?? '';
  // What the kinds' own parts of the dialog (a sign-in) reported, by type.
  const [sectionStates, setSectionStates] = React.useState<
    Record<string, AiProviderFormState>
  >({});
  const handleSectionState = React.useCallback(
    (type: string, state: AiProviderFormState) =>
      setSectionStates((current) => ({ ...current, [type]: state })),
    [],
  );
  const savedConfig = React.useMemo(() => {
    if (!provider) return {};
    try {
      return typeof provider.config === 'string'
        ? JSON.parse(provider.config)
        : provider.config || {};
    } catch {
      return {};
    }
  }, [provider]);

  // Closing the dialog takes the kinds' own parts down with it; a sign-in
  // that was never saved as a provider ends there.
  const handleClose = onClose;
  React.useEffect(() => {
    if (!open) {
      setSectionStates((current) =>
        Object.keys(current).length > 0 ? {} : current,
      );
    }
  }, [open]);

  const { mutate: createProvider, isLoading: isCreating } = useCreateAIProvider(
    {
      onSuccess: () => {
        toast.success('AI Provider created successfully!');
        handleClose();
      },
      onError: (error) => {
        toast.error(`Failed to create AI provider: ${error.message}`);
      },
    },
  );

  const { mutate: updateProvider, isLoading: isUpdating } = useUpdateAIProvider(
    {
      onSuccess: () => {
        toast.success('AI Provider updated successfully!');
        handleClose();
      },
      onError: (error) => {
        toast.error(`Failed to update AI provider: ${error.message}`);
      },
    },
  );

  const {
    control,
    handleSubmit,
    watch,
    reset,
    getValues,
    setValue,
    formState: { errors, isValid },
  } = useForm<ProviderFormData>({
    resolver: zodResolver(providerSchema),
    defaultValues: {
      name: '',
      type: defaultType,
      apiKey: '',
      baseUrl: '',
      model: '',
    },
  });

  const watchedType = watch('type');
  const watchedApiKey = watch('apiKey');
  const watchedBaseUrl = watch('baseUrl');

  // Reset form when dialog opens/closes or provider changes
  React.useEffect(() => {
    const clearForm = () => {
      reset({
        name: '',
        type: defaultType,
        apiKey: '',
        baseUrl: '',
        model: '',
      });
      setDiscoveredModels([]);
      setShowApiKey(false);
    };

    const loadProviderData = async () => {
      if (!open) {
        clearForm();
        return;
      }

      if (provider && isEdit) {
        // Handle both string and object formats
        const config =
          typeof provider.config === 'string'
            ? JSON.parse(provider.config)
            : provider.config || {};

        // Load API key from secure storage if provider type can use it
        let apiKey = config.apiKey || '';
        if (findAiProviderUi(providerKinds, provider.type)?.apiKey) {
          try {
            const storedApiKey = await aiProvidersService.getProviderCredential(
              provider.id!,
              provider.type,
            );
            if (storedApiKey) {
              apiKey = storedApiKey;
            }
          } catch (error) {
            // eslint-disable-next-line no-console
            console.error(
              '[CREATE PROVIDER DIALOG] Failed to load API key:',
              error,
            );
          }
        }

        reset({
          name: provider.name,
          type: provider.type,
          apiKey,
          baseUrl: config.baseUrl || '',
          model: config.model || '',
        });
      } else {
        clearForm();
      }
    };

    loadProviderData();
  }, [open, provider, isEdit, reset, defaultType]);

  // Handle test completion and discovered models
  const handleTestComplete = React.useCallback(
    (success: boolean, models?: any[]) => {
      if (success && models) {
        setDiscoveredModels(models);
      } else {
        setDiscoveredModels([]);
      }
    },
    [],
  );

  // Clear discovered models when provider type changes
  React.useEffect(() => {
    // Clear discovered models when provider type changes since they're type-specific
    setDiscoveredModels([]);
  }, [watchedType]);

  const kind = findAiProviderUi(providerKinds, watchedType);
  // What the chosen kind's own part of the dialog reported, when it has one.
  const sectionState = kind?.FormSection
    ? sectionStates[watchedType]
    : undefined;
  // Such a kind can only be saved once its part says so (signed in).
  const sectionBlocked = Boolean(kind?.FormSection) && !sectionState?.ready;

  // A kind without a models API offers its own list.
  const sectionModels = sectionState?.models;
  React.useEffect(() => {
    if (sectionModels) setDiscoveredModels(sectionModels);
  }, [watchedType, sectionModels]);

  const onSubmit = (data: ProviderFormData) => {
    const config: any = {};

    if (kind?.FormSection) {
      // No key: the kind's own part says what is saved with the provider.
      if (data.model) config.model = data.model;
      Object.assign(config, sectionState?.config);
    } else {
      if (data.apiKey) config.apiKey = data.apiKey;
      if (data.baseUrl) config.baseUrl = data.baseUrl;
      if (data.model) config.model = data.model;
    }

    const providerData: NewAIProvider = {
      name: data.name,
      type: data.type,
      config: JSON.stringify(config),
      isActive: isEdit ? (provider?.isActive ?? false) : false,
    };

    if (isEdit && provider?.id) {
      updateProvider({ id: provider.id, updates: providerData });
    } else {
      createProvider(providerData);
    }
  };

  const isLoading = isCreating || isUpdating;

  return (
    <Dialog open={open} onClose={handleClose} maxWidth="sm" fullWidth>
      <DialogTitle>
        <Box display="flex" justifyContent="space-between" alignItems="center">
          <Typography variant="h6">
            {isEdit ? 'Edit AI Provider' : 'Add AI Provider'}
          </Typography>
          <IconButton onClick={handleClose} size="small">
            <Close />
          </IconButton>
        </Box>
      </DialogTitle>

      <Box
        component="form"
        onSubmit={(e) => {
          e.stopPropagation();
          handleSubmit(onSubmit)(e);
        }}
      >
        <DialogContent dividers>
          <Box display="flex" flexDirection="column" gap={3}>
            {/* Provider Name */}
            <Controller
              name="name"
              control={control}
              render={({ field }) => (
                <TextField
                  name={field.name}
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  label="Provider Name"
                  placeholder="My OpenAI Provider"
                  fullWidth
                  error={!!errors.name}
                  helperText={errors.name?.message}
                />
              )}
            />

            {/* Provider Type */}
            <Controller
              name="type"
              control={control}
              render={({ field }) => (
                <FormControl fullWidth error={!!errors.type}>
                  <InputLabel>Provider Type</InputLabel>
                  <Select
                    name={field.name}
                    value={field.value}
                    onChange={(event) => {
                      field.onChange(event);
                      const defaultName = findAiProviderUi(
                        providerKinds,
                        event.target.value,
                      )?.defaultName;
                      if (defaultName && !getValues('name')) {
                        setValue('name', defaultName, { shouldValidate: true });
                      }
                    }}
                    onBlur={field.onBlur}
                    label="Provider Type"
                    disabled={
                      // A kind with its own part (a sign-in) keeps its type.
                      isEdit &&
                      Boolean(
                        findAiProviderUi(providerKinds, provider?.type)
                          ?.FormSection,
                      )
                    }
                  >
                    {providerKinds.map((providerKind) => (
                      <MenuItem
                        key={providerKind.type}
                        value={providerKind.type}
                      >
                        {providerKind.menuLabel ?? providerKind.label}
                      </MenuItem>
                    ))}
                    {/* A saved provider whose kind is not available */}
                    {field.value &&
                      !findAiProviderUi(providerKinds, field.value) && (
                        <MenuItem value={field.value}>{field.value}</MenuItem>
                      )}
                  </Select>
                  {errors.type && (
                    <Typography variant="caption" color="error">
                      {errors.type.message}
                    </Typography>
                  )}
                </FormControl>
              )}
            />

            {/* API Key */}
            {kind?.apiKey && (
              <Controller
                name="apiKey"
                control={control}
                render={({ field }) => (
                  <TextField
                    name={field.name}
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    label={kind.apiKey?.label}
                    placeholder={kind.apiKey?.placeholder}
                    type={showApiKey ? 'text' : 'password'}
                    fullWidth
                    error={!!errors.apiKey}
                    helperText={
                      errors.apiKey?.message ||
                      kind.apiKey?.helperText ||
                      'Stored securely and encrypted'
                    }
                    InputProps={{
                      endAdornment: (
                        <InputAdornment position="end">
                          <IconButton
                            onClick={() => setShowApiKey(!showApiKey)}
                            edge="end"
                          >
                            {showApiKey ? <VisibilityOff /> : <Visibility />}
                          </IconButton>
                        </InputAdornment>
                      ),
                    }}
                  />
                )}
              />
            )}

            {/* A kind's own part: a sign-in in place of the API key */}
            {providerKinds
              .filter((providerKind) => providerKind.FormSection)
              .map((providerKind) => (
                <ProviderFormSectionSlot
                  key={providerKind.type}
                  kind={providerKind}
                  selected={providerKind.type === watchedType}
                  provider={provider ?? null}
                  savedConfig={savedConfig}
                  disabled={isLoading}
                  onStateChange={handleSectionState}
                />
              ))}

            {/* Base URL */}
            {kind?.baseUrl && (
              <Controller
                name="baseUrl"
                control={control}
                render={({ field }) => (
                  <TextField
                    name={field.name}
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    label="Base URL"
                    placeholder={kind.baseUrl?.placeholder}
                    fullWidth
                    error={!!errors.baseUrl}
                    helperText={
                      errors.baseUrl?.message || kind.baseUrl?.helperText
                    }
                  />
                )}
              />
            )}

            {/* Default Model */}
            <Controller
              name="model"
              control={control}
              render={({ field }) => {
                return (
                  <SmartModelSelector
                    key={`model-selector-${watchedType}`} // Force remount when provider type changes
                    providerId={
                      isEdit && provider ? String(provider.id) : undefined
                    }
                    discoveredModels={discoveredModels}
                    value={field.value}
                    onChange={field.onChange}
                    label="Default Model"
                    disabled={isLoading || sectionBlocked}
                    fullWidth
                  />
                );
              }}
            />

            {/* Test Connection */}
            <TestProviderConnection
              providerType={watchedType}
              apiKey={watchedApiKey}
              baseUrl={watchedBaseUrl}
              credentials={sectionState?.credentials}
              onTestComplete={handleTestComplete}
            />

            {/* Provider-specific info */}
            {kind?.Info && <kind.Info />}
          </Box>
        </DialogContent>

        <DialogActions>
          <Button onClick={handleClose} disabled={isLoading}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="contained"
            disabled={!isValid || isLoading || sectionBlocked}
          >
            {(() => {
              if (isLoading) {
                return isEdit ? 'Updating...' : 'Creating...';
              }
              return isEdit ? 'Update Provider' : 'Create Provider';
            })()}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
};
