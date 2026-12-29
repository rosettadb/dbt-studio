/**
 * The "Examples" section above Create Page in the Analytics side panel, like a
 * collapsible view in the VS Code sidebar: a header bar with a chevron, the
 * title and a count, and the read-only example dashboards under it.
 * Open the first time; after that it stays the way the user left it (saved in
 * localStorage). It also opens by itself when an example is open.
 */
import React, { useEffect, useState } from 'react';
import { Box, ButtonBase, Tooltip, Typography } from '@mui/material';
import { TreeItem } from '@mui/x-tree-view';
import {
  AutoStoriesOutlined,
  ChevronRight,
  LockOutlined,
  Web,
} from '@mui/icons-material';
import { EXAMPLE_PAGES } from './index';
import { AnalyticsTree, TreeRow, treeIconSx } from '../../AnalyticsTree';
import { isEnterOnRow } from '../../AnalyticsPageItem';

/** The user's choice: 'true' (open) or 'false' (closed). */
const OPEN_STORAGE_KEY = 'dbt-studio:analytics-examples-open';

/** Open until the user closes it; after that, what they chose last. */
const readOpen = (): boolean => {
  try {
    return localStorage.getItem(OPEN_STORAGE_KEY) !== 'false';
  } catch {
    return true;
  }
};

export const AnalyticsExamplesSection: React.FC<{
  activePageId: string | null;
  onOpenPage: (pageId: string) => void;
}> = ({ activePageId, onOpenPage }) => {
  const isExample = EXAMPLE_PAGES.some(
    (example) => example.id === activePageId,
  );
  const [open, setOpen] = useState(() => isExample || readOpen());

  // An example opened from elsewhere (the gallery) shows where it is.
  useEffect(() => {
    if (isExample) setOpen(true);
  }, [isExample]);

  const toggle = () =>
    setOpen((was) => {
      try {
        localStorage.setItem(OPEN_STORAGE_KEY, String(!was));
      } catch {
        // kept for this session only
      }
      return !was;
    });

  return (
    <Box
      data-testid="analytics-examples"
      sx={{
        flexShrink: 0,
        display: 'flex',
        flexDirection: 'column',
        maxHeight: open ? '45%' : undefined,
        minHeight: 0,
        borderTop: 1,
        borderColor: 'divider',
      }}
    >
      <ButtonBase
        onClick={toggle}
        aria-expanded={open}
        aria-controls="analytics-examples-list"
        sx={{
          height: 26,
          flexShrink: 0,
          px: 0.5,
          gap: 0.25,
          justifyContent: 'flex-start',
          '&:hover': { bgcolor: 'action.hover' },
          '&.Mui-focusVisible': {
            outline: '1px solid',
            outlineColor: 'primary.main',
            outlineOffset: -1,
          },
        }}
      >
        <ChevronRight
          sx={{
            fontSize: 18,
            color: 'text.secondary',
            transition: 'transform 0.15s',
            transform: open ? 'rotate(90deg)' : 'none',
          }}
        />
        <AutoStoriesOutlined sx={{ ...treeIconSx, mr: 0.5 }} aria-hidden />
        <Typography
          component="span"
          sx={{
            fontSize: '0.68rem',
            fontWeight: 700,
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
            color: 'text.primary',
          }}
        >
          Examples
        </Typography>
        <Box sx={{ flex: 1 }} />
        <Typography
          component="span"
          sx={{
            fontSize: '0.65rem',
            color: 'text.secondary',
            bgcolor: 'action.hover',
            borderRadius: 999,
            px: 0.75,
            mr: 0.5,
          }}
        >
          {EXAMPLE_PAGES.length}
        </Typography>
      </ButtonBase>

      {open && (
        <Box
          id="analytics-examples-list"
          sx={{ flex: 1, minHeight: 0, overflow: 'auto', px: 1, pb: 1 }}
        >
          <AnalyticsTree selectedItems={isExample ? activePageId : null}>
            {EXAMPLE_PAGES.map((example) => (
              <TreeItem
                key={example.id}
                itemId={example.id}
                // Enter opens the example, like a click
                onKeyDown={(event: React.KeyboardEvent<HTMLLIElement>) => {
                  if (!isEnterOnRow(event)) return;
                  // eslint-disable-next-line no-param-reassign
                  (
                    event as { defaultMuiPrevented?: boolean }
                  ).defaultMuiPrevented = true;
                  event.preventDefault();
                  onOpenPage(example.id);
                }}
                label={
                  <Tooltip title={example.description} placement="right">
                    <TreeRow
                      icon={<Web sx={treeIconSx} />}
                      label={example.title}
                      trailing={
                        <LockOutlined
                          sx={{ fontSize: 12, color: 'text.disabled', ml: 1 }}
                          aria-label="Read-only"
                        />
                      }
                      onClick={() => onOpenPage(example.id)}
                    />
                  </Tooltip>
                }
              />
            ))}
          </AnalyticsTree>
        </Box>
      )}
    </Box>
  );
};
