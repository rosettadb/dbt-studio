import React from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Collapse,
  Divider,
  IconButton,
  Switch,
  Tooltip,
  Typography,
} from '@mui/material';
import {
  ContentCopy,
  DeleteOutline,
  ExpandLess,
  ExpandMore,
  PrivacyTipOutlined,
  Refresh,
  RestartAlt,
  VisibilityOutlined,
} from '@mui/icons-material';
import { toast } from 'react-toastify';
import type {
  TelemetryAuditEntry,
  TelemetryOverrideReason,
  TelemetryState,
} from '../../../types/telemetry';
import { telemetryRendererService } from '../../services/telemetry.service';
import {
  SettingsRow,
  SettingsSection,
  SettingsStack,
  SettingsStatus,
} from './SettingsLayout';

const overrideMessageOf = (reason: TelemetryOverrideReason): string | null => {
  if (reason === 'env_var') {
    return 'Telemetry is disabled by an environment variable (DO_NOT_TRACK=1 or ROSETTA_TELEMETRY_DISABLED=1).';
  }
  if (reason === 'enterprise_policy') {
    return 'Telemetry settings are managed by a machine-wide enterprise policy.json file.';
  }
  if (reason === 'development') {
    return 'Telemetry is disabled in development mode (set ROSETTA_TELEMETRY_DEBUG=true to test locally).';
  }
  if (reason === 'test_or_ci') {
    return 'Telemetry is automatically disabled in CI and test environments.';
  }
  return null;
};

const endpointDescriptionOf = (state: TelemetryState | null): string => {
  if (state?.isDebugDryRun) {
    return 'Debug dry-run active: payloads are written only to the local audit log.';
  }
  if (state?.isCustomEndpoint) {
    return 'Configured via OTEL_EXPORTER_OTLP_ENDPOINT or enterprise policy.json.';
  }
  return 'Raw IP addresses are stripped at the edge; at most a 2-letter ISO country code is kept.';
};

export const TelemetrySettings: React.FC = () => {
  const [state, setState] = React.useState<TelemetryState | null>(null);
  const [auditEntries, setAuditEntries] = React.useState<TelemetryAuditEntry[]>(
    [],
  );
  const [showAudit, setShowAudit] = React.useState(false);
  const [expandedId, setExpandedId] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const loadState = React.useCallback(async () => {
    try {
      const next = await telemetryRendererService.getState();
      setState(next);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Failed to load telemetry settings',
      );
    }
  }, []);

  const loadAudit = React.useCallback(async () => {
    try {
      const entries = await telemetryRendererService.getAuditLog(200);
      setAuditEntries(entries);
    } catch {
      setAuditEntries([]);
    }
  }, []);

  React.useEffect(() => {
    loadState();
  }, [loadState]);

  React.useEffect(() => {
    if (showAudit) {
      loadAudit();
    }
  }, [showAudit, loadAudit]);

  const updateConsent = async (patch: {
    usageEnabled?: boolean;
    crashEnabled?: boolean;
  }) => {
    setBusy(true);
    try {
      const next = await telemetryRendererService.setConsent({
        ...patch,
        consentPrompted: true,
      });
      setState(next);
      toast.success('Telemetry preferences saved');
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Failed to save telemetry preferences',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRotateId = async () => {
    setBusy(true);
    try {
      const next = await telemetryRendererService.rotateInstallationId();
      setState(next);
      toast.success('Generated a new anonymous installation ID');
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Failed to rotate installation ID',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleClearData = async () => {
    setBusy(true);
    try {
      const next = await telemetryRendererService.clearLocalData();
      setState(next);
      setAuditEntries([]);
      toast.success('Cleared local telemetry queue and audit log');
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Failed to clear local telemetry data',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCopyJson = async (payload: unknown) => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      toast.success('Copied JSON payload');
    } catch {
      toast.error('Failed to copy payload');
    }
  };

  const overrideMessage = state
    ? overrideMessageOf(state.overrideReason)
    : null;

  return (
    <SettingsStack>
      {overrideMessage && (
        <Alert severity="info" data-testid="telemetry-override-alert">
          {overrideMessage}
        </Alert>
      )}

      <SettingsSection
        title="Telemetry Preferences"
        icon={<PrivacyTipOutlined fontSize="small" />}
        description="Strict opt-in, lightweight JSON telemetry. Changes take effect immediately without restarting."
      >
        <SettingsRow
          label="Anonymous Usage Analytics"
          description="App launches, version updates, OS/arch/distribution, startup timing, setup completion, and managed runtime install outcomes."
        >
          <SettingsStatus
            tone={state?.effectiveUsageEnabled ? 'success' : 'neutral'}
          >
            {state?.effectiveUsageEnabled ? 'Enabled' : 'Off'}
          </SettingsStatus>
          <Switch
            size="small"
            checked={Boolean(state?.effectiveUsageEnabled)}
            disabled={!state || state.usageLocked || busy}
            inputProps={{ 'aria-label': 'Anonymous Usage Analytics' }}
            data-testid="settings-telemetry-usage-switch"
            onChange={(_e, checked) => updateConsent({ usageEnabled: checked })}
          />
        </SettingsRow>

        <SettingsRow
          label="Crash & Error Diagnostics"
          description="Scrubbed IPC handler failures, uncaught exceptions, renderer/child process crashes, and React error boundaries."
        >
          <SettingsStatus
            tone={state?.effectiveCrashEnabled ? 'success' : 'neutral'}
          >
            {state?.effectiveCrashEnabled ? 'Enabled' : 'Off'}
          </SettingsStatus>
          <Switch
            size="small"
            checked={Boolean(state?.effectiveCrashEnabled)}
            disabled={!state || state.crashLocked || busy}
            inputProps={{ 'aria-label': 'Crash & Error Diagnostics' }}
            data-testid="settings-telemetry-crash-switch"
            onChange={(_e, checked) => updateConsent({ crashEnabled: checked })}
          />
        </SettingsRow>

        <SettingsRow
          label="Telemetry Endpoint"
          description={endpointDescriptionOf(state)}
        >
          <Typography
            variant="caption"
            sx={{ fontFamily: 'monospace', color: 'text.secondary' }}
            data-testid="telemetry-endpoint-label"
          >
            {state?.endpoint || '—'}
          </Typography>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection
        title="What Is Never Collected"
        description="Hard privacy boundaries enforced by strict allowlisted schemas and automated scrubbing."
      >
        <Box
          sx={{
            px: 2,
            py: 1.5,
            display: 'flex',
            flexDirection: 'column',
            gap: 0.75,
          }}
        >
          <Typography variant="body2" color="text.secondary">
            • Never SQL queries, dbt model SQL/Jinja, YAML files, or query
            result rows.
          </Typography>
          <Typography variant="body2" color="text.secondary">
            • Never database hostnames, connection strings, credentials, API
            keys, or keystore secrets.
          </Typography>
          <Typography variant="body2" color="text.secondary">
            • Never local file paths, project names, git URLs, AI prompts, or
            model outputs.
          </Typography>
          <Typography variant="body2" color="text.secondary">
            • Never OS hostnames, OS usernames, emails, Rosetta Cloud accounts,
            or raw IP addresses.
          </Typography>
        </Box>
      </SettingsSection>

      <SettingsSection
        title="Anonymous Identity & Local Data"
        description="Your installation ID is a random UUID never linked to your Rosetta Cloud account."
      >
        <SettingsRow
          label="Anonymous Installation ID"
          description={
            state?.installationId ? state.installationId : 'Loading...'
          }
        >
          <Button
            size="small"
            variant="outlined"
            startIcon={<RestartAlt fontSize="small" />}
            disabled={!state || busy}
            data-testid="telemetry-rotate-id-btn"
            onClick={handleRotateId}
          >
            Reset ID
          </Button>
        </SettingsRow>

        <SettingsRow
          label="Local Queue & Audit Log"
          description={`Offline queue currently holds ${state?.queuedCount ?? 0} pending record(s).`}
        >
          <Button
            size="small"
            variant="outlined"
            color="warning"
            startIcon={<DeleteOutline fontSize="small" />}
            disabled={!state || busy}
            data-testid="telemetry-clear-data-btn"
            onClick={handleClearData}
          >
            Clear Local Data
          </Button>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection
        title="Telemetry Audit Log"
        icon={<VisibilityOutlined fontSize="small" />}
        description="Inspect the exact last 200 telemetry JSON batches sent from this machine."
        action={
          <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
            {showAudit && (
              <Tooltip title="Refresh audit log">
                <IconButton
                  size="small"
                  aria-label="Refresh audit log"
                  onClick={loadAudit}
                >
                  <Refresh fontSize="small" />
                </IconButton>
              </Tooltip>
            )}
            <Button
              size="small"
              variant="outlined"
              data-testid="telemetry-toggle-audit-btn"
              endIcon={showAudit ? <ExpandLess /> : <ExpandMore />}
              onClick={() => setShowAudit((open) => !open)}
            >
              {showAudit ? 'Hide Log' : 'View Telemetry Log'}
            </Button>
          </Box>
        }
      >
        <Collapse in={showAudit}>
          <Box sx={{ px: 2, py: 1.5 }} data-testid="telemetry-audit-log">
            {auditEntries.length === 0 ? (
              <Typography variant="body2" color="text.secondary">
                No telemetry payloads have been sent from this machine.
              </Typography>
            ) : (
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                {auditEntries.map((entry) => {
                  const isExpanded = expandedId === entry.id;
                  return (
                    <Box
                      key={entry.id}
                      sx={{
                        border: '1px solid',
                        borderColor: 'divider',
                        borderRadius: 1,
                        p: 1.25,
                      }}
                    >
                      <Box
                        sx={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 1,
                          flexWrap: 'wrap',
                        }}
                      >
                        <Chip
                          size="small"
                          label={entry.category}
                          color={
                            entry.category === 'crash' ? 'error' : 'default'
                          }
                          variant="outlined"
                        />
                        <Chip
                          size="small"
                          label={
                            entry.status === 'dry_run' ? 'dry-run' : 'sent'
                          }
                          color={
                            entry.status === 'dry_run' ? 'warning' : 'success'
                          }
                          variant="outlined"
                        />
                        <Typography variant="body2" sx={{ fontWeight: 500 }}>
                          {entry.eventNames.join(', ') || entry.category}
                        </Typography>
                        <Typography
                          variant="caption"
                          color="text.secondary"
                          sx={{ ml: 'auto' }}
                        >
                          {new Date(entry.timestamp).toLocaleString()}
                        </Typography>
                        <Tooltip title="Copy JSON">
                          <IconButton
                            size="small"
                            aria-label="Copy telemetry payload JSON"
                            onClick={() => handleCopyJson(entry.payload)}
                          >
                            <ContentCopy fontSize="inherit" />
                          </IconButton>
                        </Tooltip>
                        <IconButton
                          size="small"
                          aria-label="Toggle payload JSON"
                          onClick={() =>
                            setExpandedId(isExpanded ? null : entry.id)
                          }
                        >
                          {isExpanded ? (
                            <ExpandLess fontSize="small" />
                          ) : (
                            <ExpandMore fontSize="small" />
                          )}
                        </IconButton>
                      </Box>
                      <Collapse in={isExpanded}>
                        <Divider sx={{ my: 1 }} />
                        <Box
                          component="pre"
                          sx={{
                            m: 0,
                            p: 1,
                            borderRadius: 1,
                            bgcolor: 'action.hover',
                            fontSize: 11,
                            overflowX: 'auto',
                            maxHeight: 280,
                          }}
                        >
                          {JSON.stringify(entry.payload, null, 2)}
                        </Box>
                      </Collapse>
                    </Box>
                  );
                })}
              </Box>
            )}
          </Box>
        </Collapse>
      </SettingsSection>
    </SettingsStack>
  );
};
