import React from 'react';
import { Box } from '@mui/material';

const TOP_FACE = '#F7843A';
const LIGHT_FACE = '#F8913F';
const DARK_FACE = '#EC6A24';

const LAYER_DELAYS_S = { bottom: 0, middle: 0.3, top: 0.6 };

interface WorkingLogoProps {
  /** Holds still with every layer shown: the assistant waits for the user. */
  isPaused?: boolean;
  /** Width in px; it is a little taller than wide. */
  size?: number;
}

/**
 * The Rosetta block, its layers dropping in from the bottom up while the
 * assistant works. Drawn here, as the logo file is one picture whose
 * layers can't move apart.
 */
export const WorkingLogo: React.FC<WorkingLogoProps> = ({
  isPaused = false,
  size = 14,
}) => {
  const layerSx = (delaySeconds: number) =>
    isPaused
      ? undefined
      : {
          '@keyframes workingLogoBuild': {
            '0%': { opacity: 0, transform: 'translateY(-14px)' },
            '18%, 80%': { opacity: 1, transform: 'translateY(0)' },
            '100%': { opacity: 0, transform: 'translateY(0)' },
          },
          animation: `workingLogoBuild 2.4s ease-out ${delaySeconds}s infinite`,
          '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
        };

  return (
    <Box
      component="svg"
      viewBox="0 -12 100 128"
      aria-hidden
      sx={{ width: size, height: size * 1.28, flexShrink: 0 }}
    >
      <Box component="g" sx={layerSx(LAYER_DELAYS_S.bottom)}>
        <polygon points="10,71 50,91 50,105 10,85" fill={LIGHT_FACE} />
        <polygon points="50,91 90,71 90,85 50,105" fill={DARK_FACE} />
      </Box>
      <Box component="g" sx={layerSx(LAYER_DELAYS_S.middle)}>
        <polygon points="10,51 50,71 50,85 10,65" fill={LIGHT_FACE} />
        <polygon points="50,71 90,51 90,65 50,85" fill={DARK_FACE} />
        <circle cx="70" cy="70" r="4" fill="#fff" />
      </Box>
      <Box component="g" sx={layerSx(LAYER_DELAYS_S.top)}>
        <polygon points="50,5 90,25 50,45 10,25" fill={TOP_FACE} />
        <polygon points="10,25 50,45 50,65 10,45" fill={LIGHT_FACE} />
        <polygon points="50,45 90,25 90,45 50,65" fill={DARK_FACE} />
      </Box>
    </Box>
  );
};
