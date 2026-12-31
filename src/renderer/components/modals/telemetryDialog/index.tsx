import React from 'react';
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import PrivacyTipOutlinedIcon from '@mui/icons-material/PrivacyTipOutlined';
import { toast } from 'react-toastify';
import {
  getTelemetryChoice,
  saveTelemetryChoice,
} from '../../../services/telemetry.service';
import { TelemetryChoiceFields } from '../../telemetry/TelemetryChoiceFields';
import type { TelemetryChoice } from '../../../../types/telemetry';

/**
 * Asks once what the user wants to share: who had Studio before it asked, right
 * after the update. New users are asked in the setup wizard.
 */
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
        <TelemetryChoiceFields choice={choice} onChange={setChoice} />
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
