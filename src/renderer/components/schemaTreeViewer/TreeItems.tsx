// TreeItems.tsx
import React from 'react';
import {
  TableChart,
  Schema as SchemaIcon,
  Key as KeyIcon,
  Link as LinkIcon,
  LooksOne as LooksOneIcon,
  Code as CodeIcon,
  CalendarToday as CalendarIcon,
  Tag as TagIcon,
  Numbers as NumbersIcon,
  CheckBox as BooleanIcon,
  QuestionMark as UnknownTypeIcon,
  Map as GeometryIcon,
} from '@mui/icons-material';
import {
  StyledTreeItem,
  StyledLabel,
  StyledColumnLabel,
  DatabaseIcon,
} from './styles';
import { ItemProps } from '../../../types/frontend';
import { OverflowTip } from '../overflowTip';

/**
 * Extra DOM props forwarded to the label's root element. Used to make rows
 * draggable, attach context menus, and expose `data-*` hooks for tests.
 * Optional everywhere, so existing callers render exactly as before.
 */
export type TreeItemRootProps = React.HTMLAttributes<HTMLDivElement> & {
  draggable?: boolean;
  [dataAttribute: `data-${string}`]: string | undefined;
};

type LabelProps = ItemProps & {
  rootProps?: TreeItemRootProps;
  /** Buttons at the far right of the row (schema rows only). */
  actions?: React.ReactNode;
};

const getColumnIcon = (
  typeName?: string,
  primaryKey?: boolean,
  foreignKey?: boolean,
) => {
  if (primaryKey)
    return <KeyIcon sx={{ color: '#f4b350', width: 14, height: 14 }} />;
  if (foreignKey)
    return <LinkIcon sx={{ color: '#f4b350', width: 14, height: 14 }} />;

  if (!typeName)
    return <UnknownTypeIcon sx={{ color: '#5f89f4', width: 14, height: 14 }} />;

  const lowerType = typeName.toLowerCase();

  if (
    lowerType.includes('int') ||
    lowerType.includes('serial') ||
    lowerType.includes('number')
  ) {
    return <LooksOneIcon sx={{ color: '#5f89f4', width: 14, height: 14 }} />;
  }
  if (
    lowerType.includes('char') ||
    lowerType.includes('text') ||
    lowerType.includes('string')
  ) {
    return <TagIcon sx={{ color: '#5f89f4', width: 14, height: 14 }} />;
  }
  if (lowerType.includes('bool')) {
    return <BooleanIcon sx={{ color: '#5f89f4', width: 14, height: 14 }} />;
  }
  if (
    lowerType.includes('date') ||
    lowerType.includes('time') ||
    lowerType.includes('interval')
  ) {
    return <CalendarIcon sx={{ color: '#5f89f4', width: 14, height: 14 }} />;
  }
  if (lowerType.includes('json') || lowerType.includes('xml')) {
    return <CodeIcon sx={{ color: '#5f89f4', width: 14, height: 14 }} />;
  }
  if (
    lowerType.includes('decimal') ||
    lowerType.includes('numeric') ||
    lowerType.includes('float')
  ) {
    return <NumbersIcon sx={{ color: '#5f89f4', width: 14, height: 14 }} />;
  }
  if (lowerType.includes('uuid')) {
    return <NumbersIcon sx={{ color: '#5f89f4', width: 14, height: 14 }} />;
  }
  if (
    lowerType.includes('blob') ||
    lowerType.includes('list') ||
    lowerType.includes('struct') ||
    lowerType.includes('map')
  ) {
    return <CodeIcon sx={{ color: '#5f89f4', width: 14, height: 14 }} />;
  }
  if (
    lowerType.includes('point') ||
    lowerType.includes('polygon') ||
    lowerType.includes('linestring') ||
    lowerType.includes('geometry')
  ) {
    return <GeometryIcon sx={{ color: '#5f89f4', width: 14, height: 14 }} />;
  }

  return <UnknownTypeIcon sx={{ color: '#5f89f4', width: 14, height: 14 }} />;
};

export const TreeItems = {
  Column: ({
    label,
    typeName,
    primaryKey,
    foreignKey,
    rootProps,
  }: LabelProps) => (
    // eslint-disable-next-line react/jsx-props-no-spreading
    <StyledTreeItem {...rootProps}>
      {getColumnIcon(typeName, primaryKey, foreignKey)}
      <StyledColumnLabel variant="caption">
        <OverflowTip placement="right">{label}</OverflowTip>
      </StyledColumnLabel>
    </StyledTreeItem>
  ),
  Schema: ({ label, rootProps, actions }: LabelProps) => (
    // eslint-disable-next-line react/jsx-props-no-spreading
    <StyledTreeItem {...rootProps} sx={actions ? { width: '100%' } : undefined}>
      <SchemaIcon sx={{ color: '#5f89f4', width: 14, height: 14 }} />
      <StyledLabel
        variant="caption"
        // With buttons the name takes the room up to them.
        sx={actions ? { flex: 1, minWidth: 0, width: 'auto' } : undefined}
      >
        <OverflowTip placement="right">{label}</OverflowTip>
      </StyledLabel>
      {actions}
    </StyledTreeItem>
  ),
  Table: ({ label, rootProps }: LabelProps) => (
    // eslint-disable-next-line react/jsx-props-no-spreading
    <StyledTreeItem {...rootProps}>
      <TableChart sx={{ color: '#5f89f4', width: 14, height: 14 }} />
      <StyledLabel variant="caption">
        <OverflowTip placement="right">{label}</OverflowTip>
      </StyledLabel>
    </StyledTreeItem>
  ),
  View: ({ label, rootProps }: LabelProps) => (
    // eslint-disable-next-line react/jsx-props-no-spreading
    <StyledTreeItem {...rootProps}>
      <TableChart sx={{ color: '#4db6ac', width: 14, height: 14 }} />
      <StyledLabel variant="caption">
        <OverflowTip placement="right">{label}</OverflowTip>
      </StyledLabel>
    </StyledTreeItem>
  ),
  Database: ({ label, icon, rootProps }: LabelProps) => (
    // eslint-disable-next-line react/jsx-props-no-spreading
    <StyledTreeItem {...rootProps}>
      {icon && <DatabaseIcon src={icon} alt="icon" />}
      <StyledLabel variant="caption">
        <OverflowTip placement="right">{label}</OverflowTip>
      </StyledLabel>
    </StyledTreeItem>
  ),
};
