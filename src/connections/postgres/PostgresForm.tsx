import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Box,
  Button,
  IconButton,
  InputAdornment,
  TextField,
  useTheme,
  CircularProgress,
  MenuItem,
  FormControlLabel,
  Checkbox,
} from '@mui/material';
import { FolderOpen, Visibility, VisibilityOff } from '@mui/icons-material';
import { toast } from 'react-toastify';
import { ConnectionModel, PostgresConnection } from '../../types/backend';
import {
  PG_SSL_MODES,
  resolvePgSslMode,
  type PgSslMode,
} from './postgres.shared';
import connectionIcons from '../../../assets/connectionIcons';
import {
  useConfigureConnection,
  useTestConnection,
  useFilePicker,
  useUpdateConnection,
  useGetConnections,
} from '../../renderer/controllers';
import ConnectionHeader from '../../renderer/components/connections/connection-header';
import useSecureStorage from '../../renderer/hooks/useSecureStorage';
import { useConnectionNameValidation } from '../../renderer/utils/connectionValidation';

type Props = {
  onCancel: () => void;
  connection?: ConnectionModel;
  projectId?: string;
  duplicateFrom?: ConnectionModel;
  suggestedName?: string;
};

export const Postgres: React.FC<Props> = ({
  onCancel,
  connection,
  projectId,
  duplicateFrom,
  suggestedName,
}) => {
  const theme = useTheme();
  const navigate = useNavigate();
  const {
    getDatabaseUsername,
    getDatabasePassword,
    setDatabaseUsername,
    setDatabasePassword,
    setConnectionField,
  } = useSecureStorage();

  const existingConnection = React.useMemo(
    () => connection?.connection as PostgresConnection,
    [connection],
  );

  const duplicateConnection = React.useMemo(
    () => duplicateFrom?.connection as PostgresConnection,
    [duplicateFrom],
  );

  const [formState, setFormState] = React.useState<PostgresConnection>({
    type: existingConnection?.type ?? duplicateConnection?.type ?? 'postgres',
    name: existingConnection?.name ?? suggestedName ?? '',
    host: existingConnection?.host ?? duplicateConnection?.host ?? '',
    port: existingConnection?.port ?? duplicateConnection?.port ?? 5432,
    database:
      existingConnection?.database ?? duplicateConnection?.database ?? '',
    schema:
      existingConnection?.schema ?? duplicateConnection?.schema ?? 'public',
    username: '',
    password: '',
    ssl: existingConnection?.ssl ?? duplicateConnection?.ssl ?? false,
    sslMode: resolvePgSslMode(existingConnection ?? duplicateConnection ?? {}),
    sslRootCert:
      existingConnection?.sslRootCert ?? duplicateConnection?.sslRootCert,
  });
  const sslMode = resolvePgSslMode(formState);
  const { mutate: getFiles } = useFilePicker();

  const [showPassword, setShowPassword] = React.useState(false);
  const [connectionStatus, setConnectionStatus] = React.useState<
    'idle' | 'success' | 'failed'
  >('idle');
  const [nameTouched, setNameTouched] = React.useState(false);

  // Get existing connections for validation
  const { data: existingConnections = [] } = useGetConnections();
  const { validateName } = useConnectionNameValidation(
    existingConnections,
    connection?.id,
  );
  const nameValidation = validateName(formState.name);

  const { mutate: updateConnection, isLoading: isUpdating } =
    useUpdateConnection({
      onSuccess: () => {
        toast.success('PostgreSQL connection updated successfully!');
        if (projectId) {
          navigate('/app');
          return;
        }
        navigate('/app/connections');
      },
      onError: (error) => {
        toast.error(`Update failed: ${error}`);
      },
    });

  const { mutate: configureConnection, isLoading: isConfiguring } =
    useConfigureConnection({
      onSuccess: () => {
        toast.success('PostgreSQL connection created successfully!');
        if (projectId) {
          navigate('/app');
          return;
        }
        navigate('/app/connections');
      },
      onError: (error) => {
        toast.error(`Configuration failed: ${error}`);
      },
    });
  const { mutate: testConnection, isLoading: isTesting } = useTestConnection({
    onSuccess: (success) => {
      if (success) {
        toast.success('Connection test successful!');
        setConnectionStatus('success');
        return;
      }
      toast.error('Connection test failed');
      setConnectionStatus('failed');
    },
    onError: (error) => {
      toast.error(`Test failed: ${error.message}`);
      setConnectionStatus('failed');
    },
  });

  React.useEffect(() => {
    let isMounted = true;
    const fetchCredentials = async () => {
      const sourceConnection = existingConnection || duplicateConnection;
      if (sourceConnection) {
        try {
          const storedUsername = await getDatabaseUsername(
            sourceConnection.name,
          );
          const storedPassword = await getDatabasePassword(
            sourceConnection.name,
          );
          if (isMounted) {
            setFormState((prev) => ({
              ...prev,
              username: storedUsername || '',
              password: storedPassword || '',
            }));
          }
        } catch (error) {
          if (isMounted) {
            setFormState((prev) => ({
              ...prev,
              username: '',
              password: '',
            }));
          }
        }
      }
    };
    if (existingConnection || duplicateConnection) {
      fetchCredentials();
    }
    return () => {
      isMounted = false;
    };
  }, [
    existingConnection,
    duplicateConnection,
    getDatabaseUsername,
    getDatabasePassword,
  ]);

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) => {
    const { name, value, type } = e.target as HTMLInputElement;
    const { checked } = e.target as HTMLInputElement;

    let finalValue: string | number | boolean = value;

    if (type === 'checkbox') {
      finalValue = checked;
    } else if (name === 'port') {
      finalValue = Number(value);
    }

    // Update form state
    setFormState((prev) => ({
      ...prev,
      [name]: finalValue,
    }));

    setConnectionStatus('idle');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // Validate connection name before submission
    if (!nameValidation.isValid) {
      toast.error(nameValidation.message || 'Invalid connection name');
      setNameTouched(true);
      return;
    }

    await setDatabaseUsername(formState.username, formState.name);
    await setDatabasePassword(formState.password, formState.name);
    await setConnectionField('host', formState.host, formState.name);
    await setConnectionField('port', String(formState.port), formState.name);
    await setConnectionField('dbname', formState.database, formState.name);
    await setConnectionField('schema', formState.schema, formState.name);

    if (connection) {
      updateConnection({
        connection: {
          id: connection.id,
          connection: formState,
        },
      });
      return;
    }
    configureConnection({
      projectId,
      connection: formState,
    });
  };

  const handleSslModeChange = (mode: PgSslMode) => {
    setFormState((prev) => ({
      ...prev,
      sslMode: mode,
      ssl: mode !== 'disable',
      sslRejectUnauthorized: undefined,
    }));
    setConnectionStatus('idle');
  };

  const handleRootCertBrowse = () => {
    getFiles(
      { properties: ['openFile'] },
      {
        onSuccess: (filePaths) => {
          if (filePaths?.[0]) {
            setFormState((prev) => ({ ...prev, sslRootCert: filePaths[0] }));
            setConnectionStatus('idle');
          }
        },
        onError: () => {
          toast.error('Failed to select certificate file');
        },
      },
    );
  };

  const handleTest = () => {
    setConnectionStatus('idle');
    testConnection(formState);
  };

  // Helper function to get indicator color based on connection status
  const getIndicatorColor = () => {
    switch (connectionStatus) {
      case 'success':
        return theme.palette.success.main;
      case 'failed':
        return theme.palette.error.main;
      default:
        return '#9e9e9e'; // silver/grey for idle state
    }
  };

  // Replace any nested ternary with a function
  const getButtonStartIcon = () => {
    if (isTesting) {
      return <CircularProgress size={20} color="inherit" sx={{ mr: 1 }} />;
    }
    return null;
  };

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        width: '100%',
        p: 3,
      }}
    >
      <ConnectionHeader
        title="No name"
        imageSource={connectionIcons.images.postgres}
        onClose={onCancel}
        onSave={handleSubmit}
        isLoading={isUpdating || isConfiguring}
      />
      <Box
        component="form"
        onSubmit={handleSubmit}
        sx={{
          width: '100%',
          maxWidth: '500px', // Changed from 800px to 500px
          mx: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 2,
        }}
      >
        <TextField
          label="Connection Name"
          name="name"
          value={formState.name}
          onChange={handleChange}
          onBlur={() => setNameTouched(true)}
          fullWidth
          margin="normal"
          required
          error={nameTouched && !nameValidation.isValid}
          helperText={
            nameTouched && !nameValidation.isValid
              ? nameValidation.message
              : 'Enter a unique name for this connection'
          }
        />

        <TextField
          label="Host"
          name="host"
          value={formState?.host}
          onChange={handleChange}
          fullWidth
          required
        />

        <TextField
          label="Port"
          name="port"
          type="number"
          value={formState?.port}
          onChange={handleChange}
          fullWidth
          required
        />

        <TextField
          label="Database"
          name="database"
          value={formState.database}
          onChange={handleChange}
          fullWidth
          required
        />

        <TextField
          label="Schema"
          name="schema"
          value={formState.schema}
          onChange={handleChange}
          fullWidth
          required
        />

        <TextField
          label="Username"
          name="username"
          value={formState.username}
          onChange={handleChange}
          fullWidth
        />

        <TextField
          label="Password"
          name="password"
          type={showPassword ? 'text' : 'password'}
          value={formState.password}
          onChange={handleChange}
          fullWidth
          slotProps={{
            input: {
              endAdornment: (
                <InputAdornment position="end">
                  <IconButton
                    onClick={() => setShowPassword(!showPassword)}
                    onMouseDown={(e) => e.preventDefault()}
                    edge="end"
                  >
                    {showPassword ? <VisibilityOff /> : <Visibility />}
                  </IconButton>
                </InputAdornment>
              ),
            },
          }}
        />

        <FormControlLabel
          control={
            <Checkbox
              name="ssl"
              checked={sslMode !== 'disable'}
              onChange={(e) =>
                handleSslModeChange(e.target.checked ? 'require' : 'disable')
              }
            />
          }
          label="Enable SSL/TLS (Recommended for production)"
        />

        {sslMode !== 'disable' && (
          <TextField
            select
            label="SSL mode"
            name="sslMode"
            value={sslMode}
            onChange={(e) => handleSslModeChange(e.target.value as PgSslMode)}
            fullWidth
          >
            {PG_SSL_MODES.map((mode) => (
              <MenuItem key={mode} value={mode}>
                {mode}
              </MenuItem>
            ))}
          </TextField>
        )}

        {sslMode !== 'disable' && sslMode !== 'require' && (
          <TextField
            label="Root certificate"
            name="sslRootCert"
            value={formState.sslRootCert || ''}
            onChange={handleChange}
            fullWidth
            placeholder="/path/to/root.crt"
            slotProps={{
              input: {
                endAdornment: (
                  <InputAdornment position="end">
                    <IconButton
                      onClick={handleRootCertBrowse}
                      edge="end"
                      title="Browse for certificate file"
                    >
                      <FolderOpen />
                    </IconButton>
                  </InputAdornment>
                ),
              },
            }}
          />
        )}

        <Box
          sx={{
            mt: 3,
            display: 'flex',
            justifyContent: 'flex-start',
          }}
        >
          <Button
            type="button"
            variant="contained"
            color="primary"
            onClick={handleTest}
            disabled={isTesting}
            sx={{
              mr: 2,
              position: 'relative',
              paddingRight: '32px', // Add extra padding on right to accommodate the indicator
              minWidth: '150px', // Ensure button doesn't change size during loading
            }}
            startIcon={getButtonStartIcon()}
          >
            {isTesting ? 'Testing...' : 'Test Connection'}
            <Box
              sx={{
                position: 'absolute',
                right: 10,
                top: '50%',
                transform: 'translateY(-50%)',
                width: 12,
                height: 12,
                borderRadius: '50%',
                backgroundColor: getIndicatorColor(),
                border: `1px solid ${theme.palette.primary.contrastText}`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            />
          </Button>
        </Box>
      </Box>
    </Box>
  );
};
