/**
 * Publishes the connection's last site build to Rosetta Cloud and shows the
 * published site's link and whether it is public. Mount it to open it, so
 * every opening starts fresh.
 */
import React, { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  LinearProgress,
  TextField,
  Typography,
} from '@mui/material';
import { useApiKey } from '../../../extensionApi/studio/controllers';
import { copyText } from '../../../extensionApi/studio/clipboard';
import {
  useGetPublishedSite,
  usePublishStaticSite,
} from './staticSite.controller';
import { StaticSiteService } from './staticSite.service';
import type { PublishedSite } from '../shared/staticSite';

// The rule of Rosetta Cloud for a site's name in the URL.
const VALID_NAME = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

// Electron puts "Error invoking remote method '...': Error: " in front.
const errorText = (error: Error) =>
  error.message.replace(
    /^Error invoking remote method '[^']*': (Error: )?/,
    '',
  );

const statusOf = (site: PublishedSite) => {
  if (site.blocked) return 'Blocked';
  return site.visibility === 'PUBLIC' ? 'Public' : 'Private';
};

interface StaticSitePublishDialogProps {
  connectionId: string;
  lastBuildAt?: string;
  onClose: () => void;
}

export const StaticSitePublishDialog: React.FC<
  StaticSitePublishDialogProps
> = ({ connectionId, lastBuildAt, onClose }) => {
  const { data: apiKey, isLoading: apiKeyLoading } = useApiKey();
  const signedIn = Boolean(apiKey);
  const published = useGetPublishedSite(connectionId, signedIn);
  const publish = usePublishStaticSite();
  const [name, setName] = useState('');
  const [copied, setCopied] = useState(false);

  const site = publish.data ?? published.data ?? null;
  const loading = apiKeyLoading || (signedIn && published.isLoading);
  const nameOk = VALID_NAME.test(name);
  const error = publish.error ?? published.error;
  const canPublish =
    !loading &&
    !published.error &&
    !publish.isLoading &&
    (site !== null || nameOk);

  const close = () => {
    if (!publish.isLoading) onClose();
  };

  const renderBody = () => {
    if (loading) return <LinearProgress />;
    if (!signedIn) {
      return (
        <Alert severity="info">
          Connect Studio to Rosetta Cloud first: Settings → Rosetta Cloud.
        </Alert>
      );
    }
    return (
      <>
        {publish.isSuccess && (
          <Alert severity="success">The site is published.</Alert>
        )}
        {site && (
          <Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Typography fontWeight={600}>{site.name}</Typography>
              <Chip
                size="small"
                variant="outlined"
                label={statusOf(site)}
                color={site.blocked ? 'error' : 'default'}
              />
            </Box>
            <Typography
              variant="body2"
              color="text.secondary"
              sx={{ wordBreak: 'break-all' }}
            >
              {site.url}
            </Typography>
          </Box>
        )}
        {site && !publish.isSuccess && (
          <Typography variant="body2" color="text.secondary">
            Publishing again replaces its content with the last build
            {lastBuildAt ? ` (${new Date(lastBuildAt).toLocaleString()})` : ''}.
            It stays {site.visibility === 'PUBLIC' ? 'public' : 'private'}.
          </Typography>
        )}
        {!site && !published.error && (
          <>
            <TextField
              fullWidth
              size="small"
              label="Site name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              disabled={publish.isLoading}
              error={name !== '' && !nameOk}
              helperText="Part of the link: lower-case letters, digits and -"
            />
            <Alert severity="warning">
              The site will be public: anyone with the link can open it and see
              the data in its pages.
            </Alert>
          </>
        )}
        {publish.isLoading && <LinearProgress />}
        {error && !publish.isLoading && (
          <Alert severity="error">{errorText(error)}</Alert>
        )}
      </>
    );
  };

  return (
    <Dialog open onClose={close} maxWidth="sm" fullWidth>
      <DialogTitle>Publish site</DialogTitle>
      <DialogContent>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 1 }}>
          {renderBody()}
        </Box>
      </DialogContent>
      <DialogActions>
        {site && (
          <>
            <Button onClick={() => setCopied(copyText(site.url))}>
              {copied ? 'Copied' : 'Copy link'}
            </Button>
            <Button onClick={() => StaticSiteService.openPublished(site.url)}>
              Open
            </Button>
          </>
        )}
        <Button onClick={close} disabled={publish.isLoading}>
          Close
        </Button>
        {signedIn && !publish.isSuccess && (
          <Button
            variant="contained"
            disabled={!canPublish}
            onClick={() =>
              publish.mutate({ connectionId, name: site ? undefined : name })
            }
          >
            {site ? 'Publish again' : 'Publish'}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
};
