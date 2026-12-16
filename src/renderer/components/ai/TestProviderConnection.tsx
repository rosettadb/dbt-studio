import React from 'react';
import { Button, CircularProgress, Chip } from '@mui/material';
import { Cable, CheckCircle, Error as ErrorIcon } from '@mui/icons-material';
import { toast } from 'react-toastify';
import { useTestTemporaryProvider } from '../../controllers/aiProviders.controller';
import type { NewAIProvider } from '../../controllers/aiProviders.controller';
import { findAiProviderUi, useAiProviderUis } from './providers/aiProviderUi';

interface TestProviderConnectionProps {
  providerType: string;
  apiKey?: string;
  baseUrl?: string;
  /**
   * What the kind's own part of the dialog (a sign-in) sends with the test.
   * A kind with such a part cannot be tested while this is undefined.
   */
  credentials?: Record<string, unknown>;
  onTestComplete?: (success: boolean, models?: any[]) => void;
  disabled?: boolean;
  size?: 'small' | 'medium' | 'large';
}

export const TestProviderConnection: React.FC<TestProviderConnectionProps> = ({
  providerType,
  apiKey,
  baseUrl,
  credentials: ownCredentials,
  onTestComplete,
  disabled = false,
  size = 'medium',
}) => {
  const kind = findAiProviderUi(useAiProviderUis(), providerType);
  const [lastResult, setLastResult] = React.useState<{
    success: boolean;
    error?: string;
    models?: any[];
  } | null>(null);

  const { mutate: testTemporaryProvider, isLoading } = useTestTemporaryProvider(
    {
      onSuccess: (result) => {
        setLastResult({
          success: result.success,
          error: result.error,
          models: result.models || [],
        });
        if (result.success) {
          toast.success(
            `Connection test successful! ${result.modelsAvailable ? `Found ${result.modelsAvailable} models` : ''}`,
          );
        } else {
          toast.error(`Connection test failed: ${result.error}`);
        }
        onTestComplete?.(result.success, result.models);
      },
      onError: (error) => {
        const errorMessage = error.message || 'Connection test failed';
        setLastResult({
          success: false,
          error: errorMessage,
        });
        toast.error(`Connection test failed: ${errorMessage}`);
        onTestComplete?.(false);
      },
    },
  );

  const testConnection = async () => {
    if (!providerType) return;

    // Create a temporary provider config for testing
    const config: NewAIProvider = {
      name: 'Test Provider',
      type: providerType,
      config: JSON.stringify({
        baseUrl: baseUrl || undefined,
      }),
      isActive: false,
    };

    const credentials: Record<string, any> = {};
    if (apiKey) {
      credentials.apiKey = apiKey;
    }
    Object.assign(credentials, ownCredentials);

    testTemporaryProvider({ config, credentials });
  };

  const canTest = () => {
    // A kind nobody added cannot be tested.
    if (!kind) return false;
    // A sign-in: once the kind's own part has something to test with.
    if (kind.FormSection) return ownCredentials !== undefined;
    return kind.apiKey?.required ? !!apiKey : true;
  };

  const getButtonIcon = () => {
    if (isLoading) {
      return <CircularProgress size={16} />;
    }
    if (lastResult?.success) {
      return <CheckCircle />;
    }
    if (lastResult?.success === false) {
      return <ErrorIcon />;
    }
    return <Cable />;
  };

  const getButtonColor = (): 'primary' | 'success' | 'error' => {
    if (lastResult?.success) {
      return 'success';
    }
    if (lastResult?.success === false) {
      return 'error';
    }
    return 'primary';
  };

  const getRequirementText = () =>
    kind?.testRequirement ?? 'Select provider type first';

  return (
    <div>
      <Button
        size={size}
        variant="outlined"
        color={getButtonColor()}
        onClick={testConnection}
        disabled={disabled || isLoading || !canTest()}
        startIcon={getButtonIcon()}
        sx={{ mb: 1 }}
      >
        {isLoading ? 'Testing...' : 'Test Connection'}
      </Button>

      {!canTest() && (
        <Chip
          label={getRequirementText()}
          size="small"
          variant="outlined"
          color="default"
        />
      )}

      {lastResult && (
        <Chip
          label={
            lastResult.success
              ? `✓ Connected (${lastResult.models?.length || 0} models)`
              : `✗ ${lastResult.error}`
          }
          size="small"
          color={lastResult.success ? 'success' : 'error'}
          sx={{ ml: 1 }}
        />
      )}
    </div>
  );
};
