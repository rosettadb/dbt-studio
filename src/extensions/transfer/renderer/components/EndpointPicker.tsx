import React from 'react';
import {
  FormControl,
  InputLabel,
  ListSubheader,
  MenuItem,
  Select,
  Typography,
} from '@mui/material';
import type { TransferEndpoint } from '../../shared/transferTypes';
import { EndpointLabel } from './EndpointLabel';

type Side = 'source' | 'target';

/**
 * The list of saved connections for one side of a transfer. A connection
 * that cannot be on this side is listed too, greyed out, with the reason
 * under its name: nothing is hidden without a word.
 */
export const EndpointPicker: React.FC<{
  side: Side;
  label: string;
  endpoints: TransferEndpoint[];
  value: string | null;
  /** The connection picked on the other side, which cannot be picked here. */
  otherId: string | null;
  onChange: (connectionId: string) => void;
}> = ({ side, label, endpoints, value, otherId, onChange }) => {
  const usable = endpoints.filter((endpoint) => endpoint[side].allowed);
  const unusable = endpoints.filter((endpoint) => !endpoint[side].allowed);
  const labelId = `transfer-${side}-label`;

  return (
    <FormControl fullWidth size="small">
      <InputLabel id={labelId}>{label}</InputLabel>
      <Select
        labelId={labelId}
        label={label}
        value={
          value && endpoints.some((e) => e.connectionId === value) ? value : ''
        }
        onChange={(event) => onChange(String(event.target.value))}
        data-testid={`transfer-${side}-select`}
        renderValue={(selected) => {
          const endpoint = endpoints.find((e) => e.connectionId === selected);
          return endpoint ? (
            <EndpointLabel name={endpoint.name} type={endpoint.type} />
          ) : null;
        }}
      >
        {usable.length === 0 && (
          <MenuItem disabled value="">
            <Typography variant="body2" color="text.secondary">
              No connection can be the {side} yet
            </Typography>
          </MenuItem>
        )}
        {usable.map((endpoint) => (
          <MenuItem
            key={endpoint.connectionId}
            value={endpoint.connectionId}
            disabled={endpoint.connectionId === otherId}
            data-testid={`transfer-${side}-option-${endpoint.name}`}
          >
            <EndpointLabel name={endpoint.name} type={endpoint.type} />
            {endpoint.connectionId === otherId && (
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{ ml: 1 }}
              >
                picked as the {side === 'source' ? 'target' : 'source'}
              </Typography>
            )}
          </MenuItem>
        ))}
        {unusable.length > 0 && (
          <ListSubheader sx={{ lineHeight: '28px' }}>
            Cannot be the {side}
          </ListSubheader>
        )}
        {unusable.map((endpoint) => (
          // Listed with the reason, so that nothing is missing without a word.
          <MenuItem
            key={endpoint.connectionId}
            value={endpoint.connectionId}
            disabled
            sx={{ display: 'block', whiteSpace: 'normal', maxWidth: 520 }}
          >
            <EndpointLabel name={endpoint.name} type={endpoint.type} />
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ display: 'block' }}
            >
              {endpoint[side].reason}
            </Typography>
          </MenuItem>
        ))}
      </Select>
    </FormControl>
  );
};
