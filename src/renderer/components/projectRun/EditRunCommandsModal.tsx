import React from 'react';
import {
  Box,
  Button,
  IconButton,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import { Add, DeleteOutline } from '@mui/icons-material';
import type { ProjectRunCommand } from '../../../types/backend';
import { Modal } from '../modals/modal';
import {
  fromDraft,
  newRunCommandId,
  toDraft,
  validateDraft,
  type RunCommandDraft,
} from './runCommands';

type Props = {
  isOpen: boolean;
  onClose: () => void;
  commands: ProjectRunCommand[];
  projectPath: string;
  isSaving?: boolean;
  onSave: (commands: ProjectRunCommand[]) => void;
};

const monoInput = { style: { fontFamily: 'monospace', fontSize: '0.8rem' } };

/** Centers the label of an empty field in a box of the given height (px). */
const centerEmptyLabel = (fieldHeight: number) => ({
  '& .MuiInputLabel-root:not(.MuiInputLabel-shrink)': {
    transform: `translate(14px, calc(${fieldHeight / 2}px - 0.55rem)) scale(1)`,
  },
});

/**
 * The project's own commands for the Run button: add, change and remove
 * them. Nothing is stored until Save.
 */
export const EditRunCommandsModal: React.FC<Props> = ({
  isOpen,
  onClose,
  commands,
  projectPath,
  isSaving,
  onSave,
}) => {
  const [drafts, setDrafts] = React.useState<RunCommandDraft[]>(() =>
    commands.map(toDraft),
  );
  // Problems show once Save was tried, not while the first field is typed.
  const [showProblems, setShowProblems] = React.useState(false);

  const update = (id: string, patch: Partial<RunCommandDraft>) =>
    setDrafts((current) =>
      current.map((draft) =>
        draft.id === id ? { ...draft, ...patch } : draft,
      ),
    );

  const handleSave = () => {
    const hasProblems = drafts.some(
      (draft) => Object.keys(validateDraft(draft)).length > 0,
    );
    if (hasProblems) {
      setShowProblems(true);
      return;
    }
    onSave(drafts.map(fromDraft));
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Run Commands"
      maxWidth="md"
      actions={
        <>
          <Button onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button
            variant="contained"
            onClick={handleSave}
            disabled={isSaving}
            data-testid="run-commands-save"
          >
            Save
          </Button>
        </>
      }
    >
      <Stack spacing={2} data-testid="run-commands-modal">
        <Typography variant="body2" color="text.secondary">
          Commands you add here appear in the Run menu of the top bar. Each one
          runs on this machine, in its own terminal, starting in the project
          folder.
        </Typography>

        {drafts.length === 0 && (
          <Typography variant="body2" color="text.secondary">
            No commands yet.
          </Typography>
        )}

        {drafts.map((draft, index) => {
          const problems = showProblems ? validateDraft(draft) : {};
          return (
            <Box
              key={draft.id}
              data-testid={`run-command-${index}`}
              sx={{
                border: 1,
                borderColor: 'divider',
                borderRadius: 1,
                p: 1.5,
              }}
            >
              <Stack spacing={1.5}>
                <Stack direction="row" spacing={1} alignItems="flex-start">
                  <TextField
                    label="Name"
                    size="small"
                    value={draft.name}
                    onChange={(event) =>
                      update(draft.id, { name: event.target.value })
                    }
                    error={Boolean(problems.name)}
                    helperText={problems.name}
                    placeholder="Run API"
                    sx={{ flex: '0 0 220px', ...centerEmptyLabel(48) }}
                  />
                  <TextField
                    label="Command"
                    size="small"
                    fullWidth
                    value={draft.command}
                    onChange={(event) =>
                      update(draft.id, { command: event.target.value })
                    }
                    error={Boolean(problems.command)}
                    helperText={problems.command}
                    placeholder="python main.py"
                    inputProps={monoInput}
                    sx={centerEmptyLabel(48)}
                  />
                  <Tooltip title="Remove command">
                    <IconButton
                      size="small"
                      aria-label="Remove command"
                      onClick={() =>
                        setDrafts((current) =>
                          current.filter((item) => item.id !== draft.id),
                        )
                      }
                      sx={{ mt: 0.5 }}
                    >
                      <DeleteOutline fontSize="small" />
                    </IconButton>
                  </Tooltip>
                </Stack>
                <TextField
                  label="Working directory"
                  size="small"
                  fullWidth
                  value={draft.cwd}
                  onChange={(event) =>
                    update(draft.id, { cwd: event.target.value })
                  }
                  placeholder={projectPath}
                  helperText="Absolute, or relative to the project folder. Empty: the project folder."
                  inputProps={monoInput}
                  sx={centerEmptyLabel(48)}
                />
                <TextField
                  label="Environment variables"
                  size="small"
                  fullWidth
                  multiline
                  maxRows={6}
                  value={draft.env}
                  onChange={(event) =>
                    update(draft.id, { env: event.target.value })
                  }
                  error={Boolean(problems.env)}
                  helperText={
                    problems.env ??
                    'One NAME=value per line. Stored as plain text: do not put secrets here.'
                  }
                  placeholder={'FLASK_ENV=development\nPORT=8000'}
                  inputProps={monoInput}
                  sx={{
                    '& .MuiInputBase-root': { height: 'auto', minHeight: 48 },
                    // Empty, the field is as tall as its two-line placeholder.
                    ...centerEmptyLabel(57),
                  }}
                />
              </Stack>
            </Box>
          );
        })}

        <Box>
          <Button
            size="small"
            startIcon={<Add />}
            data-testid="run-commands-add"
            onClick={() =>
              setDrafts((current) => [
                ...current,
                {
                  id: newRunCommandId(),
                  name: '',
                  command: '',
                  cwd: '',
                  env: '',
                },
              ])
            }
          >
            Add command
          </Button>
        </Box>
      </Stack>
    </Modal>
  );
};
