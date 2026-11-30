/**
 * "Examples" group in the Analytics page list: read-only dashboards whose
 * markdown shows how the page language works. Drawn as a tree like the Pages
 * group above it.
 */
import React, { useEffect } from 'react';
import { Box, Tooltip } from '@mui/material';
import { TreeItem } from '@mui/x-tree-view';
import { AutoStoriesOutlined, LockOutlined, Web } from '@mui/icons-material';
import { EXAMPLE_PAGES, onOpenAnalyticsPageRequest } from './index';
import { AnalyticsTree, TreeRow, treeIconSx } from '../../AnalyticsTree';

const EXAMPLES_ROOT = 'examples-root';

export const AnalyticsExamplesSection: React.FC<{
  activePageId: string | null;
  onOpenPage: (pageId: string) => void;
}> = ({ activePageId, onOpenPage }) => {
  // Opens the copy after "Duplicate to my pages" in the editor.
  useEffect(() => onOpenAnalyticsPageRequest(onOpenPage), [onOpenPage]);
  const isExample = EXAMPLE_PAGES.some(
    (example) => example.id === activePageId,
  );
  return (
    <Box data-testid="analytics-examples">
      <AnalyticsTree
        defaultExpandedItems={[EXAMPLES_ROOT]}
        selectedItems={isExample ? activePageId : null}
      >
        <TreeItem
          itemId={EXAMPLES_ROOT}
          label={
            <TreeRow
              icon={<AutoStoriesOutlined sx={treeIconSx} />}
              label="Examples"
            />
          }
        >
          {EXAMPLE_PAGES.map((example) => (
            <TreeItem
              key={example.id}
              itemId={example.id}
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
        </TreeItem>
      </AnalyticsTree>
    </Box>
  );
};
