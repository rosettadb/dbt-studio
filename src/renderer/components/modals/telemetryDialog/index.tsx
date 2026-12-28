import React from 'react';
import {
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  IconButton,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import PrivacyTipOutlinedIcon from '@mui/icons-material/PrivacyTipOutlined';
import { toast } from 'react-toastify';
import {
  getTelemetryChoice,
  saveTelemetryChoice,
} from '../../../services/telemetry.service';
import { TELEMETRY_OPTIONS } from '../../../config/telemetryOptions';
import type { TelemetryChoice } from '../../../../types/telemetry';

/** Asks once what the user wants to share. */
export const TelemetryDialog: React.FC = () => {
  const [isOpen, setIsOpen] = React.useState(false);
  const [choice, setChoice] = React.useState<TelemetryChoice>({
    usage: true,
    crash: true,
  });

  React.useEffect(() => {
    getTelemetryChoice()
      .then(({ needsAnswer }) => setIsOpen(needsAnswer))
      .catch(() => undefined);
  }, []);

  const answer = async (answered: TelemetryChoice) => {
    setIsOpen(false);
    try {
      await saveTelemetryChoice(answered);
    } catch {
      toast.error('Failed to save your choice.');
    }
  };
  const shareNothing = () => answer({ usage: false, crash: false });

  return (
    <Dialog
      open={isOpen}
      // A click next to it is not an answer.
      onClose={(_event, reason) => {
        if (reason === 'escapeKeyDown') shareNothing();
      }}
      maxWidth="xs"
      fullWidth
      aria-labelledby="telemetry-dialog-title"
      data-testid="telemetry-dialog"
    >
      <DialogTitle
        id="telemetry-dialog-title"
        sx={{ display: 'flex', alignItems: 'center', gap: 1, fontSize: 16 }}
      >
        <PrivacyTipOutlinedIcon fontSize="small" color="primary" />
        Help improve Rosetta DBT Studio
        <IconButton
          aria-label="close"
          onClick={shareNothing}
          edge="end"
          size="small"
          sx={{ ml: 'auto' }}
        >
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary">
          Choose what to share. We never collect SQL, credentials, file paths,
          or AI prompts. You can change this anytime in Settings.
        </Typography>
        {TELEMETRY_OPTIONS.map(({ key, label, description }) => (
          <FormControlLabel
            key={key}
            sx={{ display: 'flex', alignItems: 'flex-start', mt: 2, mr: 0 }}
            control={
              <Checkbox
                size="small"
                checked={choice[key]}
                onChange={(_event, checked) =>
                  setChoice((previous) => ({ ...previous, [key]: checked }))
                }
                inputProps={{ 'aria-label': label }}
                data-testid={`telemetry-${key}-checkbox`}
                sx={{ pt: 0 }}
              />
            }
            label={
              <Box>
                <Typography variant="body1" sx={{ fontWeight: 500 }}>
                  {label}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {description}
                </Typography>
              </Box>
            }
          />
        ))}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button
          variant="outlined"
          onClick={shareNothing}
          data-testid="telemetry-no-thanks-btn"
        >
          No thanks
        </Button>
        <Button
          variant="contained"
          onClick={() => answer(choice)}
          data-testid="telemetry-save-btn"
        >
          Save
        </Button>
      </DialogActions>
    </Dialog>
  );
};
