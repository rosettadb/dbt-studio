import React from 'react';
import { Button, TextField } from '@mui/material';
import { Modal } from '../modal';
import { projectsServices } from '../../../services';
import { StyledForm } from './styles';
import { utils } from '../../../helpers';

type Props = {
  isOpen: boolean;
  onClose: () => void;
  successCallback?: (filePath?: string) => void;
  type: 'file' | 'folder';
  path: string;
};

export const NewFileModal: React.FC<Props> = ({
  isOpen,
  onClose,
  successCallback,
  type,
  path,
}) => {
  const [fileName, setFileName] = React.useState('');
  const [error, setError] = React.useState<string>();
  return (
    <Modal isOpen={isOpen} onClose={onClose} title={`Create new ${type}`}>
      <StyledForm
        onSubmit={async (event) => {
          event.preventDefault();
          setError(undefined);
          try {
            if (type === 'folder') {
              await projectsServices.createFolder({
                filePath: path,
                name: fileName,
              });
              successCallback?.();
              return;
            }
            const filePath = await projectsServices.createFile({
              filePath: path,
              name: fileName,
            });
            successCallback?.(filePath);
          } catch (err) {
            // Electron prefixes errors thrown in ipcMain handlers with
            // "Error invoking remote method '<channel>': Error: " — strip it.
            const message = err instanceof Error ? err.message : String(err);
            setError(
              message.replace(
                /^Error invoking remote method '[^']+': (Error: )?/,
                '',
              ),
            );
          }
        }}
      >
        <TextField
          variant="outlined"
          label={`${utils.capitalizeFirstLetter(type)} name`}
          onChange={(event) => {
            setFileName(event.target.value);
            setError(undefined);
          }}
          value={fileName}
          error={!!error}
          helperText={error}
          // Keep the helper text out of flow so the field height doesn't
          // change and the Save button stays aligned with the input.
          slotProps={{
            formHelperText: {
              sx: { position: 'absolute', top: '100%', mx: 0 },
            },
          }}
          fullWidth
          autoFocus
        />
        <Button type="submit" variant="outlined" disabled={fileName === ''}>
          Save
        </Button>
      </StyledForm>
    </Modal>
  );
};
