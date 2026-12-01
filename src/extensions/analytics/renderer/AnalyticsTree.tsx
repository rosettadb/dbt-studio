/**
 * The tree the Analytics side panel draws its Pages and Examples in, styled
 * like the Data tree (SchemaTreeViewerWithSchema): compact rows, a chevron
 * before each folder, 14px icons and 15px labels. The icons stay grey.
 */
import React from 'react';
import { Box, styled, Typography } from '@mui/material';
import { SimpleTreeView, treeItemClasses } from '@mui/x-tree-view';

/** The grey the page icons have always had. */
export const treeIconSx = {
  color: 'text.secondary',
  width: 14,
  height: 14,
  flexShrink: 0,
};

/**
 * An `onItemSelectionToggle` handler that opens a row when Enter or Space
 * selects it. The trees' selection is controlled, so MUI's keyboard selection
 * alone would do nothing. Clicks are left to the rows' own onClick, keys
 * pressed on a row's buttons (rename, delete) are ignored, and Enter on a
 * row with rows under it still only opens or closes it.
 */
export const openOnKeyboardSelect =
  (open: (itemId: string) => void) =>
  (event: React.SyntheticEvent, itemId: string, isSelected: boolean) => {
    if (!isSelected || event.type !== 'keydown') return;
    if ((event.target as HTMLElement | null)?.closest?.('button')) return;
    open(itemId);
  };

export const AnalyticsTree = styled(SimpleTreeView)(({ theme }) => ({
  [`& .${treeItemClasses.content}`]: {
    padding: '0px 2px',
    minHeight: '22px',
    '&.Mui-selected, &.Mui-selected.Mui-focused': {
      backgroundColor: theme.palette.action.selected,
    },
    // A row's own buttons (rename, delete) show while it is hovered
    '&:hover .hover-actions': { opacity: 1 },
  },
  [`& .${treeItemClasses.iconContainer}`]: {
    width: '12px',
    marginRight: '-4px',
    '& svg': { fontSize: '16px' },
  },
  [`& .${treeItemClasses.groupTransition}`]: {
    marginLeft: '12px',
    paddingLeft: '0px',
  },
}));

type TreeRowProps = React.HTMLAttributes<HTMLDivElement> & {
  icon: React.ReactNode;
  label: string;
  /** Buttons or marks after the label, on the right. */
  trailing?: React.ReactNode;
  bold?: boolean;
};

/**
 * A row's label: icon, text and whatever sits on its right. Forwards its ref
 * so a Tooltip can wrap it.
 */
export const TreeRow = React.forwardRef<HTMLDivElement, TreeRowProps>(
  ({ icon, label, trailing, bold = false, ...rootProps }, ref) => (
    <Box
      ref={ref}
      // eslint-disable-next-line react/jsx-props-no-spreading
      {...rootProps}
      sx={{ display: 'flex', alignItems: 'center', minHeight: '22px', pr: 0.5 }}
    >
      {icon}
      <Typography
        variant="caption"
        noWrap
        sx={{
          flex: 1,
          minWidth: 0,
          ml: '4px',
          fontSize: '15px',
          fontWeight: bold ? 600 : 400,
          color: 'text.primary',
        }}
      >
        {label}
      </Typography>
      {trailing}
    </Box>
  ),
);
TreeRow.displayName = 'TreeRow';
