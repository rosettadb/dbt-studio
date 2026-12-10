/**
 * Edit dialog for one canvas component (Plan 100). Fields come from the
 * component's spec, so every attribute the Markdown accepts can be edited here.
 * Styled like the Settings and Data Lake dialogs: small fields and buttons,
 * MUI theme tokens only.
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  MenuItem,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import { getComponentSpec } from '../../../shared/analyticsBi/specs';
import type { PropSpec } from '../../../shared/analyticsBi/specs';
import type { RawProp } from '../../../shared/analyticsBi/types';

export type PropDraft = string | number | boolean;

export interface PropEditorDialogProps {
  open: boolean;
  tag: string;
  props: RawProp[];
  onClose: () => void;
  /** Receives only the fields the user changed. `''` removes a prop. */
  onSave: (changes: Record<string, PropDraft>) => void;
}

/** Current attribute values as text, for the form. */
function draftFromProps(props: RawProp[]): Record<string, PropDraft> {
  return props.reduce<Record<string, PropDraft>>((out, p) => {
    if (p.value.kind === 'string') return { ...out, [p.name]: p.value.value };
    if (p.value.kind === 'expr') return { ...out, [p.name]: p.value.source };
    return { ...out, [p.name]: true };
  }, {});
}

export const PropEditorDialog: React.FC<PropEditorDialogProps> = ({
  open,
  tag,
  props,
  onClose,
  onSave,
}) => {
  const spec = getComponentSpec(tag);
  const initial = useMemo(() => draftFromProps(props), [props]);
  const [draft, setDraft] = useState<Record<string, PropDraft>>(initial);

  useEffect(() => {
    if (open) setDraft(initial);
  }, [open, initial]);

  if (!spec) return null;

  const setField = (name: string, value: PropDraft) =>
    setDraft((d) => ({ ...d, [name]: value }));

  const save = () => {
    const changes = spec.props
      .filter((p) => initial[p.name] !== draft[p.name])
      .reduce<Record<string, PropDraft>>(
        (acc, p) => ({
          ...acc,
          [p.name]:
            draft[p.name] === undefined ? '' : (draft[p.name] as PropDraft),
        }),
        {},
      );
    onSave(changes);
  };

  const renderField = (p: PropSpec) => {
    const value = draft[p.name];
    const label = p.name;
    if (p.type === 'boolean') {
      return (
        <FormControlLabel
          key={p.name}
          control={
            <Switch
              size="small"
              checked={value === true || value === 'true'}
              onChange={(e) => setField(p.name, e.target.checked)}
            />
          }
          label={<Typography variant="body2">{label}</Typography>}
        />
      );
    }
    if (p.type === 'enum' && p.values) {
      return (
        <TextField
          key={p.name}
          select
          size="small"
          fullWidth
          label={label}
          helperText={p.description}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => setField(p.name, e.target.value)}
        >
          <MenuItem value="">
            <em>Default</em>
          </MenuItem>
          {p.values.map((v) => (
            <MenuItem key={v} value={v}>
              {v}
            </MenuItem>
          ))}
        </TextField>
      );
    }
    if (p.type === 'number') {
      return (
        <TextField
          key={p.name}
          size="small"
          fullWidth
          type="number"
          label={label}
          helperText={p.description}
          value={value === undefined ? '' : String(value)}
          onChange={(e) => setField(p.name, e.target.value)}
        />
      );
    }
    return (
      <TextField
        key={p.name}
        size="small"
        fullWidth
        label={label}
        required={p.required}
        helperText={p.description}
        value={value === undefined ? '' : String(value)}
        onChange={(e) => setField(p.name, e.target.value)}
      />
    );
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ fontSize: '1rem', fontWeight: 600, pb: 1 }}>
        Edit {spec.name}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Typography variant="caption" color="text.secondary">
            {spec.description}
          </Typography>
          {spec.props.length === 0 && (
            <Typography variant="body2" color="text.secondary">
              This block has no settings.
            </Typography>
          )}
          {spec.props.map(renderField)}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button size="small" variant="outlined" onClick={onClose}>
          Cancel
        </Button>
        <Button size="small" variant="contained" onClick={save}>
          Save
        </Button>
      </DialogActions>
    </Dialog>
  );
};
