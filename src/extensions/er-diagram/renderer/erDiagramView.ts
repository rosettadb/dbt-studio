/**
 * What the ER diagram shows of a graph, given the user's view choices.
 * Pure on purpose so it can be unit tested.
 */
import type { ErGraph } from './buildErGraph';

/** All columns, only keys and linked columns, or only table names. */
export type ErDetailLevel = 'all' | 'keys' | 'names';

export type ErViewOptions = {
  detailLevel: ErDetailLevel;
  /** Lines guessed from column names, not real foreign keys. */
  showGuessedLines: boolean;
  showViews: boolean;
};

export const DEFAULT_ER_VIEW_OPTIONS: ErViewOptions = {
  detailLevel: 'all',
  showGuessedLines: true,
  showViews: true,
};

/**
 * The tables with only the columns the detail level shows. Keys only keeps
 * primary keys, linked columns and any column a line ends at, so every line
 * still has a row to attach to. Names only keeps no columns.
 */
export const columnsForDetailLevel = (
  graph: ErGraph,
  detailLevel: ErDetailLevel,
): ErGraph => {
  if (detailLevel === 'all') return graph;
  const lineEnds = new Set<string>();
  graph.relationships.forEach((r) => {
    lineEnds.add(`${r.parentTableId}\0${r.parentColumn}`);
    lineEnds.add(`${r.childTableId}\0${r.childColumn}`);
  });
  return {
    ...graph,
    tables: graph.tables.map((table) => ({
      ...table,
      columns:
        detailLevel === 'names'
          ? []
          : table.columns.filter(
              (column) =>
                column.isPrimaryKey ||
                column.isForeignKey ||
                lineEnds.has(`${table.id}\0${column.name}`),
            ),
    })),
  };
};

/**
 * What is not drawn: views when they are off, tables the user hid, guessed
 * lines when they are off, and lines that lost a table at either end.
 */
export const hiddenErElements = (
  graph: ErGraph,
  options: Pick<ErViewOptions, 'showGuessedLines' | 'showViews'>,
  hiddenTableIds: ReadonlySet<string>,
) => {
  const tableIds = new Set(
    graph.tables
      .filter(
        (table) =>
          hiddenTableIds.has(table.id) || (!options.showViews && table.isView),
      )
      .map((table) => table.id),
  );
  const relationshipIds = new Set(
    graph.relationships
      .filter(
        (r) =>
          (!options.showGuessedLines && r.inferred) ||
          tableIds.has(r.parentTableId) ||
          tableIds.has(r.childTableId),
      )
      .map((r) => r.id),
  );
  return { tableIds, relationshipIds };
};

/**
 * A table, the drawn lines that touch it and the tables at their other ends:
 * what stays bright when the table is clicked.
 */
export const relatedErElements = (
  graph: ErGraph,
  tableId: string,
  hiddenRelationshipIds: ReadonlySet<string>,
) => {
  const tableIds = new Set([tableId]);
  const relationshipIds = new Set<string>();
  graph.relationships.forEach((r) => {
    if (hiddenRelationshipIds.has(r.id)) return;
    if (r.parentTableId !== tableId && r.childTableId !== tableId) return;
    relationshipIds.add(r.id);
    tableIds.add(r.parentTableId);
    tableIds.add(r.childTableId);
  });
  return { tableIds, relationshipIds };
};

/**
 * A line and the two tables it joins: what stays bright when the line is
 * clicked.
 */
export const linkedErElements = (graph: ErGraph, relationshipId: string) => {
  const relationship = graph.relationships.find((r) => r.id === relationshipId);
  return {
    tableIds: new Set(
      relationship
        ? [relationship.parentTableId, relationship.childTableId]
        : [],
    ),
    relationshipIds: new Set(relationship ? [relationshipId] : []),
  };
};
