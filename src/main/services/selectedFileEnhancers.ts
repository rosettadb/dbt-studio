/**
 * What an extension adds about the file the user has open when it goes to
 * the AI assistant as context. The dbt extension says what kind of dbt file
 * it is and what a model depends on.
 */
export interface SelectedFileContext {
  /** The kind of file, in the extension's own terms (`model`, `macro`, ...). */
  type: string;
  /** One line about the file, shown to the assistant as "File Summary". */
  summary?: string;
  /** Names of what the file depends on, shown as "Dependencies". */
  dependencies?: string[];
  /** Anything else; sent to the window with the context item. */
  metadata: Record<string, any>;
}

export interface SelectedFileEnhancement {
  /** The kind of file; `other` when it is nothing special. */
  fileType: string;
  context: SelectedFileContext;
  /** Short remarks, shown to the assistant as one "Context:" line. */
  notes?: string[];
}

export type SelectedFileEnhancer = (file: {
  filePath: string;
  content: string;
  projectPath: string;
}) =>
  | Promise<SelectedFileEnhancement | undefined>
  | SelectedFileEnhancement
  | undefined;

const enhancers: SelectedFileEnhancer[] = [];

/** Adds an enhancer. Returns the function that takes it out again. */
export const registerSelectedFileEnhancer = (
  enhancer: SelectedFileEnhancer,
): (() => void) => {
  enhancers.push(enhancer);
  return () => {
    const index = enhancers.indexOf(enhancer);
    if (index >= 0) enhancers.splice(index, 1);
  };
};

const PLAIN_FILE: SelectedFileEnhancement = {
  fileType: 'other',
  context: { type: 'other', metadata: { fileType: 'other' } },
};

/**
 * What the first enhancer that knows the file says about it; a plain file
 * when none does.
 */
export const enhanceSelectedFile = async (file: {
  filePath: string;
  content: string;
  projectPath: string;
}): Promise<SelectedFileEnhancement> => {
  // One after the other: the first answer wins.
  // eslint-disable-next-line no-restricted-syntax
  for (const enhancer of enhancers) {
    // eslint-disable-next-line no-await-in-loop
    const enhancement = await enhancer(file);
    if (enhancement) return enhancement;
  }
  return PLAIN_FILE;
};
