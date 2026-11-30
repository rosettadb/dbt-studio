/**
 * Asked before an example is copied into the user's pages: the copy runs its
 * SQL on the user's connection, where the example's sample tables are not,
 * so its queries fail until the user changes them (issue #677). Built on
 * Studio's shared Modal, like the other dialogs.
 */
import React from 'react';
import { Alert, Box, Button, Typography } from '@mui/material';
import { ContentCopy } from '@mui/icons-material';
import { Modal } from '../../../../../extensionApi/studio/modal';
import type { ExamplePage } from './types';

interface DuplicateExampleDialogProps {
  open: boolean;
  /** The example to copy. */
  example: ExamplePage;
  /** The connection the copy is saved with. */
  connectionName?: string;
  onCancel: () => void;
  onDuplicate: () => void;
}

export const DuplicateExampleDialog: React.FC<DuplicateExampleDialogProps> = ({
  open,
  example,
  connectionName,
  onCancel,
  onDuplicate,
}) => {
  const connection = connectionName ? (
    <strong>{connectionName}</strong>
  ) : (
    'this connection'
  );
  const oneTable = example.sampleTables.length === 1;
  return (
    <Modal
      isOpen={open}
      onClose={onCancel}
      title={`Duplicate "${example.title}"`}
      actions={
        <>
          <Button onClick={onCancel}>Cancel</Button>
          <Button
            variant="contained"
            startIcon={<ContentCopy />}
            onClick={onDuplicate}
          >
            Duplicate
          </Button>
        </>
      }
    >
      <Box
        data-testid="duplicate-example-dialog"
        sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}
      >
        <Alert severity="warning">
          This example runs on built-in sample data. Your copy is saved with{' '}
          {connection} and runs its queries there, so they fail until you change
          them to read your own tables.
        </Alert>

        <Box>
          <Typography variant="body2" sx={{ mb: 1 }}>
            {oneTable
              ? 'The queries read this sample table:'
              : 'The queries read these sample tables:'}
          </Typography>
          {example.sampleTables.map((table) => (
            <Box
              key={table.name}
              sx={{
                mb: 1,
                px: 1.5,
                py: 1,
                border: 1,
                borderColor: 'divider',
                borderRadius: 1,
                bgcolor: 'background.default',
              }}
            >
              <Typography
                variant="body2"
                sx={{ fontFamily: 'monospace', fontWeight: 600 }}
              >
                {table.name}
              </Typography>
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{ fontFamily: 'monospace' }}
              >
                {table.columns.join(', ')}
              </Typography>
            </Box>
          ))}
        </Box>

        <Typography variant="body2" color="text.secondary">
          In the copy, change each <code>sql</code> block to read a table from{' '}
          {connection}. The <strong>Data</strong> tab lists its tables.
        </Typography>
      </Box>
    </Modal>
  );
};
