/**
 * T-102 · in-memory rate limiter (TDD §6: rate limiting on `/auth/*` and
 * writes; TDD §9: login attempt limiting). No external dependencies.
 *
 * Sliding window of attempt timestamps per key. `check` records an attempt
 * (every incoming request counts); `peek` observes without recording, so the
 * login route can decide "would this attempt be blocked?" before spending an
 * argon2 verification, and record only actual failures with `check`.
 * The tracked key count is capped so a flood of unique keys cannot grow the
 * map without bound.
 */
import type { FastifyRequest, preHandlerHookHandler } from 'fastify';

import { AppError } from '../core/errors';

export interface RateLimiterOptions {
  readonly windowMs: number;
  readonly max: number;
  /** Upper bound on tracked keys; the oldest-inserted key is evicted beyond it. */
  readonly maxTrackedKeys?: number;
  /** Injectable clock for deterministic tests. */
  readonly now?: () => number;
}

export interface RateLimitResult {
  readonly allowed: boolean;
  readonly remaining: number;
  readonly retryAfterSeconds: number;
}

export interface RateLimiter {
  /** Records an attempt for `key` and reports whether it is within budget. */
  check(key: string): RateLimitResult;
  /** Reports the state of `key` without recording an attempt. */
  peek(key: string): RateLimitResult;
  /** Clears the state of `key` (e.g. after a successful login). */
  reset(key: string): void;
}

export function createRateLimiter(options: RateLimiterOptions): RateLimiter {
  const { windowMs, max, maxTrackedKeys = 10_000, now = Date.now } = options;
  const buckets = new Map<string, number[]>();

  function freshResult(): RateLimitResult {
    return { allowed: true, remaining: max, retryAfterSeconds: 0 };
  }

  /** Drops timestamps outside the window; returns the live list or `undefined`. */
  function current(key: string): number[] | undefined {
    const stamps = buckets.get(key);
    if (stamps === undefined) {
      return undefined;
    }
    const cutoff = now() - windowMs;
    while (stamps.length > 0 && (stamps[0] ?? 0) <= cutoff) {
      stamps.shift();
    }
    if (stamps.length === 0) {
      buckets.delete(key);
      return undefined;
    }
    return stamps;
  }

  function result(stamps: number[], attempted: boolean): RateLimitResult {
    const count = stamps.length;
    const allowed = attempted ? count <= max : count < max;
    if (allowed) {
      return { allowed, remaining: Math.max(0, max - count), retryAfterSeconds: 0 };
    }
    const oldest = stamps[0] ?? now();
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now()) / 1000));
    return { allowed, remaining: 0, retryAfterSeconds };
  }

  return {
    check(key) {
      let stamps = current(key);
      if (stamps === undefined) {
        stamps = [];
        buckets.set(key, stamps);
        if (buckets.size > maxTrackedKeys) {
          const oldest = buckets.keys().next();
          if (oldest.value !== undefined) {
            buckets.delete(oldest.value);
          }
        }
      }
      // Rejected requests never extend the window: a flood cannot keep a key
      // blocked forever nor grow the bucket without bound.
      if (stamps.length >= max) {
        return result(stamps, false);
      }
      stamps.push(now());
      return { allowed: true, remaining: Math.max(0, max - stamps.length), retryAfterSeconds: 0 };
    },
    peek(key) {
      const stamps = current(key);
      return stamps === undefined ? freshResult() : result(stamps, false);
    },
    reset(key) {
      buckets.delete(key);
    },
  };
}

/**
 * Fastify `preHandler` that rate limits per key (default: client IP) and
 * answers 429 `RATE_LIMITED` with a `Retry-After` header once the budget is
 * exhausted. Reusable on write routes (TDD §6, T-105+).
 */
export function rateLimitPreHandler(
  limiter: RateLimiter,
  keyOf: (request: FastifyRequest) => string = (request) => request.ip,
): preHandlerHookHandler {
  return async (request, reply) => {
    const result = limiter.check(keyOf(request));
    if (!result.allowed) {
      reply.header('Retry-After', String(result.retryAfterSeconds));
      throw new AppError({
        code: 'RATE_LIMITED',
        status: 429,
        title: 'Too Many Requests',
        detail: 'Too many requests; retry later',
      });
    }
  };
}
