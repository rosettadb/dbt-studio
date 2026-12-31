import type { ExtensionRendererModule } from '../../extensionApi/renderer';
import { aiProvidersManifest } from '../../extensions/ai-providers/manifest.shared';
import { aiProvidersRenderer } from '../../extensions/ai-providers/renderer';
import { analyticsManifest } from '../../extensions/analytics/manifest.shared';
import { analyticsRenderer } from '../../extensions/analytics/renderer';
import { dbtManifest } from '../../extensions/dbt/manifest.shared';
import { dbtRenderer } from '../../extensions/dbt/renderer';
import { dbtChartsManifest } from '../../extensions/dbt-charts/manifest.shared';
import { dbtChartsRenderer } from '../../extensions/dbt-charts/renderer';
import { erDiagramManifest } from '../../extensions/er-diagram/manifest.shared';
import { erDiagramRenderer } from '../../extensions/er-diagram/renderer';
import { hubManifest } from '../../extensions/hub/manifest.shared';
import { hubRenderer } from '../../extensions/hub/renderer';
import { mediaManifest } from '../../extensions/media/manifest.shared';
import { mediaRenderer } from '../../extensions/media/renderer';
import { notebooksManifest } from '../../extensions/notebooks/manifest.shared';
import { notebooksRenderer } from '../../extensions/notebooks/renderer';
import { pipelineManifest } from '../../extensions/pipeline/manifest.shared';
import { pipelineRenderer } from '../../extensions/pipeline/renderer';
import { rosettaCliManifest } from '../../extensions/rosetta-cli/manifest.shared';
import { rosettaCliRenderer } from '../../extensions/rosetta-cli/renderer';
import { sqlManifest } from '../../extensions/sql/manifest.shared';
import { sqlRenderer } from '../../extensions/sql/renderer';
import { transferManifest } from '../../extensions/transfer/manifest.shared';
import { transferRenderer } from '../../extensions/transfer/renderer';
import { voiceManifest } from '../../extensions/voice/manifest.shared';
import { voiceRenderer } from '../../extensions/voice/renderer';

export interface BuiltinRendererExtension {
  /** The same manifest object the main-process list uses. */
  manifest: { publisher: string; name: string };
  /** Its UI half. */
  module: ExtensionRendererModule;
}

/**
 * The internal extensions compiled into the app, renderer side. This file
 * and `main/builtinExtensions.main.ts` are the only places outside
 * `src/extensions/` that import from it.
 */
export const builtinRendererExtensions: BuiltinRendererExtension[] = [
  { manifest: dbtManifest, module: dbtRenderer },
  { manifest: rosettaCliManifest, module: rosettaCliRenderer },
  { manifest: aiProvidersManifest, module: aiProvidersRenderer },
  { manifest: pipelineManifest, module: pipelineRenderer },
  // After Pipelines: the project agent lists the chart tools after the
  // pipeline tools.
  { manifest: dbtChartsManifest, module: dbtChartsRenderer },
  { manifest: sqlManifest, module: sqlRenderer },
  { manifest: erDiagramManifest, module: erDiagramRenderer },
  { manifest: analyticsManifest, module: analyticsRenderer },
  { manifest: notebooksManifest, module: notebooksRenderer },
  { manifest: mediaManifest, module: mediaRenderer },
  { manifest: transferManifest, module: transferRenderer },
  { manifest: hubManifest, module: hubRenderer },
  { manifest: voiceManifest, module: voiceRenderer },
];
