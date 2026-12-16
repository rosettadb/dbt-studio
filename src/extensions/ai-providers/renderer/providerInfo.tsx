import React from 'react';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  IconButton,
  List,
  ListItem,
  ListItemText,
  Tooltip,
  Typography,
} from '@mui/material';
import { ContentCopy, ExpandMore } from '@mui/icons-material';
import { toast } from 'react-toastify';

/** Under the fields of an Ollama provider. */
export const OllamaInfo: React.FC = () => (
  <Alert severity="info">
    Use a local Ollama server, a self-hosted remote server, or
    https://ollama.com/api. API keys are optional for self-hosted servers and
    required for ollama.com. Install local Ollama from{' '}
    <a
      href="https://ollama.com"
      target="_blank"
      rel="noopener noreferrer"
      style={{ color: 'inherit' }}
    >
      ollama.com
    </a>
  </Alert>
);

/** Under the fields of an LM Studio provider. */
export const LmStudioInfo: React.FC = () => (
  <Alert severity="info">
    LM Studio runs a local OpenAI-compatible server. Start it from the{' '}
    <strong>Local Server</strong> tab in LM Studio (default port 1234). For
    cloud-hosted LM model deployments, set the remote Base URL and add an API
    key.{' '}
    <a
      href="https://lmstudio.ai/docs/basics/server"
      target="_blank"
      rel="noopener noreferrer"
      style={{ color: 'inherit' }}
    >
      LM Studio docs
    </a>
  </Alert>
);

const COMPATIBLE_ENDPOINTS = [
  { name: 'OpenRouter', url: 'https://openrouter.ai/api/v1' },
  { name: 'NVIDIA NIM', url: 'https://integrate.api.nvidia.com/v1' },
  { name: 'DeepSeek', url: 'https://api.deepseek.com' },
  // Note: some clients auto-append /openai/v1. Avoid double-appending to prevent 404s.
  { name: 'Groq', url: 'https://api.groq.com/openai/v1' },
  { name: 'Together AI', url: 'https://api.together.ai/v1' },
  { name: 'Clarifai', url: 'https://api.clarifai.com/v2/ext/openai/v1' },
  { name: 'NEAR AI Cloud', url: 'https://cloud-api.near.ai/v1' },
  {
    name: 'Heroku (Custom App)',
    url: 'https://<YOUR_APP_NAME>.herokuapp.com/v1',
  },
];

/** Under the fields of an OpenAI-compatible provider: known addresses. */
export const OpenAiCompatibleInfo: React.FC = () => (
  <Box>
    <Alert severity="info" sx={{ mb: 2 }}>
      Connect to any server that implements the OpenAI Chat Completions API —
      local inference servers, cloud proxies, or custom deployments.
    </Alert>
    <Accordion variant="outlined" elevation={0}>
      <AccordionSummary expandIcon={<ExpandMore />}>
        <Typography variant="body2" fontWeight="medium">
          Popular Compatible API Endpoints
        </Typography>
      </AccordionSummary>
      <AccordionDetails sx={{ p: 0 }}>
        <List dense>
          {COMPATIBLE_ENDPOINTS.map((endpoint) => (
            <ListItem
              key={endpoint.name}
              secondaryAction={
                <Tooltip title="Copy URL">
                  <IconButton
                    edge="end"
                    size="small"
                    onClick={() => {
                      navigator.clipboard.writeText(endpoint.url);
                      toast.success(`${endpoint.name} URL copied!`);
                    }}
                  >
                    <ContentCopy fontSize="small" />
                  </IconButton>
                </Tooltip>
              }
            >
              <ListItemText
                primary={endpoint.name}
                secondary={endpoint.url}
                primaryTypographyProps={{
                  variant: 'body2',
                  fontWeight: 'medium',
                }}
                secondaryTypographyProps={{
                  variant: 'caption',
                  sx: { fontFamily: 'monospace' },
                }}
              />
            </ListItem>
          ))}
        </List>
      </AccordionDetails>
    </Accordion>
  </Box>
);
