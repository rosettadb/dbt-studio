import {
  fileViewRegistry,
  registerFallbackFileView,
  registerFileView,
  resolveFileView,
  listFileViews,
} from './registry';
import { codeFileView } from './CodeFileView';
import { previewFileView } from './PreviewFileView';

// Each view's `priority` decides who wins when several match. Adding a
// file kind = one module exporting a FileViewDefinition + one line here.
// The pipeline view and the dbt Charts board view are registered by their
// extensions.
registerFileView(previewFileView);
registerFallbackFileView(codeFileView);

export { fileViewRegistry, registerFileView, resolveFileView, listFileViews };
export { ActiveFileView } from './ActiveFileView';
export type {
  FileViewDefinition,
  FileViewMatchContext,
  FileViewProps,
} from './types';
