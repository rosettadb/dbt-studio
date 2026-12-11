import React from 'react';
import {
  Box,
  CircularProgress,
  Divider,
  InputBase,
  MenuItem,
  Popover,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import CheckIcon from '@mui/icons-material/Check';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import SearchIcon from '@mui/icons-material/Search';
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined';
import { useNavigate } from 'react-router-dom';
import {
  useGetAIProviders,
  useGetProviderModels,
  type AIModel,
  type AIProvider,
} from '../../controllers/aiProviders.controller';
import {
  aiProviderIconOf,
  useAiProviderUis,
} from '../ai/providers/aiProviderUi';
import { providerModelOf, useSessionModel } from '../../hooks/useSessionModel';
import { aiSettingsPath } from './contributions';

/** How an effort level reads: `xhigh` is "Extra high". */
export const effortLabelOf = (effort: string): string => {
  if (effort === 'xhigh') return 'Extra high';
  return effort.charAt(0).toUpperCase() + effort.slice(1);
};

/** The models of a provider are asked for again after this long. */
const MODELS_STALE_MS = 5 * 60_000;

const useProviderModels = (provider: AIProvider | null, enabled: boolean) =>
  useGetProviderModels(provider?.id?.toString(), {
    enabled: enabled && provider?.id != null,
    staleTime: MODELS_STALE_MS,
  });

interface ProviderIconProps {
  type?: string;
  size: number;
}

const ProviderIcon: React.FC<ProviderIconProps> = ({ type, size }) => {
  const theme = useTheme();
  const kinds = useAiProviderUis();
  const icon = aiProviderIconOf(kinds, type);
  return (
    <Box
      component="img"
      src={icon.src}
      alt=""
      sx={{
        width: size,
        height: size,
        flexShrink: 0,
        filter:
          theme.palette.mode === 'dark' && icon.monochrome
            ? 'brightness(0) invert(1) opacity(0.85)'
            : undefined,
      }}
    />
  );
};

interface ProviderModelGroupProps {
  provider: AIProvider;
  /** Lowercase; empty shows every model. */
  query: string;
  selectedProviderId?: number;
  selectedModel: string;
  onPick: (provider: AIProvider, model: AIModel | { id: string }) => void;
}

/** One saved provider with the models it offers. */
const ProviderModelGroup: React.FC<ProviderModelGroupProps> = ({
  provider,
  query,
  selectedProviderId,
  selectedModel,
  onPick,
}) => {
  const { data: listed = [], isLoading } = useProviderModels(provider, true);
  const configured = providerModelOf(provider);

  // The model the provider was set up with is always offered, also when
  // the provider lists no models (or cannot be reached right now).
  const models = React.useMemo<Array<Pick<AIModel, 'id' | 'name'>>>(() => {
    const all: Array<Pick<AIModel, 'id' | 'name'>> = [...listed];
    if (configured && !all.some((model) => model.id === configured)) {
      all.unshift({ id: configured, name: configured });
    }
    return all;
  }, [listed, configured]);

  const shown = query
    ? models.filter((model) =>
        `${model.id} ${model.name ?? ''} ${provider.name}`
          .toLowerCase()
          .includes(query),
      )
    : models;

  if (query && shown.length === 0) return null;

  return (
    <Box role="group" aria-label={provider.name}>
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 0.75,
          px: 1.5,
          pt: 1,
          pb: 0.5,
        }}
      >
        <ProviderIcon type={provider.type} size={14} />
        <Typography
          variant="caption"
          noWrap
          sx={{ fontWeight: 600, color: 'text.secondary', minWidth: 0 }}
        >
          {provider.name}
        </Typography>
        {isLoading && <CircularProgress size={10} color="inherit" />}
      </Box>
      {shown.length === 0 && !isLoading && (
        <Typography
          variant="caption"
          sx={{ display: 'block', px: 1.5, pb: 0.5, color: 'text.disabled' }}
        >
          This provider lists no models.
        </Typography>
      )}
      {shown.map((model) => {
        const isSelected =
          provider.id === selectedProviderId && model.id === selectedModel;
        return (
          <MenuItem
            key={model.id}
            selected={isSelected}
            onClick={() => onPick(provider, model)}
            sx={{
              mx: 0.75,
              px: 1,
              py: 0.5,
              minHeight: 30,
              borderRadius: 1.5,
              gap: 1,
            }}
          >
            <Typography variant="body2" noWrap sx={{ flex: 1, fontSize: 13 }}>
              {model.name || model.id}
            </Typography>
            {model.id === configured && (
              <Typography
                variant="caption"
                sx={{ color: 'text.disabled', flexShrink: 0 }}
              >
                set up
              </Typography>
            )}
            {isSelected && (
              <CheckIcon sx={{ fontSize: 15, color: 'primary.main' }} />
            )}
          </MenuItem>
        );
      })}
    </Box>
  );
};

interface WorkspaceModelPickerProps {
  /** The conversation the model is picked for. */
  sessionId?: number;
  disabled?: boolean;
}

/**
 * The model of a conversation of the AI workspace: a saved provider, one of
 * its models and, for a model that can be told, how hard it thinks. The
 * pick holds for this conversation only; the active provider of Studio is
 * not changed.
 */
export const WorkspaceModelPicker: React.FC<WorkspaceModelPickerProps> = ({
  sessionId,
  disabled = false,
}) => {
  const navigate = useNavigate();
  const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);
  const [query, setQuery] = React.useState('');
  const open = Boolean(anchor);
  const { data: providers = [] } = useGetAIProviders();
  const { provider, model, effort, isDefault, setChoice } =
    useSessionModel(sessionId);
  const unusable = disabled || sessionId === undefined;

  // The effort levels of the model the conversation runs on.
  const { data: currentModels = [] } = useProviderModels(provider, open);
  const efforts =
    currentModels.find((candidate) => candidate.id === model)?.efforts ?? [];

  const close = () => {
    setAnchor(null);
    setQuery('');
  };

  const pick = (picked: AIProvider, pickedModel: { id: string }) => {
    if (picked.id == null) return;
    const levels = (pickedModel as AIModel).efforts ?? [];
    setChoice({
      providerId: picked.id,
      model: pickedModel.id,
      // The level stays when the newly picked model has it too.
      effort: effort && levels.includes(effort) ? effort : undefined,
    });
  };

  const pickEffort = (next: string | null) => {
    if (!provider || provider.id == null) return;
    setChoice({
      providerId: provider.id,
      model: model || undefined,
      effort: next ?? undefined,
    });
  };

  let label = 'No AI provider';
  if (provider) label = model || provider.name;
  const normalizedQuery = query.trim().toLowerCase();

  return (
    <>
      <Tooltip
        title={
          provider
            ? `Model of this conversation: ${provider.name}${model ? ` · ${model}` : ''}${effort ? ` · ${effortLabelOf(effort)} effort` : ''}`
            : 'Add an AI provider to pick a model'
        }
        placement="top"
        arrow
        enterDelay={500}
      >
        <Box
          role="button"
          aria-label="Model of this conversation"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-disabled={unusable}
          tabIndex={unusable ? -1 : 0}
          onClick={(event) => {
            if (!unusable) setAnchor(event.currentTarget);
          }}
          onKeyDown={(event) => {
            if (unusable) return;
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              setAnchor(event.currentTarget);
            }
          }}
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 0.75,
            height: 28,
            pl: 1.25,
            pr: 0.75,
            minWidth: 0,
            borderRadius: 999,
            border: '1px solid',
            borderColor: 'divider',
            opacity: disabled ? 0.6 : 1,
            cursor: unusable ? 'default' : 'pointer',
            userSelect: 'none',
            '&:hover': { bgcolor: unusable ? 'transparent' : 'action.hover' },
            '&:focus-visible': {
              outline: '2px solid',
              outlineColor: 'primary.main',
              outlineOffset: 1,
            },
          }}
        >
          <ProviderIcon type={provider?.type} size={13} />
          <Typography
            variant="caption"
            noWrap
            sx={{ fontSize: 12.5, color: 'text.primary', maxWidth: 200 }}
          >
            {label}
          </Typography>
          {effort && (
            <Typography
              variant="caption"
              noWrap
              sx={{ fontSize: 12.5, color: 'text.secondary', flexShrink: 0 }}
            >
              {effortLabelOf(effort)}
            </Typography>
          )}
          <ExpandMoreIcon sx={{ fontSize: 16, color: 'text.secondary' }} />
        </Box>
      </Tooltip>

      <Popover
        open={open}
        anchorEl={anchor}
        onClose={close}
        anchorOrigin={{ vertical: 'top', horizontal: 'left' }}
        transformOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        slotProps={{
          paper: {
            'aria-label': 'Model of this conversation',
            sx: {
              mt: -1,
              width: 340,
              maxWidth: '90vw',
              borderRadius: 3,
              border: 1,
              borderColor: 'divider',
              boxShadow: 8,
              display: 'flex',
              flexDirection: 'column',
              maxHeight: 'min(520px, 80vh)',
            },
          } as any,
        }}
      >
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 0.75,
            px: 1.5,
            py: 1,
            borderBottom: 1,
            borderColor: 'divider',
          }}
        >
          <SearchIcon sx={{ fontSize: 16, color: 'text.secondary' }} />
          <InputBase
            autoFocus
            fullWidth
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search models"
            inputProps={{ 'aria-label': 'Search models' }}
            sx={{ fontSize: 13 }}
          />
        </Box>

        <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', pb: 0.75 }}>
          {providers.length === 0 && (
            <Typography
              variant="body2"
              sx={{ px: 1.5, py: 1.5, color: 'text.secondary', fontSize: 13 }}
            >
              No AI provider is set up yet.
            </Typography>
          )}
          {open &&
            providers.map((candidate) => (
              <ProviderModelGroup
                key={candidate.id}
                provider={candidate}
                query={normalizedQuery}
                selectedProviderId={provider?.id}
                selectedModel={model}
                onPick={pick}
              />
            ))}
        </Box>

        {efforts.length > 0 && (
          <Box
            sx={{
              px: 1.5,
              py: 1,
              borderTop: 1,
              borderColor: 'divider',
              display: 'flex',
              flexDirection: 'column',
              gap: 0.75,
            }}
          >
            <Typography
              variant="caption"
              sx={{ fontWeight: 600, color: 'text.secondary' }}
            >
              Effort
            </Typography>
            <ToggleButtonGroup
              exclusive
              size="small"
              value={effort ?? 'default'}
              onChange={(_event, next: string | null) => {
                // A click on the pressed button changes nothing.
                if (next === null) return;
                pickEffort(next === 'default' ? null : next);
              }}
              aria-label="Effort"
              sx={{
                flexWrap: 'wrap',
                '& .MuiToggleButton-root': {
                  textTransform: 'none',
                  fontSize: 12,
                  py: 0.25,
                  px: 1,
                  lineHeight: 1.6,
                },
              }}
            >
              <ToggleButton value="default">Default</ToggleButton>
              {efforts.map((level) => (
                <ToggleButton key={level} value={level}>
                  {effortLabelOf(level)}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
          </Box>
        )}

        <Divider />
        <Box sx={{ py: 0.5 }}>
          <MenuItem
            disabled={isDefault}
            onClick={() => {
              setChoice(undefined);
              close();
            }}
            sx={{ mx: 0.75, px: 1, minHeight: 30, borderRadius: 1.5 }}
          >
            <Typography variant="body2" sx={{ fontSize: 13 }}>
              {isDefault
                ? 'Using the active provider'
                : 'Use the active provider again'}
            </Typography>
          </MenuItem>
          <MenuItem
            onClick={() => {
              close();
              navigate(aiSettingsPath('Providers'));
            }}
            sx={{ mx: 0.75, px: 1, minHeight: 30, borderRadius: 1.5, gap: 1 }}
          >
            <SettingsOutlinedIcon
              sx={{ fontSize: 15, color: 'text.secondary' }}
            />
            <Typography variant="body2" sx={{ fontSize: 13 }}>
              Manage providers
            </Typography>
          </MenuItem>
        </Box>
      </Popover>
    </>
  );
};
