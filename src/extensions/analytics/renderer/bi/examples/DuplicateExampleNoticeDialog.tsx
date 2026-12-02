import React from 'react';
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Stack,
  Typography,
} from '@mui/material';
import { Close, InfoOutlined, TableChart } from '@mui/icons-material';

export interface DuplicateExampleNoticeDialogProps {
  open: boolean;
  exampleTitle: string;
  isSubmitting?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

/**
 * Confirmation dialog shown before duplicating a read-only example dashboard,
 * explaining that the copied queries must be updated to use the user's own
 * connection tables.
 */
export const DuplicateExampleNoticeDialog: React.FC<
  DuplicateExampleNoticeDialogProps
> = ({ open, exampleTitle, isSubmitting = false, onCancel, onConfirm }) => (
  <Dialog
    open={open}
    onClose={isSubmitting ? undefined : onCancel}
    maxWidth="sm"
    fullWidth
    data-testid="duplicate-example-notice-dialog"
    PaperProps={{
      sx: {
        maxWidth: 480,
        borderRadius: 2,
        border: 1,
        borderColor: 'divider',
        bgcolor: 'background.paper',
        backgroundImage: 'none',
        overflow: 'hidden',
      },
    }}
  >
    <DialogTitle sx={{ px: 3, pt: 2.5, pb: 1.5 }}>
      <Stack direction="row" spacing={1.5} alignItems="center">
        <Box
          sx={{
            width: 36,
            height: 36,
            flex: '0 0 auto',
            display: 'grid',
            placeItems: 'center',
            borderRadius: 1.5,
            color: 'primary.main',
            bgcolor: 'action.hover',
          }}
        >
          <InfoOutlined sx={{ fontSize: 20 }} />
        </Box>
        <Typography
          variant="subtitle1"
          component="div"
          fontWeight={600}
          sx={{ flex: 1, lineHeight: 1.3 }}
        >
          Duplicate example dashboard?
        </Typography>
        <IconButton
          aria-label="Close"
          size="small"
          onClick={onCancel}
          disabled={isSubmitting}
          sx={{ color: 'text.secondary' }}
        >
          <Close sx={{ fontSize: 18 }} />
        </IconButton>
      </Stack>
    </DialogTitle>

    <DialogContent sx={{ px: 3, pt: '4px !important', pb: 2.5 }}>
      <Typography variant="body2" sx={{ mb: 1.25, lineHeight: 1.55 }}>
        You are about to copy <strong>{exampleTitle}</strong> into your pages.
      </Typography>
      <Typography
        variant="body2"
        color="text.secondary"
        sx={{ mb: 2, lineHeight: 1.55 }}
      >
        Example dashboards run on built-in sample data. The duplicated page will
        run against your selected connection, so its SQL queries will fail until
        you update them to reference your own tables and columns.
      </Typography>
      <Stack
        direction="row"
        spacing={1.25}
        alignItems="flex-start"
        sx={{
          px: 1.75,
          py: 1.25,
          borderRadius: 1.5,
          bgcolor: 'action.hover',
          border: 1,
          borderColor: 'divider',
        }}
      >
        <TableChart
          sx={{
            fontSize: 16,
            color: 'text.secondary',
            mt: 0.25,
            flexShrink: 0,
          }}
        />
        <Typography
          variant="body2"
          color="text.secondary"
          sx={{ lineHeight: 1.5 }}
        >
          Use the <strong>Data</strong> tab in the left sidebar to browse your
          connection&apos;s tables, or drag tables directly into the SQL blocks.
        </Typography>
      </Stack>
    </DialogContent>

    <DialogActions
      sx={{
        px: 3,
        py: 1.5,
        borderTop: 1,
        borderColor: 'divider',
      }}
    >
      <Button size="small" onClick={onCancel} disabled={isSubmitting}>
        Cancel
      </Button>
      <Button
        variant="contained"
        size="small"
        onClick={onConfirm}
        disabled={isSubmitting}
        autoFocus
      >
        {isSubmitting ? 'Duplicating…' : 'Duplicate'}
      </Button>
    </DialogActions>
  </Dialog>
);
