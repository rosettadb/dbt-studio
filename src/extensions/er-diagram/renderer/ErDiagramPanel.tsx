import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  MenuItem,
  TextField,
  Typography,
  type SxProps,
  type Theme,
} from '@mui/material';
import { ErDiagram } from './ErDiagram';
import { buildErGraph, type ErTableInput } from './buildErGraph';
import {
  erLayoutKey,
  loadErLastSchema,
  saveErLastSchema,
} from './erDiagramStorage';

type Props = {
  tables: ErTableInput[];
  /** Every schema of the connection, also the ones without tables. */
  schemaNames?: string[];
  /** Schema shown first, e.g. the one the user clicked. */
  initialSchema?: string;
  /**
   * Schema shown when there is no `initialSchema` and none was remembered;
   * else the first schema by name.
   */
  defaultSchema?: string;
  /**
   * The connection or instance, for remembering the last schema, the view
   * choices and each schema's layout. Without it nothing is remembered
   * apart from view choices shared by such diagrams.
   */
  storageKey?: string;
  /**
   * The connection or instance name, put before the schema in the exported
   * file's name: `<prefix>-<schema>-er-diagram.png`.
   */
  exportPrefix?: string;
  isLoading?: boolean;
  error?: string | null;
  /** Shown at the start of the header row, e.g. a title. */
  headerStart?: React.ReactNode;
  /** Spacing of the header row, which differs between a window and a tab. */
  headerSx?: SxProps<Theme>;
  /** Called with the schema picked in the dropdown. */
  onSchemaChange?: (schema: string) => void;
};

const LegendLine: React.FC<{ dashed?: boolean; label: string }> = ({
  dashed,
  label,
}) => (
  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
    <Box
      sx={{
        width: 24,
        borderTop: 2,
        borderTopStyle: dashed ? 'dashed' : 'solid',
        borderColor: dashed ? 'text.secondary' : 'primary.main',
      }}
    />
    <Typography variant="caption" color="text.secondary">
      {label}
    </Typography>
  </Box>
);

/**
 * Above this many tables, laying the diagram out can freeze the app for a
 * few seconds, so it is drawn only when asked.
 */
export const LARGE_SCHEMA_TABLES = 300;

/**
 * The ER diagram of one schema with its legend, counts and schema picker.
 * Fills its parent's height. Shows `initialSchema` until another is picked;
 * without one, the schema shown last time.
 */
export const ErDiagramPanel: React.FC<Props> = ({
  tables,
  schemaNames: allSchemaNames,
  initialSchema,
  defaultSchema,
  storageKey,
  exportPrefix,
  isLoading,
  error,
  headerStart,
  headerSx,
  onSchemaChange,
}) => {
  // Empty schemas are listed too, like in the tree, and show "No tables".
  const schemaNames = useMemo(() => {
    const names = new Set([
      ...(allSchemaNames ?? []),
      ...tables.map((t) => t.schema),
    ]);
    if (initialSchema) names.add(initialSchema);
    return Array.from(names).sort();
  }, [allSchemaNames, tables, initialSchema]);
  // The schema picked in the dropdown, `null` until one is picked (an unnamed
  // schema '' is a schema too). Until then `initialSchema`, which can arrive
  // after the panel mounts (a tab whose data is still loading).
  const [pickedSchema, setSchema] = useState<string | null>(null);
  // The large schema the user chose to draw anyway.
  const [largeSchemaDrawn, setLargeSchemaDrawn] = useState<string | null>(null);
  const [lastSchema] = useState(() =>
    storageKey ? loadErLastSchema(storageKey) : null,
  );

  const shownSchema: string | undefined =
    [pickedSchema, initialSchema, lastSchema, defaultSchema].find(
      (name): name is string => name != null && schemaNames.includes(name),
    ) ?? schemaNames[0];

  useEffect(() => {
    // An unnamed schema ('') is a schema too, so it is remembered as well.
    if (storageKey && shownSchema !== undefined)
      saveErLastSchema(storageKey, shownSchema);
  }, [storageKey, shownSchema]);

  const graph = useMemo(
    () => buildErGraph(tables.filter((t) => t.schema === shownSchema)),
    [tables, shownSchema],
  );
  const guessedCount = graph.relationships.filter((r) => r.inferred).length;
  const foreignKeyCount = graph.relationships.length - guessedCount;

  let body: React.ReactNode;
  if (isLoading) {
    body = (
      <Box sx={{ height: '100%', display: 'grid', placeItems: 'center' }}>
        <CircularProgress />
      </Box>
    );
  } else if (error) {
    body = (
      <Box sx={{ p: 3 }}>
        <Alert severity="error">{error}</Alert>
      </Box>
    );
  } else if (graph.tables.length === 0) {
    body = (
      <Box
        sx={{
          height: '100%',
          display: 'grid',
          placeItems: 'center',
          color: 'text.secondary',
        }}
      >
        No tables in this schema.
      </Box>
    );
  } else if (
    graph.tables.length > LARGE_SCHEMA_TABLES &&
    largeSchemaDrawn !== shownSchema
  ) {
    body = (
      <Box
        sx={{
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 2,
          color: 'text.secondary',
        }}
      >
        This schema has {graph.tables.length} tables. Drawing them all can take
        a while.
        <Button
          variant="outlined"
          size="small"
          onClick={() => setLargeSchemaDrawn(shownSchema)}
        >
          Draw anyway
        </Button>
      </Box>
    );
  } else {
    body = (
      <ErDiagram
        graph={graph}
        exportName={
          exportPrefix ? `${exportPrefix}-${shownSchema}` : shownSchema
        }
        layoutKey={
          storageKey && shownSchema !== undefined
            ? erLayoutKey(storageKey, shownSchema)
            : undefined
        }
        viewOptionsKey={storageKey}
      />
    );
  }

  return (
    <Box
      sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}
      data-testid="er-diagram-panel"
    >
      <Box
        sx={[
          {
            display: 'flex',
            alignItems: 'flex-end',
            gap: 3,
            flexWrap: 'wrap',
          },
          ...(Array.isArray(headerSx) ? headerSx : [headerSx]),
        ]}
      >
        <Box sx={{ mr: 'auto' }}>{headerStart}</Box>
        {!isLoading && !error && schemaNames.length > 0 && (
          <>
            {/* Only the kinds of line the diagram actually has. */}
            {graph.relationships.length > 0 && (
              <Box
                sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}
                data-testid="er-diagram-legend"
              >
                {foreignKeyCount > 0 && <LegendLine label="Foreign key" />}
                {guessedCount > 0 && (
                  <LegendLine dashed label="Matched by column name" />
                )}
              </Box>
            )}
            <Typography variant="body2" color="text.secondary">
              {graph.tables.length}{' '}
              {graph.tables.length === 1 ? 'table' : 'tables'} ·{' '}
              {graph.relationships.length}{' '}
              {graph.relationships.length === 1
                ? 'relationship'
                : 'relationships'}
              {guessedCount > 0 && ` (${guessedCount} matched by name)`}
            </Typography>
            <TextField
              select
              size="small"
              label="Schema"
              value={shownSchema ?? ''}
              onChange={(e) => {
                setSchema(e.target.value);
                onSchemaChange?.(e.target.value);
              }}
              sx={{ minWidth: 200 }}
              data-testid="er-diagram-schema-select"
            >
              {schemaNames.map((name) => (
                <MenuItem key={name} value={name}>
                  {name}
                </MenuItem>
              ))}
            </TextField>
          </>
        )}
      </Box>
      <Box
        sx={{
          flex: 1,
          minHeight: 0,
          overflow: 'hidden',
          borderTop: 1,
          borderColor: 'divider',
        }}
      >
        {body}
      </Box>
    </Box>
  );
};
