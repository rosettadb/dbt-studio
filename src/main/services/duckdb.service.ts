import { app } from 'electron';
import path from 'path';
import fs from 'fs-extra';
import type { DuckDBInstance } from '@duckdb/node-api';
import {
  DuckDBStatus,
  DuckDBLockStatus,
  DuckDBMetadataPayload,
  DuckDBDiagnostics,
  DuckDBLeakInfo,
  DuckDBConnectionSample,
} from '../../types/backend';
import { openDuckDB } from '../utils/duckdbOpen';
import {
  PRE_V2_BACKUP_DIRNAME,
  storageVersionLabel,
} from '../../shared/duckdbVersion';
import { getDuckDbEngineVersion } from '../utils/duckdbEngineVersion';

const DB_FILENAME = 'main.duckdb';
const MAX_POOL_SIZE = 10;
const CONNECTION_TIMEOUT_MS = 5000;

interface PooledConnection {
  id: string;
  connection: any;
  inUse: boolean;
  acquiredAt?: number;
  acquiredBy?: string;
  refCount: number;
}

export default class DuckDBBootstrap {
  private static instance: DuckDBInstance | null = null;

  private static status: DuckDBStatus = 'missing';

  private static dbPath: string = '';

  private static pool: PooledConnection[] = [];

  private static waitQueue: Array<(connection: any) => void> = [];

  private static initializationPromise: Promise<void> | null = null;

  private static factoryResetInProgress = false;

  private static lastError: string | undefined;

  private static storageVersion: string | undefined;

  private static backupPath: string | undefined;

  private static backupError: string | undefined;

  /**
   * Copies main.duckdb (and its WAL) once, before DuckDB 2.0 first opens
   * it, so going back to Studio 1.8 always has an untouched file. A failed
   * copy is logged and shown in Settings, never blocks startup, and is
   * tried again next start.
   */
  static async backupBeforeV2(dbPath: string): Promise<void> {
    const { default: databaseStore } = await import('../database');
    const settings = await databaseStore.getField('settings');
    if (settings?.duckdbV2BackupDone) {
      this.backupPath = settings.duckdbV2BackupPath;
      return;
    }

    const backupDir = path.join(path.dirname(dbPath), PRE_V2_BACKUP_DIRNAME);
    const backupFile = path.join(backupDir, path.basename(dbPath));
    try {
      let backupPath: string | undefined;
      if (await fs.pathExists(backupFile)) {
        // Made on an earlier start; the marker was lost (e.g. a settings
        // save from a stale copy). Never overwrite the first copy.
        backupPath = backupDir;
      } else if (await fs.pathExists(dbPath)) {
        backupPath = backupDir;
        await fs.ensureDir(backupPath);
        await fs.copy(dbPath, backupFile);
        const walPath = `${dbPath}.wal`;
        if (await fs.pathExists(walPath)) {
          await fs.copy(walPath, path.join(backupPath, path.basename(walPath)));
        }
        // eslint-disable-next-line no-console
        console.log(`[DuckDB] Backed up main.duckdb to ${backupPath}`);
      }
      // A fresh install has nothing to back up.
      await databaseStore.updateField('settings', (current) => ({
        ...current,
        duckdbV2BackupDone: true,
        duckdbV2BackupPath: backupPath,
      }));
      this.backupPath = backupPath;
      this.backupError = undefined;
    } catch (error) {
      this.backupError = (error as Error)?.message ?? String(error);
      // eslint-disable-next-line no-console
      console.error('[DuckDB] Backup before DuckDB 2.0 failed:', error);
    }
  }

  private static async readStorageVersion(): Promise<void> {
    this.storageVersion = undefined;
    if (!this.instance || this.dbPath === ':memory:') return;
    let connection: any = null;
    try {
      connection = await this.instance.connect();
      const result = await connection.runAndReadAll(
        "SELECT tags['storage_version'] FROM duckdb_databases() WHERE database_name = current_database()",
      );
      const value = result.getRows()[0]?.[0];
      this.storageVersion = typeof value === 'string' ? value : undefined;
    } catch (error) {
      // eslint-disable-next-line no-console
      console.warn('[DuckDB] Could not read storage version:', error);
    } finally {
      try {
        connection?.closeSync?.();
      } catch {
        // ignore
      }
    }
  }

  static async initialize(): Promise<void> {
    if (this.factoryResetInProgress) {
      throw new Error('DuckDB is unavailable during factory reset');
    }
    if (this.initializationPromise) return this.initializationPromise;

    this.initializationPromise = (async () => {
      try {
        this.status = 'initializing';
        const userDataPath = app.getPath('userData');
        this.dbPath = path.join(userDataPath, DB_FILENAME);

        // Ensure directory exists
        await fs.ensureDir(userDataPath);

        this.lastError = undefined;
        await this.backupBeforeV2(this.dbPath);

        // DuckDB creates the file when it is missing, readable by DuckDB
        // 1.4+. An existing file keeps its own storage version.
        this.instance = await openDuckDB(this.dbPath);
        await this.readStorageVersion();

        this.status = 'ready';
        // eslint-disable-next-line no-console
        console.log(`[DuckDB] Initialized at ${this.dbPath}`);
      } catch (error) {
        // eslint-disable-next-line no-console
        console.error('[DuckDB] Initialization failed:', error);
        this.lastError = (error as Error)?.message ?? String(error);

        try {
          // eslint-disable-next-line no-console
          console.log('[DuckDB] Falling back to in-memory database');
          this.instance = await openDuckDB(':memory:');
          this.status = 'fallback_memory';
          this.dbPath = ':memory:';
        } catch (fallbackError) {
          this.status = 'error';
          this.lastError =
            `${this.lastError ?? ''}\nIn-memory fallback also failed: ${(fallbackError as Error)?.message ?? String(fallbackError)}`.trim();
          // eslint-disable-next-line no-console
          console.error('[DuckDB] Fallback failed:', fallbackError);
        }
      }
    })();

    return this.initializationPromise;
  }

  static async getConnection(purpose: string = 'unknown'): Promise<any> {
    await this.initialize();

    if (
      (this.status !== 'ready' && this.status !== 'fallback_memory') ||
      !this.instance
    ) {
      throw new Error(`DuckDB is not ready. Status: ${this.status}`);
    }

    // Simple pool management
    // 1. Try to find an existing idle connection
    let pooled = this.pool.find((p) => !p.inUse);

    if (!pooled) {
      // 2. If pool not full, create new connection
      if (this.pool.length < MAX_POOL_SIZE) {
        const connection = await this.instance.connect();
        pooled = {
          id: Math.random().toString(36).substring(7),
          connection,
          inUse: false,
          refCount: 0,
        };
        this.pool.push(pooled);
      } else {
        // 3. Wait for connection
        return new Promise((resolve, reject) => {
          let timeout: ReturnType<typeof setTimeout>;

          const resolveWrapper = (conn: any) => {
            clearTimeout(timeout);
            const p = this.pool.find((x) => x.connection === conn);
            if (p) {
              p.inUse = true;
              p.acquiredAt = Date.now();
              p.acquiredBy = purpose;
              p.refCount += 1;
            }
            resolve(conn);
          };

          timeout = setTimeout(() => {
            const index = this.waitQueue.indexOf(resolveWrapper);
            if (index > -1) {
              this.waitQueue.splice(index, 1);
              reject(new Error('DuckDB connection pool exhausted (timeout)'));
            }
          }, CONNECTION_TIMEOUT_MS);

          this.waitQueue.push(resolveWrapper);
        });
      }
    }

    pooled.inUse = true;
    pooled.acquiredAt = Date.now();
    pooled.acquiredBy = purpose;
    pooled.refCount += 1;

    return pooled.connection;
  }

  static async releaseConnection(connection: any): Promise<void> {
    const pooled = this.pool.find((p) => p.connection === connection);
    if (pooled) {
      // Check if there are waiters
      if (this.waitQueue.length > 0) {
        const next = this.waitQueue.shift();
        if (next) {
          // Pass connection directly to waiter
          // Waiter will update metadata
          next(connection);
          return;
        }
      }

      pooled.inUse = false;
      pooled.acquiredBy = undefined;
      pooled.acquiredAt = undefined;
    }
  }

  // Helper to run a block with a connection
  static async withConnection<T>(
    callback: (connection: any) => Promise<T>,
    purpose: string,
  ): Promise<T> {
    const connection = await this.getConnection(purpose);
    try {
      return await callback(connection);
    } finally {
      await this.releaseConnection(connection);
    }
  }

  static async getMetadata(): Promise<DuckDBMetadataPayload> {
    let sizeBytes = 0;
    let fileExists = false;
    try {
      if (this.dbPath && (await fs.pathExists(this.dbPath))) {
        const stats = await fs.stat(this.dbPath);
        sizeBytes = stats.size;
        fileExists = true;
      }
    } catch (e) {
      // ignore
    }

    const activeConnections = this.pool.filter((p) => p.inUse).length;

    const duckdbVersion = getDuckDbEngineVersion();

    // Determine lock status
    let lockStatus: DuckDBLockStatus = 'unknown';
    if (this.status === 'ready') {
      lockStatus = activeConnections > 0 ? 'active' : 'idle';
      if (activeConnections >= MAX_POOL_SIZE) {
        lockStatus = 'contended';
      }
    }

    return {
      path: this.dbPath,
      sizeBytes,
      sizeHumanReadable: this.formatBytes(sizeBytes),
      status: this.status,
      lockStatus,
      lastCheckedAt: new Date().toISOString(),
      initialized: this.status === 'ready',
      poolSize: this.pool.length,
      activeConnections,
      maxConnections: MAX_POOL_SIZE,
      fileExists,
      duckdbVersion,
      storageVersion: this.storageVersion,
      storageVersionLabel: this.storageVersion
        ? storageVersionLabel(this.storageVersion)
        : undefined,
      lastError: this.lastError,
      backupPath: this.backupPath,
      backupError: this.backupError,
    };
  }

  static async refreshMetadata(): Promise<DuckDBMetadataPayload> {
    return this.getMetadata();
  }

  static async reinitialize(options?: {
    dropExisting?: boolean;
  }): Promise<DuckDBMetadataPayload> {
    // Close all connections
    await this.shutdown();
    this.factoryResetInProgress = false;

    if (options?.dropExisting && this.dbPath) {
      try {
        await fs.remove(this.dbPath);
        // eslint-disable-next-line no-console
        console.log('[DuckDB] Dropped existing database file');
      } catch (e) {
        // eslint-disable-next-line no-console
        console.error('[DuckDB] Failed to delete database file:', e);
      }
    }

    this.initializationPromise = null;
    await this.initialize();
    return this.getMetadata();
  }

  static async diagnose(): Promise<DuckDBDiagnostics> {
    const metadata = await this.getMetadata();
    const now = Date.now();

    const leaks: DuckDBLeakInfo[] = this.pool
      .filter(
        (p) => p.inUse && p.acquiredAt && now - p.acquiredAt > 5 * 60 * 1000,
      ) // > 5 mins
      .map((p) => ({
        id: p.id,
        heldForMs: now - (p.acquiredAt || 0),
        acquiredBy: p.acquiredBy ? [p.acquiredBy] : [],
        acquiredAt: new Date(p.acquiredAt || 0).toISOString(),
      }));

    const connectionsSample: DuckDBConnectionSample[] = this.pool.map((p) => ({
      id: p.id,
      inUse: p.inUse,
      refCount: p.refCount,
      acquiredBy: p.acquiredBy ? [p.acquiredBy] : [],
      holdTimeMs: p.inUse && p.acquiredAt ? now - p.acquiredAt : 0,
    }));

    // Calculate average hold time (simplified, just current hold times)
    const activeHoldTimes = this.pool
      .filter((p) => p.inUse && p.acquiredAt)
      .map((p) => now - (p.acquiredAt || 0));

    const averageHoldTime =
      activeHoldTimes.length > 0
        ? activeHoldTimes.reduce((a, b) => a + b, 0) / activeHoldTimes.length
        : 0;

    return {
      metadata,
      leaks,
      pool: {
        activeConnections: this.pool.filter((p) => p.inUse).length,
        totalConnections: this.pool.length,
        maxConnections: MAX_POOL_SIZE,
        peakActive: 0, // Not tracked yet
        averageHoldTime,
      },
      connectionsSample,
    };
  }

  static async shutdown(): Promise<void> {
    this.waitQueue = [];

    this.pool.forEach(({ connection }) => {
      try {
        connection.closeSync?.();
      } catch {
        // Continue closing the remaining handles.
      }
    });
    this.pool = [];

    if (this.instance) {
      try {
        this.instance.closeSync();
      } catch {
        // The instance may already be closed by its final connection.
      }
      this.instance = null;
    }
    this.status = 'stopped';
    this.initializationPromise = null;
  }

  static async beginFactoryReset(): Promise<void> {
    this.factoryResetInProgress = true;
    await this.shutdown();
  }

  static cancelFactoryReset(): void {
    this.factoryResetInProgress = false;
  }

  private static formatBytes(bytes: number, decimals = 2): string {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const dm = decimals < 0 ? 0 : decimals;
    const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB', 'ZB', 'YB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${parseFloat((bytes / k ** i).toFixed(dm))} ${sizes[i]}`;
  }
}
