import React from 'react';
import { Box, Typography } from '@mui/material';
import {
  connectionIcon,
  connectionLabel,
} from '../../../../extensionApi/studio/connectionsRegistry';

/** A connection as the Transfer screen names it: its icon, its name and its kind. */
export const EndpointLabel: React.FC<{
  name: string;
  type: string;
  dense?: boolean;
}> = ({ name, type, dense = false }) => {
  const icon = connectionIcon(type);
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
      {icon && (
        <img
          src={icon}
          alt=""
          style={{ width: 18, height: 18, objectFit: 'contain', flexShrink: 0 }}
        />
      )}
      <Typography variant="body2" noWrap sx={{ fontWeight: dense ? 400 : 500 }}>
        {name}
      </Typography>
      {!dense && (
        <Typography variant="caption" color="text.secondary" noWrap>
          {connectionLabel(type) ?? type}
        </Typography>
      )}
    </Box>
  );
};
