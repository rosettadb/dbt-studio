import type { ExtensionMainModule } from '../../extensionApi/main';
import { aiProvidersManifest } from '../../extensions/ai-providers/manifest.shared';
import { aiProvidersMain } from '../../extensions/ai-providers/main';
import { analyticsManifest } from '../../extensions/analytics/manifest.shared';
import { analyticsMain } from '../../extensions/analytics/main';
import { dbtManifest } from '../../extensions/dbt/manifest.shared';
import { dbtMain } from '../../extensions/dbt/main';
import { dbtChartsManifest } from '../../extensions/dbt-charts/manifest.shared';
import { dbtChartsMain } from '../../extensions/dbt-charts/main';
import { erDiagramManifest } from '../../extensions/er-diagram/manifest.shared';
import { hubManifest } from '../../extensions/hub/manifest.shared';
import { hubMain } from '../../extensions/hub/main';
import { mediaManifest } from '../../extensions/media/manifest.shared';
import { mediaMain } from '../../extensions/media/main';
import { notebooksManifest } from '../../extensions/notebooks/manifest.shared';
import { notebooksMain } from '../../extensions/notebooks/main';
import { pipelineManifest } from '../../extensions/pipeline/manifest.shared';
import { pipelineMain } from '../../extensions/pipeline/main';
import { rosettaCliManifest } from '../../extensions/rosetta-cli/manifest.shared';
import { rosettaCliMain } from '../../extensions/rosetta-cli/main';
import { sqlManifest } from '../../extensions/sql/manifest.shared';
import { sqlMain } from '../../extensions/sql/main';
import { transferManifest } from '../../extensions/transfer/manifest.shared';
import { transferMain } from '../../extensions/transfer/main';
import { voiceManifest } from '../../extensions/voice/manifest.shared';

export interface BuiltinMainExtension {
  /** The extension's manifest object (validated by the host). */
  manifest: unknown;
  /** Its main half. Absent when the extension only has a UI half. */
  module?: ExtensionMainModule;
  /**
   * Always on: shown on the Extensions screen with its switch greyed out.
   * Decided here and not in the manifest, so only an extension compiled
   * into Studio can be one.
   */
  locked?: boolean;
}

/**
 * The internal extensions compiled into the app, main-process side. This
 * file and `renderer/builtinExtensions.renderer.ts` are the only places
 * outside `src/extensions/` that import from it.
 */
export const builtinMainExtensions: BuiltinMainExtension[] = [
  { manifest: dbtManifest, module: dbtMain, locked: true },
  { manifest: rosettaCliManifest, module: rosettaCliMain, locked: true },
  // The AI assistant cannot run without the providers it ships with.
  { manifest: aiProvidersManifest, module: aiProvidersMain, locked: true },
  { manifest: pipelineManifest, module: pipelineMain },
  // After Pipelines: the project agent lists the chart tools after the
  // pipeline tools.
  { manifest: dbtChartsManifest, module: dbtChartsMain },
  { manifest: sqlManifest, module: sqlMain },
  // UI half only: the diagrams are drawn from tables Studio already loads.
  { manifest: erDiagramManifest },
  { manifest: analyticsManifest, module: analyticsMain },
  { manifest: notebooksManifest, module: notebooksMain },
  { manifest: mediaManifest, module: mediaMain },
  // Needs the Rosetta CLI extension; shows only with a CLI that can transfer.
  { manifest: transferManifest, module: transferMain },
  { manifest: hubManifest, module: hubMain },
  // UI half only: it speaks and listens through `api.ai.speech`.
  { manifest: voiceManifest },
];
