import React from 'react';
import {
  Divider,
  ListItemIcon,
  ListItemText,
  ListSubheader,
  Menu,
  MenuItem,
} from '@mui/material';
import {
  ContentCopy,
  Code,
  DriveFileRenameOutline,
  Input,
  PlayArrow,
  Refresh,
} from '@mui/icons-material';
import type { SchemaTreeNodeRef } from './types';

export type SchemaTreeMenuAction =
  | 'insert-name'
  | 'copy-name'
  | 'copy-qualified-name'
  | 'copy-columns'
  | 'generate-select'
  | 'generate-select-columns'
  | 'generate-count'
  | 'generate-insert'
  | 'generate-select-column'
  | 'generate-select-distinct'
  | 'generate-count-by'
  | 'preview'
  | 'rename'
  | 'refresh';

export type SchemaTreeContextMenuState = {
  mouseX: number;
  mouseY: number;
  node: SchemaTreeNodeRef;
} | null;

export type SchemaTreeMenuCapabilities = {
  /** Host can insert text into an editor (enables Insert / Generate items). */
  insert?: boolean;
  /** Host can run SQL and show results (enables Preview data). */
  preview?: boolean;
  /** Host can rename this node (enables Rename). */
  rename?: boolean;
  /** Host can refresh the schema. */
  refresh?: boolean;
};

/** An entry the host adds to the menu of every schema. */
export type SchemaTreeSchemaAction = {
  /** Also the entry's test id: `schema-tree-menu-<id>`. */
  id: string;
  label: string;
  /** Rendered with `fontSize="small"`. */
  icon: React.ComponentType<any>;
  onSelect: (schema: string) => void;
};

type Props = {
  state: SchemaTreeContextMenuState;
  onClose: () => void;
  onAction: (action: SchemaTreeMenuAction, node: SchemaTreeNodeRef) => void;
  capabilities?: SchemaTreeMenuCapabilities;
  /** Shown under the menu's own entries of a schema, in this order. */
  schemaActions?: ReadonlyArray<SchemaTreeSchemaAction>;
};

type Entry =
  | {
      type: 'item';
      action: SchemaTreeMenuAction;
      label: string;
      icon: React.ReactNode;
    }
  | { type: 'schema-action'; schemaAction: SchemaTreeSchemaAction }
  | { type: 'divider' }
  | { type: 'header'; label: string };

const item = (
  action: SchemaTreeMenuAction,
  label: string,
  icon: React.ReactNode,
): Entry => ({ type: 'item', action, label, icon });
const divider = (): Entry => ({ type: 'divider' });
const header = (label: string): Entry => ({ type: 'header', label });

const copyIcon = <ContentCopy fontSize="small" />;
const codeIcon = <Code fontSize="small" />;

const buildEntries = (
  node: SchemaTreeNodeRef,
  caps: SchemaTreeMenuCapabilities,
  schemaActions: ReadonlyArray<SchemaTreeSchemaAction>,
): Entry[] => {
  const entries: Entry[] = [];
  const push = (...items: Entry[]) => entries.push(...items);

  switch (node.kind) {
    case 'database':
      push(item('copy-name', 'Copy name', copyIcon));
      break;

    case 'schema':
      if (caps.insert) {
        push(item('insert-name', 'Insert name', <Input fontSize="small" />));
      }
      push(item('copy-name', 'Copy name', copyIcon));
      if (node.schema && schemaActions.length > 0) {
        push(
          divider(),
          ...schemaActions.map(
            (schemaAction): Entry => ({ type: 'schema-action', schemaAction }),
          ),
        );
      }
      break;

    case 'table':
    case 'view': {
      if (caps.insert) {
        push(item('insert-name', 'Insert name', <Input fontSize="small" />));
      }
      push(
        item('copy-name', 'Copy name', copyIcon),
        item('copy-qualified-name', 'Copy qualified name', copyIcon),
      );
      if (node.columns && node.columns.length > 0) {
        push(item('copy-columns', 'Copy column list', copyIcon));
      }
      if (caps.insert) {
        push(
          divider(),
          header('Generate SQL'),
          item('generate-select', 'SELECT *', codeIcon),
        );
        if (node.columns && node.columns.length > 0) {
          push(item('generate-select-columns', 'SELECT columns', codeIcon));
        }
        push(item('generate-count', 'COUNT(*)', codeIcon));
        if (node.kind === 'table') {
          push(item('generate-insert', 'INSERT template', codeIcon));
        }
      }
      if (caps.preview) {
        push(
          divider(),
          item('preview', 'Preview data', <PlayArrow fontSize="small" />),
        );
      }
      if (caps.rename) {
        push(
          divider(),
          item(
            'rename',
            node.kind === 'view' ? 'Rename view' : 'Rename table',
            <DriveFileRenameOutline fontSize="small" />,
          ),
        );
      }
      break;
    }

    case 'column':
      if (caps.insert) {
        push(item('insert-name', 'Insert name', <Input fontSize="small" />));
      }
      push(
        item('copy-name', 'Copy name', copyIcon),
        item('copy-qualified-name', 'Copy qualified name', copyIcon),
      );
      if (caps.insert) {
        push(
          divider(),
          header('Generate SQL'),
          item('generate-select-column', 'SELECT column', codeIcon),
          item('generate-select-distinct', 'SELECT DISTINCT', codeIcon),
          item('generate-count-by', 'COUNT(*) GROUP BY', codeIcon),
        );
      }
      if (caps.rename) {
        push(
          divider(),
          item(
            'rename',
            'Rename column',
            <DriveFileRenameOutline fontSize="small" />,
          ),
        );
      }
      break;

    default:
      break;
  }

  if (caps.refresh) {
    push(
      divider(),
      item('refresh', 'Refresh schema', <Refresh fontSize="small" />),
    );
  }

  return entries;
};

const NO_SCHEMA_ACTIONS: ReadonlyArray<SchemaTreeSchemaAction> = [];

/**
 * Right-click menu for Data tree nodes. Purely presentational: it decides
 * which entries to show from the node kind and host capabilities, and reports
 * the chosen action through `onAction`. An entry the host added to schemas
 * (`schemaActions`) calls its own `onSelect` instead.
 */
export const SchemaTreeContextMenu: React.FC<Props> = ({
  state,
  onClose,
  onAction,
  capabilities = {},
  schemaActions = NO_SCHEMA_ACTIONS,
}) => {
  const entries = React.useMemo(
    () => (state ? buildEntries(state.node, capabilities, schemaActions) : []),
    [state, capabilities, schemaActions],
  );

  const handleClick = (action: SchemaTreeMenuAction) => {
    if (!state) return;
    const { node } = state;
    onClose();
    onAction(action, node);
  };

  const handleSchemaAction = (schemaAction: SchemaTreeSchemaAction) => {
    if (!state) return;
    const { schema } = state.node;
    onClose();
    if (schema) schemaAction.onSelect(schema);
  };

  return (
    <Menu
      open={state !== null}
      onClose={onClose}
      anchorReference="anchorPosition"
      anchorPosition={
        state !== null ? { top: state.mouseY, left: state.mouseX } : undefined
      }
      slotProps={{ paper: { sx: { minWidth: 200 } } }}
      MenuListProps={{ dense: true, 'aria-label': 'Schema object actions' }}
      data-testid="schema-tree-context-menu"
    >
      {entries.map((entry, index) => {
        if (entry.type === 'divider') {
          // eslint-disable-next-line react/no-array-index-key
          return <Divider key={`divider-${index}`} />;
        }
        if (entry.type === 'header') {
          return (
            <ListSubheader
              key={`header-${entry.label}`}
              disableSticky
              sx={{ lineHeight: '28px', fontSize: '0.7rem' }}
            >
              {entry.label}
            </ListSubheader>
          );
        }
        const id = entry.type === 'item' ? entry.action : entry.schemaAction.id;
        const label =
          entry.type === 'item' ? entry.label : entry.schemaAction.label;
        return (
          <MenuItem
            key={id}
            onClick={() =>
              entry.type === 'item'
                ? handleClick(entry.action)
                : handleSchemaAction(entry.schemaAction)
            }
            data-testid={`schema-tree-menu-${id}`}
            sx={{ fontSize: '0.8rem', py: 0.5, px: 1.5 }}
          >
            <ListItemIcon sx={{ minWidth: 28 }}>
              {entry.type === 'item' ? (
                entry.icon
              ) : (
                <entry.schemaAction.icon fontSize="small" />
              )}
            </ListItemIcon>
            <ListItemText
              primary={label}
              primaryTypographyProps={{ fontSize: '0.8rem' }}
            />
          </MenuItem>
        );
      })}
    </Menu>
  );
};
