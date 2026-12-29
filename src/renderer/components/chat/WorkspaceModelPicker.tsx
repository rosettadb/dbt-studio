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
  type PopoverActions,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import CheckIcon from '@mui/icons-material/Check';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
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
  /** The models are shown. While searching they always are. */
  isOpen: boolean;
  onToggle: () => void;
  onPick: (provider: AIProvider, model: AIModel | { id: string }) => void;
}

/** The height of a provider row and of a model row, in pixels. */
const ROW_HEIGHT = 26;
/** An open provider always has room for this many of its models. */
const MIN_VISIBLE_MODELS = 5;

/**
 * One saved provider: a row that shows and hides the models it offers. Its
 * models are asked for once they are needed. An open provider scrolls its
 * own models, so the rows of the other providers stay in sight.
 */
const ProviderModelGroup: React.FC<ProviderModelGroupProps> = ({
  provider,
  query,
  selectedProviderId,
  selectedModel,
  isOpen,
  onToggle,
  onPick,
}) => {
  const isSearching = query !== '';
  const isExpanded = isOpen || isSearching;
  const { data: listed = [], isLoading } = useProviderModels(
    provider,
    isExpanded,
  );
  const configured = providerModelOf(provider);

  // The model in use is in sight when its provider opens (and once its
  // models have arrived). Picking another one moves nothing.
  const listRef = React.useRef<HTMLElement | null>(null);
  React.useLayoutEffect(() => {
    const list = listRef.current;
    const selected = list?.querySelector<HTMLElement>('.Mui-selected');
    if (!list || !selected || isSearching) return;
    list.scrollTop =
      selected.offsetTop - (list.clientHeight - selected.offsetHeight) / 2;
    // With many providers the list they are in scrolls too.
    selected.scrollIntoView({ block: 'nearest' });
  }, [isOpen, isSearching, isLoading]);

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

  if (isSearching && shown.length === 0 && !isLoading) return null;

  return (
    <Box
      role="group"
      aria-label={provider.name}
      sx={{
        display: 'flex',
        flexDirection: 'column',
        flexShrink: isExpanded && !isSearching ? 1 : 0,
        minHeight:
          isExpanded && !isSearching
            ? ROW_HEIGHT *
              (1 + Math.min(Math.max(shown.length, 1), MIN_VISIBLE_MODELS))
            : undefined,
      }}
    >
      <Box
        component="button"
        type="button"
        aria-expanded={isExpanded}
        // What is found is always shown: there is nothing to fold then.
        disabled={isSearching}
        onClick={onToggle}
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 0.75,
          mx: 0.75,
          px: 1,
          height: ROW_HEIGHT,
          flexShrink: 0,
          border: 0,
          borderRadius: 1.5,
          font: 'inherit',
          textAlign: 'left',
          color: 'text.primary',
          bgcolor: 'transparent',
          cursor: isSearching ? 'default' : 'pointer',
          '&:hover': { bgcolor: isSearching ? 'transparent' : 'action.hover' },
          '&:focus-visible': {
            outline: '2px solid',
            outlineColor: 'primary.main',
            outlineOffset: -2,
          },
        }}
      >
        <ProviderIcon type={provider.type} size={14} />
        <Typography
          variant="body2"
          noWrap
          sx={{ flex: 1, minWidth: 0, fontSize: 12.5, fontWeight: 600 }}
        >
          {provider.name}
        </Typography>
        {isLoading && <CircularProgress size={10} color="inherit" />}
        {!isSearching && (
          <ChevronRightIcon
            sx={{
              fontSize: 16,
              color: 'text.secondary',
              transform: isExpanded ? 'rotate(90deg)' : undefined,
            }}
          />
        )}
      </Box>
      {isExpanded && (
        <Box
          ref={listRef}
          sx={{ position: 'relative', minHeight: 0, overflowY: 'auto' }}
        >
          {shown.length === 0 && !isLoading && (
            <Typography
              variant="caption"
              sx={{
                display: 'block',
                pl: 4.25,
                pr: 1.5,
                py: 0.5,
                color: 'text.disabled',
              }}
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
                  // Under the name of the provider, not under its icon.
                  pl: 3.5,
                  pr: 1,
                  py: 0.25,
                  minHeight: ROW_HEIGHT,
                  borderRadius: 1.5,
                  gap: 1,
                  '&.Mui-selected, &.Mui-selected:hover': {
                    bgcolor: 'action.selected',
                  },
                }}
              >
                <Typography
                  variant="body2"
                  noWrap
                  title={model.name || model.id}
                  sx={{
                    flex: 1,
                    fontSize: 12.5,
                    fontWeight: isSelected ? 600 : 400,
                  }}
                >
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
      )}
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
  // The provider whose models are shown; one at a time.
  const [openProviderId, setOpenProviderId] = React.useState<number>();
  const open = Boolean(anchor);
  const popoverActions = React.useRef<PopoverActions>(null);
  const [paper, setPaper] = React.useState<HTMLElement | null>(null);

  // The picker stands above its button: when it grows or shrinks (a provider
  // is opened or closed) it is put in place again, or it would grow down
  // and out of the window.
  React.useEffect(() => {
    if (!paper) return undefined;
    const observer = new ResizeObserver(() =>
      popoverActions.current?.updatePosition(),
    );
    observer.observe(paper);
    return () => observer.disconnect();
  }, [paper]);
  const { data: providers = [] } = useGetAIProviders();
  const { provider, model, effort, isDefault, setChoice } =
    useSessionModel(sessionId);
  const unusable = disabled || sessionId === undefined;

  // The effort levels of the model the conversation runs on.
  const { data: currentModels = [] } = useProviderModels(provider, open);
  const efforts =
    currentModels.find((candidate) => candidate.id === model)?.efforts ?? [];

  // It opens on the models of the provider in use.
  const openPicker = (target: HTMLElement) => {
    setAnchor(target);
    setOpenProviderId(provider?.id);
  };

  const close = () => {
    setAnchor(null);
    setQuery('');
  };

  const pick = (picked: AIProvider, pickedModel: { id: string }) => {
    if (picked.id == null) return;
    // Picked from a search: its provider is the open one afterwards.
    setOpenProviderId(picked.id);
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
            if (!unusable) openPicker(event.currentTarget);
          }}
          onKeyDown={(event) => {
            if (unusable) return;
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              openPicker(event.currentTarget);
            }
          }}
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 0.75,
            height: 28,
            pl: 1,
            pr: 0.5,
            minWidth: 0,
            borderRadius: 999,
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
        action={popoverActions}
        open={open}
        anchorEl={anchor}
        onClose={close}
        anchorOrigin={{ vertical: 'top', horizontal: 'right' }}
        transformOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        slotProps={{
          paper: {
            ref: setPaper,
            'aria-label': 'Model of this conversation',
            sx: {
              mt: -1,
              width: 280,
              maxWidth: '90vw',
              borderRadius: 3,
              border: 1,
              borderColor: 'divider',
              boxShadow: 8,
              display: 'flex',
              flexDirection: 'column',
              maxHeight: 'min(360px, 80vh)',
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
            py: 0.5,
            flexShrink: 0,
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
            // The theme makes every input 48 pixels tall.
            sx={{ fontSize: 13, height: 24 }}
          />
        </Box>

        <Box
          sx={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            py: 0.5,
            display: 'flex',
            flexDirection: 'column',
          }}
        >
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
                isOpen={candidate.id === openProviderId}
                onToggle={() =>
                  setOpenProviderId((current) =>
                    current === candidate.id ? undefined : candidate.id,
                  )
                }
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
            sx={{ mx: 0.75, px: 1, minHeight: ROW_HEIGHT, borderRadius: 1.5 }}
          >
            <Typography variant="body2" sx={{ fontSize: 12.5 }}>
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
            sx={{
              mx: 0.75,
              px: 1,
              minHeight: ROW_HEIGHT,
              borderRadius: 1.5,
              gap: 1,
            }}
          >
            <SettingsOutlinedIcon
              sx={{ fontSize: 15, color: 'text.secondary' }}
            />
            <Typography variant="body2" sx={{ fontSize: 12.5 }}>
              Manage providers
            </Typography>
          </MenuItem>
        </Box>
      </Popover>
    </>
  );
};
