import React from 'react';
import {
  Box,
  Typography,
  Button,
  Collapse,
  Tooltip,
  Stack,
} from '@mui/material';
import {
  CheckCircleOutline,
  KeyboardArrowDown,
  KeyboardArrowRight,
} from '@mui/icons-material';
import { FileTypeBadge } from '../../utils/fileTypeIcon';
import { path } from '../../lib/path';

interface ChangedFile {
  path: string;
  added: number;
  removed: number;
}

interface FilesChangedBlockProps {
  files: ChangedFile[];
  onOpenFile: (path: string) => void;
  onDismiss: () => void;
  onDiscard?: () => void;
  /**
   * Keep also opens the files (true by default). Not in the AI workspace,
   * where opening one goes to the project screen, away from the chat.
   */
  opensFilesOnKeep?: boolean;
}

export const FilesChangedBlock: React.FC<FilesChangedBlockProps> = ({
  files,
  onOpenFile,
  onDismiss,
  onDiscard,
  opensFilesOnKeep = true,
}) => {
  const [expanded, setExpanded] = React.useState(true);

  if (files.length === 0) return null;

  return (
    <Box
      sx={{
        mt: 0.5,
        mb: 0.5,
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: 0.5,
        overflow: 'hidden',
        minWidth: 0,
        bgcolor: 'background.paper',
      }}
    >
      <Box
        sx={{
          px: 1,
          py: 0.5,
          display: 'flex',
          alignItems: 'center',
          gap: 0.5,
          bgcolor: 'action.hover',
          cursor: 'pointer',
        }}
        onClick={() => setExpanded(!expanded)}
      >
        <Box
          sx={{ display: 'flex', alignItems: 'center', color: 'success.main' }}
        >
          <CheckCircleOutline fontSize="small" />
        </Box>
        <Typography
          variant="body2"
          sx={{ fontWeight: 600, flexGrow: 1, fontSize: '12px' }}
        >
          {files.length} File{files.length === 1 ? '' : 's'} With Changes
        </Typography>

        <Stack direction="row" spacing={0.5} alignItems="center">
          {onDiscard && (
            <Button
              size="small"
              variant="outlined"
              color="error"
              sx={{ fontSize: '11px', py: 0, minWidth: 'unset', px: 0.75 }}
              onClick={(e) => {
                e.stopPropagation();
                onDiscard();
              }}
            >
              Discard
            </Button>
          )}
          <Button
            size="small"
            variant="contained"
            color="primary"
            sx={{ fontSize: '11px', py: 0, minWidth: 'unset', px: 0.75 }}
            onClick={(e) => {
              e.stopPropagation();
              if (opensFilesOnKeep) files.forEach((f) => onOpenFile(f.path));
              onDismiss();
            }}
          >
            Keep
          </Button>
          {expanded ? (
            <KeyboardArrowDown fontSize="small" />
          ) : (
            <KeyboardArrowRight fontSize="small" />
          )}
        </Stack>
      </Box>

      <Collapse in={expanded}>
        {/* A long list scrolls by itself: Keep and Discard above it stay in
            view, also over the input of the AI workspace. */}
        <Box
          sx={{
            p: 0.5,
            display: 'flex',
            flexDirection: 'column',
            gap: 0.25,
            maxHeight: 160,
            overflowY: 'auto',
          }}
        >
          {files.map((file) => (
            <Box
              key={file.path}
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 0.5,
                px: 0.5,
                py: 0.25,
                borderRadius: 0.5,
                minWidth: 0,
                '&:hover': { bgcolor: 'action.hover' },
                cursor: 'pointer',
              }}
              onClick={() => onOpenFile(file.path)}
            >
              <FileTypeBadge filename={path.basename(file.path)} />
              <Tooltip title={file.path} placement="top" enterDelay={500}>
                <Typography
                  variant="caption"
                  sx={{
                    flexGrow: 1,
                    minWidth: 0,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    color: 'text.primary',
                    fontSize: '12px',
                  }}
                >
                  {path.basename(file.path)}
                  <Typography
                    component="span"
                    variant="caption"
                    sx={{ color: 'text.disabled', ml: 0.25, fontSize: '11px' }}
                  >
                    {(() => {
                      // Show the immediate parent folder when there is one
                      // above it (i.e. the file is at least two levels deep).
                      const dir = path.dirname(file.path);
                      const parent = path.basename(dir);
                      return parent && path.dirname(dir) !== dir
                        ? `…/${parent}/`
                        : '';
                    })()}
                  </Typography>
                </Typography>
              </Tooltip>
              <Box
                sx={{
                  display: 'flex',
                  gap: 0.25,
                  fontSize: '11px',
                  fontWeight: 600,
                }}
              >
                {file.added > 0 && (
                  <Box sx={{ color: 'success.main' }}>+{file.added}</Box>
                )}
                {file.removed > 0 && (
                  <Box sx={{ color: 'error.main' }}>-{file.removed}</Box>
                )}
              </Box>
            </Box>
          ))}
        </Box>
      </Collapse>
    </Box>
  );
};
