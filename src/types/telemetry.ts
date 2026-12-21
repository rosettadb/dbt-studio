export type TelemetryOverrideReason =
  | 'test_or_ci'
  | 'development'
  | 'env_var'
  | 'enterprise_policy'
  | null;

export type TelemetryCategory = 'usage' | 'crash';

export type TelemetryBatchCategory = TelemetryCategory | 'mixed';

export interface TelemetryResource {
  app_version: string;
  env: 'production' | 'development';
  os: string;
  os_version: string;
  arch: string;
  distribution: string;
  cpu_bucket: string;
  memory_gb_bucket: string;
}

export interface TelemetryEventPayload {
  name: string;
  category: TelemetryCategory;
  ts: string;
  attrs: Record<string, unknown>;
}

export interface TelemetryEventBatch {
  schema_version: 1;
  sent_at: string;
  resource: TelemetryResource;
  installation_id: string;
  session_id: string;
  events: TelemetryEventPayload[];
}

export interface TelemetryConsentUpdate {
  usageEnabled?: boolean;
  crashEnabled?: boolean;
  consentPrompted?: boolean;
}

export interface TelemetryState {
  usageEnabled: boolean;
  crashEnabled: boolean;
  effectiveUsageEnabled: boolean;
  effectiveCrashEnabled: boolean;
  usageLocked: boolean;
  crashLocked: boolean;
  locked: boolean;
  overrideReason: TelemetryOverrideReason;
  consentPrompted: boolean;
  installationId: string;
  endpoint: string;
  isCustomEndpoint: boolean;
  isDebugDryRun: boolean;
  queuedCount: number;
}

export interface TelemetryAuditEntry {
  id: string;
  timestamp: string;
  category: TelemetryBatchCategory;
  eventNames: string[];
  endpoint: string;
  status: 'sent' | 'dry_run';
  payload: unknown;
}

export interface TelemetryRendererErrorInput {
  kind: 'renderer_boundary' | 'renderer_unhandled';
  route: string;
  errorName?: string;
  message?: string;
}

export interface TelemetryRendererTrackInput {
  event: string;
  properties?: Record<string, unknown>;
}
