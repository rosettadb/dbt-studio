import React from 'react';
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Typography,
} from '@mui/material';
import { InfoOutlined } from '@mui/icons-material';

export interface DuplicateExampleNoticeDialogProps {
  open: boolean;
  exampleTitle: string;
  pageTitle: string;
  onClose: () => void;
}

/**
 * Shown right after duplicating a read-only example dashboard to explain why
 * its queries won't run until pointed at the user's own connection tables.
 */
export const DuplicateExampleNoticeDialog: React.FC<
  DuplicateExampleNoticeDialogProps
> = ({ open, exampleTitle, pageTitle, onClose }) => (
  <Dialog
    open={open}
    onClose={onClose}
    maxWidth="sm"
    fullWidth
    data-testid="duplicate-example-notice-dialog"
  >
    <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
      <InfoOutlined color="info" />
      Connect queries to your data source
    </DialogTitle>
    <DialogContent>
      <Typography variant="body2" sx={{ mb: 1.5 }}>
        <strong>{pageTitle}</strong> was copied from the{' '}
        <strong>{exampleTitle}</strong> example.
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Example dashboards run on built-in sample data. Your duplicated page
        runs against your selected connection, so the SQL queries will fail
        until you update them to reference your own tables and columns.
      </Typography>
      <Alert severity="info" variant="outlined">
        Use the <strong>Data</strong> tab in the left sidebar to browse your
        connection&apos;s tables, or drag tables directly into the SQL blocks.
      </Alert>
    </DialogContent>
    <DialogActions sx={{ px: 3, pb: 2 }}>
      <Button variant="contained" onClick={onClose} autoFocus>
        Got it
      </Button>
    </DialogActions>
  </Dialog>
);
