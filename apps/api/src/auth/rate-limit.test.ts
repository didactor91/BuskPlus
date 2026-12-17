/**
 * T-102 · in-memory rate limiter (TDD §6: rate limiting on /auth/* and writes;
 * TDD §9: login attempt limiting). No external dependencies.
 */
import { describe, expect, it } from 'vitest';

import { createRateLimiter } from './rate-limit';

function fakeClock() {
  let nowMs = 0;
  return {
    now: () => nowMs,
    advance: (ms: number) => {
      nowMs += ms;
    },
  };
}

describe('in-memory rate limiter (TDD §6, §9)', () => {
  it('allows up to max attempts per window and blocks the rest', () => {
    const clock = fakeClock();
    const limiter = createRateLimiter({ windowMs: 60_000, max: 2, now: clock.now });

    expect(limiter.check('k')).toMatchObject({ allowed: true, remaining: 1 });
    expect(limiter.check('k')).toMatchObject({ allowed: true, remaining: 0 });

    const blocked = limiter.check('k');
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);
  });

  it('slides the window, so old attempts expire', () => {
    const clock = fakeClock();
    const limiter = createRateLimiter({ windowMs: 1_000, max: 1, now: clock.now });

    expect(limiter.check('k').allowed).toBe(true);
    clock.advance(500);
    expect(limiter.check('k').allowed).toBe(false);
    clock.advance(1_100); // every attempt from the window has now expired
    expect(limiter.check('k').allowed).toBe(true);
  });

  it('reports the retry delay until the oldest attempt leaves the window', () => {
    const clock = fakeClock();
    const limiter = createRateLimiter({ windowMs: 5_000, max: 1, now: clock.now });

    limiter.check('k');
    clock.advance(1_000);

    expect(limiter.check('k').retryAfterSeconds).toBe(4);
  });

  it('does not record rejected attempts, so a flood cannot extend the window', () => {
    const clock = fakeClock();
    const limiter = createRateLimiter({ windowMs: 1_000, max: 1, now: clock.now });

    expect(limiter.check('k').allowed).toBe(true);
    clock.advance(400);
    expect(limiter.check('k').allowed).toBe(false);
    clock.advance(300);
    const denied = limiter.check('k');
    expect(denied.allowed).toBe(false);
    expect(denied.retryAfterSeconds).toBe(1);
    // t=1000: the original attempt expired despite the rejected requests
    clock.advance(300);
    expect(limiter.check('k').allowed).toBe(true);
  });

  it('tracks keys independently', () => {
    const clock = fakeClock();
    const limiter = createRateLimiter({ windowMs: 60_000, max: 1, now: clock.now });

    expect(limiter.check('a').allowed).toBe(true);
    expect(limiter.check('b').allowed).toBe(true);
    expect(limiter.check('a').allowed).toBe(false);
  });

  it('peek observes without recording an attempt', () => {
    const clock = fakeClock();
    const limiter = createRateLimiter({ windowMs: 60_000, max: 2, now: clock.now });

    limiter.check('k');
    expect(limiter.peek('k')).toMatchObject({ allowed: true, remaining: 1 });
    expect(limiter.peek('k')).toMatchObject({ allowed: true, remaining: 1 });
    expect(limiter.check('k')).toMatchObject({ allowed: true, remaining: 0 });
    expect(limiter.peek('k').allowed).toBe(false); // a new attempt would exceed max
  });

  it('reset clears the state of one key', () => {
    const clock = fakeClock();
    const limiter = createRateLimiter({ windowMs: 60_000, max: 1, now: clock.now });

    limiter.check('k');
    expect(limiter.check('k').allowed).toBe(false);
    limiter.reset('k');
    expect(limiter.check('k').allowed).toBe(true);
  });

  it('caps tracked keys so memory stays bounded', () => {
    const clock = fakeClock();
    const limiter = createRateLimiter({
      windowMs: 60_000,
      max: 1,
      maxTrackedKeys: 2,
      now: clock.now,
    });

    limiter.check('a');
    limiter.check('b');
    limiter.check('c'); // insertion evicts the oldest tracked key, 'a'

    expect(limiter.check('a').allowed).toBe(true); // fresh state again
    expect(limiter.check('c').allowed).toBe(false); // still tracked
  });

  it('unknown keys start fresh', () => {
    const clock = fakeClock();
    const limiter = createRateLimiter({ windowMs: 60_000, max: 3, now: clock.now });

    expect(limiter.peek('nope')).toMatchObject({ allowed: true, remaining: 3 });
  });
});
