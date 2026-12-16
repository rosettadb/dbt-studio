import * as path from 'path';
import type { SelectedFileEnhancement } from '../../../extensionApi/studioMain/agentFileContext';
import { ProjectsService } from '../../../extensionApi/studioMain/services';
import LineageService from './lineage.service';

// DBT file type definitions
export type DBTFileType =
  | 'model'
  | 'macro'
  | 'test'
  | 'snapshot'
  | 'seed'
  | 'schema'
  | 'project_config'
  | 'other';

// DBT context enhancement interface
export interface DBTContextEnhancement {
  type: DBTFileType;
  summary?: string;
  dependencies?: string[];
  metadata: Record<string, any>;
}

/**
 * What dbt knows about the file the user has open, for the AI assistant:
 * the kind of dbt file it is, a model's dependencies (from the manifest,
 * through lineage), the models and sources of a schema file, the macros of
 * a macro file.
 */
export default class DbtSelectedFileContext {
  /**
   * Detect DBT file type based on file path and content
   */
  static detectFileType(filePath: string): DBTFileType {
    const normalizedPath = filePath.replace(/\\/g, '/');

    // Path-based detection
    if (normalizedPath.includes('/models/')) return 'model';
    if (normalizedPath.includes('/macros/')) return 'macro';
    if (normalizedPath.includes('/tests/')) return 'test';
    if (normalizedPath.includes('/snapshots/')) return 'snapshot';
    if (normalizedPath.includes('/seeds/')) return 'seed';

    // File name-based detection
    const fileName = path.basename(filePath);
    if (fileName === 'dbt_project.yml') return 'project_config';
    if (fileName.endsWith('schema.yml') || fileName.endsWith('_schema.yml'))
      return 'schema';
    if (fileName.includes('schema') && fileName.endsWith('.yml'))
      return 'schema';

    return 'other';
  }

  /**
   * Enhance context with DBT-specific information
   */
  static async enhance(
    filePath: string,
    content: string,
    fileType: DBTFileType,
    projectPath?: string,
  ): Promise<DBTContextEnhancement> {
    switch (fileType) {
      case 'model':
        return this.enhanceModelContext(filePath, content, projectPath);
      case 'schema':
        return this.enhanceSchemaContext(filePath, content);
      case 'macro':
        return this.enhanceMacroContext(filePath, content);
      case 'test':
        return this.enhanceTestContext(filePath, content);
      default:
        return {
          type: fileType,
          metadata: {
            fileType,
            hasDBTSyntax: this.hasDBTSyntax(content),
          },
        };
    }
  }

  /**
   * Enhance model context with dependencies and metadata
   */
  private static async enhanceModelContext(
    filePath: string,
    content: string,
    projectPath?: string,
  ): Promise<DBTContextEnhancement> {
    const modelName = path.basename(filePath, '.sql');
    let dependencies: string[] = [];

    // Try to use LineageService for accurate dependency resolution
    if (projectPath) {
      try {
        const projects = await ProjectsService.loadProjects();
        const project = projects.find((p) => p.path === projectPath);

        if (project) {
          // We need to handle potential circular dependency if LineageService imports this service
          // But typically LineageService imports ProjectsService.
          // We need to import LineageService inside method or ensure no cycle.
          // We will import at top level but ensure LineageService doesn't import this.

          const { modelId } = await LineageService.getCurrentModelId({
            projectId: project.id,
            filePath,
          });

          if (modelId) {
            const upstream = await LineageService.getUpstreamModels({
              projectId: project.id,
              modelId,
              depth: 1,
            });

            // Filter out the current model if it appears
            dependencies = upstream.nodes
              .filter((n) => n.uniqueId !== modelId)
              .map((n) => n.name);
          }
        }
      } catch (e) {
        // Fallback to regex if Lineage service fails (e.g. project not compiled)
        dependencies = this.extractModelDependencies(content);
      }
    } else {
      dependencies = this.extractModelDependencies(content);
    }

    // If LineageService found nothing (maybe isolated node), try regex fallback?
    // Actually LineageService is authoritative. If it says 0, it means 0 (or manifest broken).
    // But safely falling back is okay.
    if (dependencies.length === 0) {
      dependencies = this.extractModelDependencies(content);
    }

    const columns = this.extractColumnReferences(content);
    const materializations = this.extractMaterializations(content);
    const hasConfig = content.includes('{{ config(');

    return {
      type: 'model',
      summary: `DBT model "${modelName}" with ${dependencies.length} dependencies`,
      dependencies,
      metadata: {
        modelName,
        columns: columns.slice(0, 10), // Limit to first 10 columns
        materializations,
        hasConfig,
        hasJinja: this.hasJinjaSyntax(content),
        lineCount: content.split('\n').length,
      },
    };
  }

  /**
   * Enhance schema context with model and source information
   */
  private static enhanceSchemaContext(
    filePath: string,
    content: string,
  ): DBTContextEnhancement {
    try {
      // Basic YAML parsing for schema files
      const models = this.extractYAMLModels(content);
      const sources = this.extractYAMLSources(content);

      return {
        type: 'schema',
        summary: `Schema configuration with ${models.length} models and ${sources.length} sources`,
        dependencies: [],
        metadata: {
          models: models.slice(0, 5), // Limit to first 5 models
          sources: sources.slice(0, 5), // Limit to first 5 sources
          hasTests: content.includes('tests:'),
          hasDocumentation: content.includes('description:'),
        },
      };
    } catch (error) {
      return {
        type: 'schema',
        summary: 'Schema configuration file',
        dependencies: [],
        metadata: {
          parseError: true,
          hasTests: content.includes('tests:'),
          hasDocumentation: content.includes('description:'),
        },
      };
    }
  }

  /**
   * Enhance macro context
   */
  private static enhanceMacroContext(
    filePath: string,
    content: string,
  ): DBTContextEnhancement {
    const macroName = path.basename(filePath, '.sql');
    const macroDefinitions = this.extractMacroDefinitions(content);

    return {
      type: 'macro',
      summary: `DBT macro file with ${macroDefinitions.length} macro definitions`,
      dependencies: [],
      metadata: {
        macroName,
        macroDefinitions: macroDefinitions.slice(0, 5),
        hasDocumentation: content.includes('{%- docs '),
      },
    };
  }

  /**
   * Enhance test context
   */
  private static enhanceTestContext(
    filePath: string,
    content: string,
  ): DBTContextEnhancement {
    const testName = path.basename(filePath, '.sql');
    const testedModels = this.extractModelDependencies(content);

    return {
      type: 'test',
      summary: `DBT test "${testName}" testing ${testedModels.length} models`,
      dependencies: testedModels,
      metadata: {
        testName,
        testedModels: testedModels.slice(0, 5),
        isGenericTest: content.includes('{{ test_'),
      },
    };
  }

  /**
   * Extract model dependencies from SQL content
   */
  private static extractModelDependencies(content: string): string[] {
    const dependencies: string[] = [];

    // Extract ref() calls
    const refMatches =
      content.match(/\{\{\s*ref\(['"`]([^'"`]+)['"`]\)\s*\}\}/g) || [];
    refMatches.forEach((match) => {
      const refMatch = match.match(/ref\(['"`]([^'"`]+)['"`]\)/);
      if (refMatch) {
        dependencies.push(refMatch[1]);
      }
    });

    // Extract source() calls
    const sourceMatches =
      content.match(
        /\{\{\s*source\(['"`]([^'"`]+)['"`],\s*['"`]([^'"`]+)['"`]\)\s*\}\}/g,
      ) || [];
    sourceMatches.forEach((match) => {
      const sourceMatch = match.match(
        /source\(['"`]([^'"`]+)['"`],\s*['"`]([^'"`]+)['"`]\)/,
      );
      if (sourceMatch) {
        dependencies.push(`${sourceMatch[1]}.${sourceMatch[2]}`);
      }
    });

    return [...new Set(dependencies)]; // Remove duplicates
  }

  /**
   * Extract column references from SQL content
   */
  private static extractColumnReferences(content: string): string[] {
    const columns: string[] = [];

    // Simple column extraction from SELECT statements
    const selectMatches = content.match(/SELECT\s+([\s\S]*?)\s+FROM/gi) || [];
    selectMatches.forEach((match) => {
      const columnPart = match
        .replace(/SELECT\s+/i, '')
        .replace(/\s+FROM$/i, '');
      const columnLines = columnPart.split(',');
      columnLines.forEach((line) => {
        const trimmed = line.trim();
        if (trimmed && !trimmed.includes('*')) {
          // Extract column name (basic parsing)
          const columnMatch = trimmed.match(/(\w+)(?:\s+as\s+\w+)?/i);
          if (columnMatch) {
            columns.push(columnMatch[1]);
          }
        }
      });
    });

    return [...new Set(columns)].slice(0, 20); // Limit and remove duplicates
  }

  /**
   * Extract materialization configurations
   */
  private static extractMaterializations(content: string): string[] {
    const materializations: string[] = [];

    const configMatches =
      content.match(/\{\{\s*config\(([\s\S]*?)\)\s*\}\}/g) || [];
    configMatches.forEach((match) => {
      const matMatch = match.match(/materialized\s*=\s*['"`]([^'"`]+)['"`]/);
      if (matMatch) {
        materializations.push(matMatch[1]);
      }
    });

    return materializations;
  }

  /**
   * Extract YAML models (basic parsing)
   */
  private static extractYAMLModels(content: string): string[] {
    const models: string[] = [];
    const lines = content.split('\n');

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (line.trim().startsWith('- name:')) {
        const nameMatch = line.match(/- name:\s*['"`]?([^'"`\s]+)['"`]?/);
        if (nameMatch) {
          models.push(nameMatch[1]);
        }
      }
    }

    return models;
  }

  /**
   * Extract YAML sources (basic parsing)
   */
  private static extractYAMLSources(content: string): string[] {
    const sources: string[] = [];
    const lines = content.split('\n');
    let inSources = false;

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (line.trim().startsWith('sources:')) {
        inSources = true;
      } else if (inSources && line.trim().startsWith('models:')) {
        inSources = false;
      } else if (inSources && line.trim().startsWith('- name:')) {
        const nameMatch = line.match(/- name:\s*['"`]?([^'"`\s]+)['"`]?/);
        if (nameMatch) {
          sources.push(nameMatch[1]);
        }
      }
    }

    return sources;
  }

  /**
   * Extract macro definitions
   */
  private static extractMacroDefinitions(content: string): string[] {
    const macros: string[] = [];
    const macroMatches = content.match(/\{%\s*macro\s+(\w+)\s*\(/g) || [];

    macroMatches.forEach((match) => {
      const macroMatch = match.match(/macro\s+(\w+)/);
      if (macroMatch) {
        macros.push(macroMatch[1]);
      }
    });

    return macros;
  }

  /**
   * Check if content has DBT syntax
   */
  private static hasDBTSyntax(content: string): boolean {
    return (
      content.includes('{{') ||
      content.includes('{%') ||
      content.includes('ref(') ||
      content.includes('source(')
    );
  }

  /**
   * Check if content has Jinja syntax
   */
  private static hasJinjaSyntax(content: string): boolean {
    return content.includes('{%') || content.includes('{{');
  }
}

/** The lines of the "Context:" row the assistant gets with the file. */
const notesOf = (enhancement: DBTContextEnhancement): string[] => {
  const notes: string[] = [];
  if (enhancement.metadata.hasConfig) notes.push('Has DBT config');
  if (enhancement.metadata.hasJinja) notes.push('Uses Jinja templating');
  if (enhancement.metadata.hasTests) notes.push('Has tests defined');
  if (enhancement.metadata.hasDocumentation) notes.push('Has documentation');
  return notes;
};

/** Given to `api.ai.agents.addFileContextEnhancer`. */
export const enhanceSelectedFile = async (file: {
  filePath: string;
  content: string;
  projectPath: string;
}): Promise<SelectedFileEnhancement> => {
  const fileType = DbtSelectedFileContext.detectFileType(file.filePath);
  const context = await DbtSelectedFileContext.enhance(
    file.filePath,
    file.content,
    fileType,
    file.projectPath,
  );
  return { fileType, context, notes: notesOf(context) };
};
