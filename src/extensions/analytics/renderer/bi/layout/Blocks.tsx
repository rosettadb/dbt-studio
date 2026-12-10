/**
 * Canvas layout blocks (Plan 100): a 12-column Row with Col spans, a Header,
 * a Divider and a Markdown block. They follow the usual dashboard layout pieces
 * and use MUI theme tokens so they match the Settings and Data Lake screens.
 */
import React from 'react';
import { Box, Divider as MuiDivider, Typography } from '@mui/material';
import type { BiImplProps } from '../registry.types';
import { propNumber, propString, resolveComponent } from '../props';
import { NodeList } from '../NodeList';
import { useBiPage, useBiScope } from '../context';
import { canonicalComponentName, ComponentNode } from '../engine';
import { CanvasNodeFrame } from '../canvas/CanvasNodeFrame';

const GAPS: Record<string, number> = { none: 0, sm: 1, md: 2, lg: 3 };
const HEADING_VARIANT: Record<number, 'h5' | 'h6' | 'subtitle1' | 'subtitle2'> =
  {
    1: 'h5',
    2: 'h6',
    3: 'subtitle1',
    4: 'subtitle2',
  };

/** One column of a Row. `span` is 1 to 12 grid columns (default 12). */
export const BiCol: React.FC<BiImplProps> = ({ node, props }) => {
  const span = Math.max(1, Math.min(12, propNumber(props, 'span') ?? 12));
  return (
    <Box
      data-testid="bi-col"
      sx={{
        gridColumn: `span ${span}`,
        minWidth: 0,
        display: 'flex',
        flexDirection: 'column',
        '@container bi-page (max-width: 720px)': {
          gridColumn: '1 / -1',
        },
      }}
    >
      <CanvasNodeFrame node={node}>
        <NodeList nodes={node.children} />
      </CanvasNodeFrame>
    </Box>
  );
};

/** A 12-column row. Its Col children take up `span` columns each. */
export const BiRow: React.FC<BiImplProps> = ({ node, props }) => {
  const page = useBiPage();
  const locals = useBiScope();
  const gapProp = propString(props, 'gapSize');
  const gap = gapProp && gapProp in GAPS ? GAPS[gapProp] : 2;
  return (
    <Box
      data-testid="bi-row"
      sx={{
        display: 'grid',
        gridTemplateColumns: 'repeat(12, minmax(0, 1fr))',
        gap,
        mb: 2,
        alignItems: 'stretch',
        // Narrow panes stack every column on its own row.
        '@container bi-page (max-width: 720px)': {
          gridTemplateColumns: '1fr',
        },
      }}
    >
      {node.children.map((child, i) => {
        if (
          child.type !== 'component' ||
          canonicalComponentName(child.tag) !== 'Col'
        ) {
          // eslint-disable-next-line react/no-array-index-key
          return <NodeList key={i} nodes={[child]} />;
        }
        // Col declares a parent, so the generic node list skips it; the Row renders it here.
        const col = child as ComponentNode;
        const resolved = resolveComponent(col, page, locals);
        return (
          // eslint-disable-next-line react/no-array-index-key
          <BiCol
            key={i}
            node={col}
            tag="Col"
            props={resolved.props}
            inline={false}
          />
        );
      })}
    </Box>
  );
};

/** A section heading. `level` 1 to 4 (default 2). */
export const BiHeader: React.FC<BiImplProps> = ({ props }) => {
  const level = Math.max(1, Math.min(4, propNumber(props, 'level') ?? 2));
  return (
    <Typography
      data-testid="bi-header"
      variant={HEADING_VARIANT[level]}
      sx={{ fontWeight: 600, color: 'text.primary', mt: 1, mb: 1 }}
    >
      {propString(props, 'title') ?? ''}
    </Typography>
  );
};

/** A horizontal line between sections. */
export const BiDivider: React.FC<BiImplProps> = () => (
  <MuiDivider data-testid="bi-divider" sx={{ my: 2 }} />
);

/** Free-text block placed on the canvas. Its children are Markdown. */
export const BiMarkdownBlock: React.FC<BiImplProps> = ({ node }) => (
  <Box data-testid="bi-markdown-block" sx={{ mb: 2, color: 'text.primary' }}>
    <NodeList nodes={node.children} />
  </Box>
);
