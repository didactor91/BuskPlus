/**
 * T-103 · ETag evaluation for catalog reads (TDD §8). Unit-tested pure: the
 * RFC 9110 `If-None-Match` semantics — `*` matches any representation, the
 * candidate list is compared exactly, and blank headers never revalidate —
 * decide between 200 and 304 for every catalog GET.
 */
import { describe, expect, it } from 'vitest';

import { catalogEtag, ifNoneMatchMatches } from './etag';

describe('catalogEtag', () => {
  it('is a strong (quoted) validator, stable for identical bodies', () => {
    const body = JSON.stringify({ ok: true });
    expect(catalogEtag(body)).toBe(catalogEtag(body));
    expect(catalogEtag(body)).toMatch(/^"[0-9a-f]{64}"$/u);
  });

  it('changes when the body changes', () => {
    expect(catalogEtag('a')).not.toBe(catalogEtag('b'));
  });
});

describe('ifNoneMatchMatches (RFC 9110)', () => {
  const etag = catalogEtag('body');

  it('never revalidates when the header is absent', () => {
    expect(ifNoneMatchMatches(undefined, etag)).toBe(false);
  });

  it('never revalidates a blank header', () => {
    expect(ifNoneMatchMatches('', etag)).toBe(false);
    expect(ifNoneMatchMatches('   ', etag)).toBe(false);
  });

  it('matches the star form against any representation', () => {
    expect(ifNoneMatchMatches('*', etag)).toBe(true);
    expect(ifNoneMatchMatches('*', catalogEtag('other body'))).toBe(true);
  });

  it('matches the exact current ETag', () => {
    expect(ifNoneMatchMatches(etag, etag)).toBe(true);
    expect(ifNoneMatchMatches(` ${etag} `, etag)).toBe(true);
  });

  it('matches any member of the candidate list, trimmed', () => {
    const other = catalogEtag('other');
    expect(ifNoneMatchMatches(`"${other.slice(1, -1)}", ${etag}`, etag)).toBe(true);
    expect(ifNoneMatchMatches(`  ${other}  , ${etag}  `, etag)).toBe(true);
  });

  it('rejects a list without the current ETag', () => {
    const other = catalogEtag('other');
    expect(ifNoneMatchMatches(other, etag)).toBe(false);
    expect(ifNoneMatchMatches(`${other}, "${'0'.repeat(64)}"`, etag)).toBe(false);
  });
});
