/* eslint-disable no-template-curly-in-string */
import type * as monaco from 'monaco-editor';
import type {
  PythonCompletionContributor,
  PythonCompletionPosition,
} from '../../../../extensionApi/studio/pythonCompletions';
import * as languageIntelligenceService from './languageIntelligence.service';

type Monaco = typeof monaco;

type DbtPythonContext =
  | { kind: 'dbt-ref'; partial: string }
  | { kind: 'dbt-source-name'; partial: string }
  | { kind: 'dbt-source-table'; sourceName: string; partial: string };

/** Whether the cursor is inside `dbt.ref(` or `dbt.source(`. */
function detectDbtContext(upToCursor: string): DbtPythonContext | null {
  // `dbt.ref('`
  const dbtRef = upToCursor.match(/\bdbt\.ref\(\s*(['"]?)([^'")\s]*)$/);
  if (dbtRef) return { kind: 'dbt-ref', partial: dbtRef[2] };

  // `dbt.source('source_name', '`
  const dbtSourceTable = upToCursor.match(
    /\bdbt\.source\(\s*(['"])([^'"]+)\1\s*,\s*(['"]?)([^'")\s]*)$/,
  );
  if (dbtSourceTable)
    return {
      kind: 'dbt-source-table',
      sourceName: dbtSourceTable[2],
      partial: dbtSourceTable[4],
    };

  // `dbt.source('`
  const dbtSourceName = upToCursor.match(
    /\bdbt\.source\(\s*(['"]?)([^'",)\s]*)$/,
  );
  if (dbtSourceName)
    return { kind: 'dbt-source-name', partial: dbtSourceName[2] };

  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// dbt Python API snippets (shown in normal code context)
// ─────────────────────────────────────────────────────────────────────────────
function buildDbtSnippets(
  monacoNs: Monaco,
  range: monaco.IRange,
): monaco.languages.CompletionItem[] {
  const S = monacoNs.languages.CompletionItemKind.Snippet;
  const Fn = monacoNs.languages.CompletionItemKind.Function;
  const rule = monacoNs.languages.CompletionItemInsertTextRule.InsertAsSnippet;
  return [
    {
      label: 'dbt model function',
      kind: S,
      insertText: [
        'def model(dbt, session):',
        '    dbt.config(materialized="${1|table,incremental|}")',
        '    df = dbt.ref("${2:model_name}")',
        '    return df',
      ].join('\n'),
      insertTextRules: rule,
      documentation: 'dbt Python model entry-point boilerplate',
      detail: 'dbt model boilerplate',
      range,
    },
    {
      label: 'dbt.ref',
      kind: Fn,
      insertText: 'dbt.ref("${1:model_name}")',
      insertTextRules: rule,
      documentation: 'Reference another dbt model. Returns a DataFrame.',
      detail: 'dbt.ref(model_name: str) -> DataFrame',
      range,
    },
    {
      label: 'dbt.source',
      kind: Fn,
      insertText: 'dbt.source("${1:source_name}", "${2:table_name}")',
      insertTextRules: rule,
      documentation: 'Reference a dbt source table.',
      detail: 'dbt.source(source_name: str, table_name: str) -> DataFrame',
      range,
    },
    {
      label: 'dbt.config',
      kind: Fn,
      insertText: 'dbt.config(materialized="${1|table,incremental,view|}")',
      insertTextRules: rule,
      documentation: 'Set model configuration in a Python model.',
      detail: 'dbt.config(**kwargs)',
      range,
    },
    {
      label: 'dbt.config incremental',
      kind: S,
      insertText: [
        'dbt.config(',
        '    materialized="incremental",',
        '    unique_key="${1:id}",',
        '    incremental_strategy="${2|merge,delete+insert,append|}",',
        ')',
      ].join('\n'),
      insertTextRules: rule,
      documentation: 'Incremental dbt Python model config block.',
      detail: 'dbt.config (incremental)',
      range,
    },
    {
      label: 'dbt.get_spark_session',
      kind: Fn,
      insertText: 'spark = dbt.get_spark_session()',
      insertTextRules: rule,
      documentation: 'Get the active Spark session (Databricks adapter).',
      detail: 'dbt.get_spark_session() -> SparkSession',
      range,
    },
  ];
}

/**
 * dbt in the Python autocomplete: the models and sources of the project
 * inside `dbt.ref(` and `dbt.source(`, and the dbt Python API snippets in
 * ordinary code.
 */
export const createDbtPythonCompletions = (
  monacoNs: Monaco,
): PythonCompletionContributor => ({
  id: 'dbt',
  codeSnippets: (range) => buildDbtSnippets(monacoNs, range),
  itemsAt: async ({
    lineUpToCursor,
    projectId,
    range,
  }: PythonCompletionPosition) => {
    const ctx = detectDbtContext(lineUpToCursor);
    if (!ctx) return null;
    switch (ctx.kind) {
      case 'dbt-ref': {
        const res = await languageIntelligenceService.listModels(projectId);
        const lowerPartial = ctx.partial.toLowerCase();
        return res.models
          .filter(
            (m) =>
              !ctx.partial || m.name.toLowerCase().startsWith(lowerPartial),
          )
          .slice(0, 200)
          .map((m) => ({
            label: m.name,
            kind: monacoNs.languages.CompletionItemKind.Module,
            insertText: m.name,
            detail: m.packageName,
            documentation: m.description,
            range,
          }));
      }

      case 'dbt-source-name': {
        const res = await languageIntelligenceService.listSources(projectId);
        const names = [...new Set(res.sources.map((s) => s.sourceName))];
        const lowerPartial = ctx.partial.toLowerCase();
        return names
          .filter(
            (n) => !ctx.partial || n.toLowerCase().startsWith(lowerPartial),
          )
          .map((n) => ({
            label: n,
            kind: monacoNs.languages.CompletionItemKind.Module,
            insertText: n,
            range,
          }));
      }

      case 'dbt-source-table': {
        const res = await languageIntelligenceService.listSources(projectId);
        const lowerPartial = ctx.partial.toLowerCase();
        return res.sources
          .filter((s) => s.sourceName === ctx.sourceName)
          .filter(
            (s) =>
              !ctx.partial ||
              s.tableName.toLowerCase().startsWith(lowerPartial),
          )
          .slice(0, 200)
          .map((s) => ({
            label: s.tableName,
            kind: monacoNs.languages.CompletionItemKind.Field,
            insertText: s.tableName,
            documentation: s.description,
            range,
          }));
      }

      default:
        return null;
    }
  },
});
