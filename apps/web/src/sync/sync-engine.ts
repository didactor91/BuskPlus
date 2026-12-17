/**
 * T-106 · sync engine (TDD §5.3 + ADR-007): flushes the outbox through
 * `POST /api/v1/sync`, keeps the queue on any failure, and retries with
 * exponential backoff (base × 2^(attempts−1), capped). Reconnecting on the
 * `online` event forces an immediate flush of the whole queue.
 *
 * Per-op results (T-105):
 * - `applied`/`duplicate` are successes: `duplicate` proves a replay reached
 *   the server, so the record leaves the queue either way.
 * - `conflict` (stale `version`, or a closed trip) and `rejected` are final
 *   answers: the record leaves the queue and the typed result is returned to
 *   the caller — never silently dropped. The caller resolves a conflict by
 *   `version` (fetch the current trip, re-apply on top of `currentVersion`).
 * - A mutation without a per-op answer is kept queued with backoff.
 */
import type { SyncOpResult, SyncRequest, SyncResponse } from '../api/contracts.js';
import { ApiError, ApiNetworkError } from '../api/errors.js';
import type { Outbox, OutboxRecord } from './outbox.js';
import { createOutbox } from './outbox.js';

export interface SyncApi {
  readonly sync: (request: SyncRequest) => Promise<SyncResponse>;
}

/** Target binding the `online` reconnect listener (a `Window` satisfies it). */
export interface OnlineEventTarget {
  addEventListener(type: string, listener: (event: Event) => void): void;
  removeEventListener(type: string, listener: (event: Event) => void): void;
}

export interface SyncConflictResult {
  readonly id: string;
  readonly tripId: string;
  readonly type: OutboxRecord['type'];
  readonly status: 'conflict';
  readonly code?: string;
  readonly detail?: string;
  /** Current trip version reported by the server (ADR-007). */
  readonly currentVersion?: number;
}

export interface FlushSummary {
  readonly kind: 'flushed';
  readonly applied: number;
  readonly duplicate: number;
  readonly conflicts: readonly SyncConflictResult[];
  readonly rejected: readonly SyncOpResult[];
  /** Sent mutations the server did not answer; kept queued with backoff. */
  readonly deferred: readonly string[];
  /** Shortest wait applied to the deferred mutations, when any. */
  readonly retryDelayMs?: number;
}

export type FlushResult =
  | { readonly kind: 'empty' }
  | { readonly kind: 'offline'; readonly retryDelayMs: number }
  | FlushSummary
  | {
      readonly kind: 'failed';
      readonly error: ApiError | ApiNetworkError;
      readonly retryDelayMs: number;
    }
  | { readonly kind: 'busy' };

export interface SyncEngineOptions {
  readonly api: SyncApi;
  readonly outbox?: Outbox;
  readonly now?: () => number;
  /** Backoff wait; defaults to a `setTimeout` promise (injectable in tests). */
  readonly delay?: (ms: number) => Promise<void>;
  readonly baseDelayMs?: number;
  readonly maxDelayMs?: number;
  /** Server accepts at most 200 mutations per batch (T-105). */
  readonly batchSize?: number;
  /** `navigator.onLine` probe; defaults to a truthful probe. */
  readonly isOnline?: () => boolean;
  /** Listener target for the `online` reconnect; defaults to `window`. */
  readonly onlineTarget?: OnlineEventTarget | null;
  /** Receives flushed summaries from automatic retries and online reconnects. */
  readonly onBackgroundFlush?: (summary: FlushSummary) => void;
}

export interface SyncEngine {
  flush(options?: { readonly force?: boolean }): Promise<FlushResult>;
  /** Binds the `online` reconnect listener. */
  start(): void;
  /** Unbinds the listener and cancels the pending retry. */
  stop(): void;
  pendingCount(): Promise<number>;
}

const defaultOnlineTarget = (): OnlineEventTarget | null =>
  typeof window !== 'undefined' && typeof window.addEventListener === 'function' ? window : null;

const truthyOnlineProbe = (): boolean =>
  typeof navigator === 'undefined' ? true : navigator.onLine !== false;

export function createSyncEngine(options: SyncEngineOptions): SyncEngine {
  const api = options.api;
  const outbox = options.outbox ?? createOutbox();
  const now = options.now ?? (() => Date.now());
  const delay =
    options.delay ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const baseDelayMs = options.baseDelayMs ?? 1000;
  const maxDelayMs = options.maxDelayMs ?? 60_000;
  const batchSize = options.batchSize ?? 200;
  const isOnline = options.isOnline ?? truthyOnlineProbe;

  /** Exponential backoff: first wait is the base, then base × 2^(n−1). */
  const delayFor = (attempts: number): number =>
    Math.min(baseDelayMs * 2 ** Math.max(0, attempts - 1), maxDelayMs);

  let flushing = false;
  let stopped = false;
  let retryGeneration = 0;
  let onlineTarget: OnlineEventTarget | null = null;
  let handleOnline: ((event: Event) => void) | null = null;

  const scheduleRetry = (delayMs: number): void => {
    const generation = ++retryGeneration;
    void delay(delayMs).then(() => {
      if (stopped || generation !== retryGeneration) return;
      void flush()
        .then(reportBackground)
        .catch(() => undefined);
    });
  };

  /** Bumps attempts and next-attempt times; returns the shortest wait. */
  const failRecords = async (records: readonly OutboxRecord[]): Promise<number> => {
    if (records.length === 0) return baseDelayMs;
    const at = now();
    let shortest = Number.POSITIVE_INFINITY;
    const entries = records.map((record) => {
      const attempts = record.attempts + 1;
      const wait = delayFor(attempts);
      shortest = Math.min(shortest, wait);
      return { id: record.id, attempts, nextAttemptAt: at + wait };
    });
    await outbox.reschedule(entries);
    return shortest === Number.POSITIVE_INFINITY ? baseDelayMs : shortest;
  };

  const toWireMutation = (record: OutboxRecord): SyncRequest['mutations'][number] => ({
    id: record.id,
    tripId: record.tripId,
    type: record.type,
    payload: record.payload,
  });

  const flush = async (flushOptions?: { readonly force?: boolean }): Promise<FlushResult> => {
    if (flushing) return { kind: 'busy' };
    flushing = true;
    try {
      if (!isOnline()) {
        const retryDelayMs = delayFor(1);
        if ((await outbox.count()) > 0) scheduleRetry(retryDelayMs);
        return { kind: 'offline', retryDelayMs };
      }

      const queued =
        flushOptions?.force === true ? await outbox.records() : await outbox.due(now());
      const batch = queued.slice(0, batchSize);
      if (batch.length === 0) {
        return { kind: 'empty' };
      }

      let response: SyncResponse;
      try {
        response = await api.sync({ mutations: batch.map(toWireMutation) });
      } catch (cause: unknown) {
        const error =
          cause instanceof ApiError || cause instanceof ApiNetworkError
            ? cause
            : new ApiNetworkError(cause);
        const retryDelayMs = await failRecords(batch);
        scheduleRetry(retryDelayMs);
        return { kind: 'failed', error, retryDelayMs };
      }

      const answered = new Map(response.results.map((result) => [result.id, result]));
      let applied = 0;
      let duplicate = 0;
      const conflicts: SyncConflictResult[] = [];
      const rejected: SyncOpResult[] = [];
      const deferred: string[] = [];
      const answeredRecords: OutboxRecord[] = [];

      for (const record of batch) {
        const result = answered.get(record.id);
        if (result === undefined) {
          // No per-op answer: keep queued and back off like a failed batch.
          deferred.push(record.id);
          continue;
        }
        if (result.status === 'applied' || result.status === 'duplicate') {
          if (result.status === 'applied') applied += 1;
          else duplicate += 1;
          answeredRecords.push(record);
        } else if (result.status === 'conflict') {
          conflicts.push({
            id: result.id,
            tripId: result.tripId,
            type: result.type,
            status: 'conflict',
            ...(result.code !== undefined ? { code: result.code } : {}),
            ...(result.detail !== undefined ? { detail: result.detail } : {}),
            ...(result.currentVersion !== undefined
              ? { currentVersion: result.currentVersion }
              : {}),
          });
          answeredRecords.push(record);
        } else {
          rejected.push(result);
          answeredRecords.push(record);
        }
      }

      for (const record of answeredRecords) {
        await outbox.remove(record.id);
      }

      const deferredRecords = batch.filter((record) => deferred.includes(record.id));
      if (deferredRecords.length > 0) {
        const retryDelayMs = await failRecords(deferredRecords);
        scheduleRetry(retryDelayMs);
        return {
          kind: 'flushed',
          applied,
          duplicate,
          conflicts,
          rejected,
          deferred: deferredRecords.map((record) => record.id),
          retryDelayMs,
        };
      }
      return {
        kind: 'flushed',
        applied,
        duplicate,
        conflicts,
        rejected,
        deferred: [],
      };
    } finally {
      flushing = false;
    }
  };

  /**
   * Background flushes drop nothing silently: retry/reschedule busy flushes
   * and hand conflicts or rejections to the caller-supplied listener.
   */
  const reportBackground = (result: FlushResult): void => {
    if (result.kind === 'busy') {
      scheduleRetry(baseDelayMs);
      return;
    }
    if (result.kind === 'flushed' && (result.conflicts.length > 0 || result.rejected.length > 0)) {
      options.onBackgroundFlush?.(result);
    }
  };

  return {
    flush,
    start: () => {
      stopped = false;
      const target =
        options.onlineTarget !== undefined ? options.onlineTarget : defaultOnlineTarget();
      if (target === null || onlineTarget !== null) return;
      handleOnline = () => {
        void flush({ force: true })
          .then(reportBackground)
          .catch(() => undefined);
      };
      target.addEventListener('online', handleOnline);
      onlineTarget = target;
    },
    stop: () => {
      stopped = true;
      retryGeneration += 1;
      if (onlineTarget !== null && handleOnline !== null) {
        onlineTarget.removeEventListener('online', handleOnline);
        onlineTarget = null;
        handleOnline = null;
      }
    },
    pendingCount: () => outbox.count(),
  };
}
