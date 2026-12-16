import React from 'react';
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Typography,
} from '@mui/material';

/**
 * Asks before the chat runs something for the user that changes data: the
 * agents ask before they run such a statement, and so does a Run button of
 * the conversation.
 */
export const ChatRunConfirmDialog: React.FC<{
  open: boolean;
  /** What is about to run, shown as it is. */
  code: string;
  /** Where it runs: "on the connection Sales". */
  target?: string;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({ open, code, target, onConfirm, onCancel }) => (
  <Dialog open={open} onClose={onCancel} maxWidth="sm" fullWidth>
    <DialogTitle sx={{ fontSize: '1rem' }}>
      Run a statement that changes data?
    </DialogTitle>
    <DialogContent>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
        This statement changes data or the schema{target ? ` ${target}` : ''}.
        It runs as it is written here.
      </Typography>
      <Box
        component="pre"
        sx={{
          m: 0,
          p: 1,
          borderRadius: 1,
          bgcolor: 'background.default',
          fontSize: '0.75rem',
          maxHeight: 240,
          overflow: 'auto',
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
        }}
      >
        {code}
      </Box>
    </DialogContent>
    <DialogActions>
      <Button onClick={onCancel}>Cancel</Button>
      <Button onClick={onConfirm} color="warning" variant="contained">
        Run
      </Button>
    </DialogActions>
  </Dialog>
);
