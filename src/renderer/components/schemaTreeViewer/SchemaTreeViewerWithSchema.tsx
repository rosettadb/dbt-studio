/* eslint-disable react/prop-types */
import React from 'react';
import { TreeItem } from '@mui/x-tree-view';
import { Box, CircularProgress, IconButton, Tooltip } from '@mui/material';
import { connectionIcon } from '../../../connections/registry.renderer';
import { RenderTree, useTreeRowProps } from './RenderTree';
import { dedupeTables } from './dedupeTables';
import { schemaTreeKey, tableTreeKey } from './treeIds';
import { Container, NoDataMessage, StyledTreeView } from './styles';
import type { SchemaTreeDragContext, SchemaTreeNodeRef } from './types';
import type { SchemaTreeSchemaAction } from './SchemaTreeContextMenu';
import { SupportedConnectionTypes, Table } from '../../../types/backend';
import { TreeItems } from './TreeItems';
import { defaultIcon } from '../../../../assets/connectionIcons';

/** A database's unnamed default schema is shown as "default". */
const schemaLabel = (schema: string) => schema || 'default';

type Props = {
  databaseName: string;
  type: SupportedConnectionTypes;
  schema: Table[];
  schemaNames?: string[];
  isLoading: boolean;
  filter?: string;
  /**
   * Let `filter` also match column names, keeping the tables that have a
   * matching column. Defaults to false: tables and schemas only.
   */
  matchColumns?: boolean;
  hideSchemaLevel?: boolean;
  /**
   * Connection the schema belongs to. Written into drag payloads so drop
   * targets can tell which connection an object came from.
   */
  connectionId?: string;
  /**
   * Enable dragging schema/table/view/column rows into editors. Defaults to
   * false so existing callers are unaffected.
   */
  draggable?: boolean;
  /** Right-click handler for rows. Nothing is attached when omitted. */
  onContextMenu?: (
    event: React.MouseEvent<HTMLDivElement>,
    node: SchemaTreeNodeRef,
  ) => void;
  /**
   * Buttons at the far right of every schema row, in this order. Clicking
   * one does not expand or collapse the schema. None when omitted.
   */
  schemaActions?: ReadonlyArray<SchemaTreeSchemaAction>;
};

/**
 * A version of SchemaTreeViewer that accepts schema as a prop
 * instead of using useAppContext. This is used for connection-based
 * schema display in the SQL tool.
 */
export const SchemaTreeViewerWithSchema: React.FC<Props> = React.memo(
  ({
    databaseName,
    type,
    schema: tables = [],
    schemaNames,
    isLoading,
    filter = '',
    matchColumns = false,
    hideSchemaLevel = false,
    connectionId,
    draggable = false,
    onContextMenu,
    schemaActions,
  }) => {
    const [expandedItems, setExpandedItems] = React.useState<string[]>([
      databaseName,
    ]);

    const dedupedTables = React.useMemo(() => dedupeTables(tables), [tables]);

    const filteredTables = React.useMemo(() => {
      if (!filter) return dedupedTables;
      const lowerFilter = filter.toLowerCase();
      return dedupedTables.filter(
        (table) =>
          table.name.toLowerCase().includes(lowerFilter) ||
          schemaLabel(table.schema).toLowerCase().includes(lowerFilter) ||
          (matchColumns &&
            (table.columns ?? []).some((column) =>
              column.name.toLowerCase().includes(lowerFilter),
            )),
      );
    }, [dedupedTables, filter, matchColumns]);

    const schemaMap = React.useMemo(() => {
      const map = filteredTables.reduce<Record<string, Table[]>>(
        (acc, table) => {
          if (!acc[table.schema]) {
            acc[table.schema] = [];
          }
          acc[table.schema].push(table);
          return acc;
        },
        {},
      );

      if (schemaNames) {
        schemaNames.forEach((name) => {
          if (!map[name]) {
            map[name] = [];
          }
        });
      }
      return map;
    }, [filteredTables, schemaNames]);

    const hasData =
      filteredTables.length > 0 || (schemaNames && schemaNames.length > 0);

    const handleExpandedItemsChange = React.useCallback(
      (_: React.SyntheticEvent, newExpanded: string[]) => {
        setExpandedItems(newExpanded);
      },
      [],
    );

    // Update expanded items when database name changes
    React.useEffect(() => {
      setExpandedItems([databaseName]);
    }, [databaseName]);

    const dragContext = React.useMemo<SchemaTreeDragContext>(
      () => ({ connectionId, connectionType: type }),
      [connectionId, type],
    );

    const rowProps = useTreeRowProps(draggable, dragContext, onContextMenu);

    return (
      <Container data-testid="schema-tree">
        {isLoading && (
          <Box
            sx={{
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'center',
              padding: 4,
            }}
          >
            <CircularProgress size={24} />
          </Box>
        )}
        {!isLoading && !hasData && (
          <NoDataMessage>
            {filter ? 'No results found' : 'No Schema available'}
          </NoDataMessage>
        )}
        {!isLoading && hasData && (
          <StyledTreeView
            expandedItems={expandedItems}
            onExpandedItemsChange={handleExpandedItemsChange}
          >
            <TreeItem
              itemId={databaseName}
              label={
                <TreeItems.Database
                  label={databaseName || 'Database'}
                  icon={connectionIcon(type) || defaultIcon}
                  rootProps={rowProps({ kind: 'database', databaseName })}
                />
              }
            >
              {hideSchemaLevel &&
                filteredTables.map((table) => (
                  <RenderTree
                    key={tableTreeKey(table)}
                    table={table}
                    draggable={draggable}
                    dragContext={dragContext}
                    onContextMenu={onContextMenu}
                  />
                ))}
              {!hideSchemaLevel &&
                Object.entries(schemaMap).map(([schemaName, schemaTables]) => (
                  <TreeItem
                    key={schemaTreeKey(databaseName, schemaName)}
                    itemId={schemaTreeKey(databaseName, schemaName)}
                    label={
                      <TreeItems.Schema
                        label={schemaLabel(schemaName)}
                        rootProps={rowProps({
                          kind: 'schema',
                          databaseName,
                          schema: schemaName,
                        })}
                        actions={
                          schemaActions && schemaActions.length > 0
                            ? schemaActions.map((action) => (
                                <Tooltip key={action.id} title={action.label}>
                                  <IconButton
                                    size="small"
                                    data-testid={`schema-tree-row-action-${action.id}`}
                                    aria-label={`${action.label}: ${schemaLabel(schemaName)}`}
                                    // Kept from the row: no expand or collapse.
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      action.onSelect(schemaName);
                                    }}
                                    // Enter and Space press the button only.
                                    onKeyDown={(event) =>
                                      event.stopPropagation()
                                    }
                                    sx={{ p: 0.25, color: 'text.secondary' }}
                                  >
                                    <action.icon sx={{ fontSize: 14 }} />
                                  </IconButton>
                                </Tooltip>
                              ))
                            : undefined
                        }
                      />
                    }
                  >
                    {schemaTables.map((table) => (
                      <RenderTree
                        key={tableTreeKey(table)}
                        table={table}
                        draggable={draggable}
                        dragContext={dragContext}
                        onContextMenu={onContextMenu}
                      />
                    ))}
                  </TreeItem>
                ))}
            </TreeItem>
          </StyledTreeView>
        )}
      </Container>
    );
  },
);

SchemaTreeViewerWithSchema.displayName = 'SchemaTreeViewerWithSchema';
