import * as fs from 'fs-extra';
import * as path from 'path';
import {
  enhanceSelectedFile,
  type SelectedFileContext,
} from './selectedFileEnhancers';

// Context item interface for context providers (without messageId)
export interface ResolvedContextItem {
  id: string;
  type: string;
  name: string;
  description: string;
  content: string;
  metadata?: Record<string, any>;
}

export default class SelectedFileContextProvider {
  // Token counting cache for performance
  private static tokenCache = new Map<string, number>();

  /**
   * Resolve selected file context, with what the extension that knows the
   * file's kind adds about it (dbt: the kind of dbt file, a model's
   * dependencies)
   */
  static async resolveSelectedFileContext(
    filePath: string,
    projectPath: string,
  ): Promise<ResolvedContextItem> {
    try {
      const content = await fs.readFile(filePath, 'utf-8');
      const stats = await fs.stat(filePath);
      const relativePath = path.relative(projectPath, filePath);

      const enhancement = await enhanceSelectedFile({
        filePath,
        content,
        projectPath,
      });
      const { fileType, context: contextEnhancement } = enhancement;

      return {
        id: `selected-file:${filePath}`,
        type: 'file',
        name: path.basename(filePath),
        description: `Currently selected file: ${relativePath}`,
        content: this.formatFileContent(
          content,
          relativePath,
          contextEnhancement,
          enhancement.notes ?? [],
        ),
        metadata: {
          path: filePath,
          relativePath,
          size: stats.size,
          fileType,
          isSelected: true,
          language: this.detectLanguage(filePath),
          // The key the window has always read.
          dbtContext: contextEnhancement,
          tokenCount: this.countTokens(content),
          lastModified: stats.mtime.toISOString(),
        },
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);
      throw new Error(
        `Failed to resolve selected file context: ${errorMessage}`,
      );
    }
  }

  /**
   * Detect programming language from file extension
   */
  private static detectLanguage(filePath: string): string {
    const ext = path.extname(filePath).toLowerCase();
    const languageMap: Record<string, string> = {
      '.sql': 'sql',
      '.py': 'python',
      '.yml': 'yaml',
      '.yaml': 'yaml',
      '.json': 'json',
      '.md': 'markdown',
      '.txt': 'text',
      '.csv': 'csv',
    };

    return languageMap[ext] || 'text';
  }

  /**
   * Format file content for AI consumption
   */
  private static formatFileContent(
    content: string,
    relativePath: string,
    enhancement: SelectedFileContext,
    notes: ReadonlyArray<string>,
  ): string {
    let formattedContent = `Currently selected file: ${relativePath}\n\n`;

    // Add the summary of the extension that knows this kind of file
    if (enhancement.summary) {
      formattedContent += `File Summary: ${enhancement.summary}\n\n`;
    }

    // Add dependencies if present
    if (enhancement.dependencies && enhancement.dependencies.length > 0) {
      formattedContent += `Dependencies: ${enhancement.dependencies.join(', ')}\n\n`;
    }

    // Add what else it noted about the file
    if (notes.length > 0) {
      formattedContent += `Context: ${notes.join(', ')}\n\n`;
    }

    // Add the actual file content
    const language = this.getLanguageFromPath(relativePath);
    formattedContent += `\`\`\`${language}\n${content}\n\`\`\``;

    return formattedContent;
  }

  /**
   * Get language identifier for syntax highlighting
   */
  private static getLanguageFromPath(filePath: string): string {
    const ext = path.extname(filePath).toLowerCase();
    const languageMap: Record<string, string> = {
      '.sql': 'sql',
      '.py': 'python',
      '.yml': 'yaml',
      '.yaml': 'yaml',
      '.json': 'json',
      '.md': 'markdown',
    };

    return languageMap[ext] || '';
  }

  /**
   * Count tokens in text (enhanced version with caching)
   */
  private static countTokens(text: string): number {
    if (!text) return 0;

    // Check cache first
    if (this.tokenCache.has(text)) {
      return this.tokenCache.get(text)!;
    }

    // Rough approximation: ~4 characters per token for English text
    // For production, consider using tiktoken or similar
    const tokenCount = Math.ceil(text.length / 4);

    // Cache the result (with size limit)
    if (this.tokenCache.size > 1000) {
      // Clear cache when it gets too large
      this.tokenCache.clear();
    }
    this.tokenCache.set(text, tokenCount);

    return tokenCount;
  }

  /**
   * Clear token cache
   */
  static clearTokenCache(): void {
    this.tokenCache.clear();
  }
}
