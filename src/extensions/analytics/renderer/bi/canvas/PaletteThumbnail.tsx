/**
 * Colored thumbnails for the canvas element panel (Plan 100).
 *
 * Each element in the Layout and Charts tabs gets a small drawing of what it
 * looks like on the page, so the panel reads at a glance. Pure SVG, no assets.
 */
import React from 'react';
import { Box } from '@mui/material';

const BLUE = '#3b82f6';
const TEAL = '#14b8a6';
const AMBER = '#f59e0b';
const PINK = '#ec4899';
const VIOLET = '#8b5cf6';
const GREEN = '#22c55e';
const MUTED = '#64748b';
const FAINT = '#94a3b8';

const TEXT_STYLE: React.CSSProperties = {
  fontFamily: 'inherit',
  fontWeight: 700,
};

/** Drawings in a 48 x 32 view box. */
const DRAWINGS: Record<string, React.ReactNode> = {
  // ── Charts ──────────────────────────────────────────────────────────
  'Bar Chart': (
    <>
      <rect x="7" y="17" width="6" height="11" rx="1" fill={BLUE} />
      <rect x="16" y="9" width="6" height="19" rx="1" fill={TEAL} />
      <rect x="25" y="13" width="6" height="15" rx="1" fill={BLUE} />
      <rect x="34" y="5" width="6" height="23" rx="1" fill={TEAL} />
      <line x1="5" y1="28.5" x2="43" y2="28.5" stroke={MUTED} />
    </>
  ),
  'Line Chart': (
    <>
      <polyline
        points="5,24 14,17 22,20 31,9 43,13"
        fill="none"
        stroke={VIOLET}
        strokeWidth="2.5"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <circle cx="14" cy="17" r="2" fill={VIOLET} />
      <circle cx="31" cy="9" r="2" fill={VIOLET} />
      <line x1="5" y1="28.5" x2="43" y2="28.5" stroke={MUTED} />
    </>
  ),
  'Area Chart': (
    <>
      <polygon
        points="5,28 5,21 14,14 23,18 32,8 43,12 43,28"
        fill={TEAL}
        fillOpacity="0.35"
      />
      <polyline
        points="5,21 14,14 23,18 32,8 43,12"
        fill="none"
        stroke={TEAL}
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <line x1="5" y1="28.5" x2="43" y2="28.5" stroke={MUTED} />
    </>
  ),
  'Pie Chart': (
    <>
      <path d="M24 16 L24 4 A12 12 0 0 1 30 26.39 Z" fill={BLUE} />
      <path d="M24 16 L30 26.39 A12 12 0 0 1 12.18 18.08 Z" fill={TEAL} />
      <path d="M24 16 L12.18 18.08 A12 12 0 0 1 24 4 Z" fill={AMBER} />
    </>
  ),
  'Donut Chart': (
    <g transform="rotate(-90 24 16)" fill="none" strokeWidth="5">
      <circle cx="24" cy="16" r="10" stroke={PINK} strokeDasharray="28 62.83" />
      <circle
        cx="24"
        cy="16"
        r="10"
        stroke={VIOLET}
        strokeDasharray="20 62.83"
        strokeDashoffset="-28"
      />
      <circle
        cx="24"
        cy="16"
        r="10"
        stroke={TEAL}
        strokeDasharray="14.83 62.83"
        strokeDashoffset="-48"
      />
    </g>
  ),
  'Scatter Plot': (
    <>
      <circle cx="10" cy="22" r="2.5" fill={BLUE} />
      <circle cx="16" cy="15" r="2.5" fill={PINK} />
      <circle cx="21" cy="20" r="2.5" fill={TEAL} />
      <circle cx="27" cy="10" r="2.5" fill={AMBER} />
      <circle cx="32" cy="16" r="2.5" fill={BLUE} />
      <circle cx="38" cy="7" r="2.5" fill={PINK} />
      <line x1="5" y1="28.5" x2="43" y2="28.5" stroke={MUTED} />
    </>
  ),
  Value: (
    <>
      <rect x="5" y="13" width="9" height="3" rx="1.5" fill={FAINT} />
      <text x="17" y="19" fontSize="10" fill={AMBER} style={TEXT_STYLE}>
        42
      </text>
      <rect x="32" y="13" width="11" height="3" rx="1.5" fill={FAINT} />
    </>
  ),
  'Big value': (
    <>
      <text
        x="24"
        y="20"
        fontSize="13"
        textAnchor="middle"
        fill={BLUE}
        style={TEXT_STYLE}
      >
        12.4k
      </text>
      <rect x="14" y="24" width="20" height="2.5" rx="1.25" fill={FAINT} />
    </>
  ),
  Delta: (
    <>
      <path d="M8 21 L14 12 L20 21 Z" fill={GREEN} />
      <text x="23" y="21" fontSize="10" fill={GREEN} style={TEXT_STYLE}>
        8%
      </text>
    </>
  ),
  'Data table': (
    <>
      <rect x="5" y="5" width="38" height="6" rx="1" fill={BLUE} />
      {[13, 19, 25].map((y) => (
        <g key={y}>
          <rect x="5" y={y} width="12" height="4" rx="1" fill={FAINT} />
          <rect x="19" y={y} width="10" height="4" rx="1" fill={MUTED} />
          <rect x="31" y={y} width="12" height="4" rx="1" fill={MUTED} />
        </g>
      ))}
    </>
  ),

  // ── Layout ──────────────────────────────────────────────────────────
  Row: (
    <>
      <rect x="5" y="8" width="16" height="16" rx="2" fill={BLUE} />
      <rect x="23" y="8" width="9" height="16" rx="2" fill={TEAL} />
      <rect x="34" y="8" width="9" height="16" rx="2" fill={VIOLET} />
    </>
  ),
  Header: (
    <>
      <rect x="5" y="8" width="26" height="6" rx="1.5" fill={BLUE} />
      <rect x="5" y="18" width="38" height="2.5" rx="1.25" fill={FAINT} />
      <rect x="5" y="23" width="30" height="2.5" rx="1.25" fill={MUTED} />
    </>
  ),
  Divider: (
    <>
      <rect x="9" y="7" width="30" height="3" rx="1.5" fill={MUTED} />
      <line
        x1="5"
        y1="16"
        x2="43"
        y2="16"
        stroke={TEAL}
        strokeWidth="2"
        strokeLinecap="round"
      />
      <rect x="9" y="22" width="30" height="3" rx="1.5" fill={MUTED} />
    </>
  ),
  'Markdown block': (
    <>
      <rect x="5" y="6" width="22" height="3.5" rx="1.75" fill={AMBER} />
      <rect x="5" y="13" width="38" height="2.5" rx="1.25" fill={FAINT} />
      <rect x="5" y="18" width="34" height="2.5" rx="1.25" fill={FAINT} />
      <rect x="5" y="23" width="26" height="2.5" rx="1.25" fill={FAINT} />
    </>
  ),
  Grid: (
    <>
      <rect x="7" y="4" width="16" height="11" rx="2" fill={BLUE} />
      <rect x="25" y="4" width="16" height="11" rx="2" fill={TEAL} />
      <rect x="7" y="17" width="16" height="11" rx="2" fill={AMBER} />
      <rect x="25" y="17" width="16" height="11" rx="2" fill={PINK} />
    </>
  ),
  Stack: (
    <>
      <rect x="8" y="4" width="32" height="7" rx="2" fill={VIOLET} />
      <rect x="8" y="13" width="32" height="7" rx="2" fill={BLUE} />
      <rect x="8" y="22" width="32" height="7" rx="2" fill={TEAL} />
    </>
  ),
  Box: (
    <>
      <rect
        x="5"
        y="4"
        width="38"
        height="24"
        rx="3"
        fill="none"
        stroke={TEAL}
        strokeWidth="1.5"
      />
      <rect
        x="10"
        y="9"
        width="28"
        height="14"
        rx="2"
        fill={TEAL}
        fillOpacity="0.35"
      />
    </>
  ),
  Tabs: (
    <>
      <rect x="5" y="4" width="12" height="6" rx="1.5" fill={BLUE} />
      <rect x="18" y="4" width="12" height="6" rx="1.5" fill={MUTED} />
      <rect x="31" y="4" width="12" height="6" rx="1.5" fill={MUTED} />
      <rect
        x="5"
        y="12"
        width="38"
        height="16"
        rx="2"
        fill={BLUE}
        fillOpacity="0.3"
      />
    </>
  ),
  Accordion: (
    <>
      <rect x="5" y="4" width="38" height="6" rx="1.5" fill={VIOLET} />
      <rect
        x="7"
        y="12"
        width="34"
        height="7"
        rx="1.5"
        fill={VIOLET}
        fillOpacity="0.3"
      />
      <rect x="5" y="21" width="38" height="3" rx="1.5" fill={MUTED} />
      <rect x="5" y="26" width="38" height="3" rx="1.5" fill={MUTED} />
      <path d="M37 6 L39 8 L41 6" fill="none" stroke="#fff" strokeWidth="1.2" />
    </>
  ),
  Alert: (
    <>
      <rect
        x="5"
        y="7"
        width="38"
        height="18"
        rx="3"
        fill={AMBER}
        fillOpacity="0.25"
      />
      <rect x="5" y="7" width="3" height="18" rx="1.5" fill={AMBER} />
      <circle cx="15" cy="16" r="3.5" fill={AMBER} />
      <rect x="21" y="12" width="18" height="2.5" rx="1.25" fill={AMBER} />
      <rect
        x="21"
        y="17.5"
        width="13"
        height="2.5"
        rx="1.25"
        fill={AMBER}
        fillOpacity="0.6"
      />
    </>
  ),
  Details: (
    <>
      <path d="M6 6 L12 9.5 L6 13 Z" fill={PINK} />
      <rect x="15" y="8" width="24" height="3" rx="1.5" fill={PINK} />
      <rect x="15" y="16" width="28" height="2.5" rx="1.25" fill={FAINT} />
      <rect x="15" y="21" width="22" height="2.5" rx="1.25" fill={FAINT} />
    </>
  ),
};

export interface PaletteThumbnailProps {
  /** The element's label, as shown in the panel. */
  label: string;
}

/** A small colored drawing of one canvas element. */
export function PaletteThumbnail({ label }: PaletteThumbnailProps) {
  const drawing = DRAWINGS[label];
  return (
    <Box
      aria-hidden
      sx={{
        width: 48,
        height: 34,
        flexShrink: 0,
        borderRadius: 1,
        bgcolor: 'action.hover',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {drawing && (
        <svg width="44" height="30" viewBox="0 0 48 32">
          {drawing}
        </svg>
      )}
    </Box>
  );
}
