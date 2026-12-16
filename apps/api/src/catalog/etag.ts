/**
 * T-103 · ETag support for catalog reads (TDD §8: "ETag en lecturas de
 * catálogo"). The ETag is a strong, content-based validator over the exact
 * serialized response body, so it is stable for identical content and
 * changes whenever the data changes.
 */
import { createHash } from 'node:crypto';

/** Strong ETag (quoted) over the exact serialized JSON body. */
export function catalogEtag(body: string): string {
  return `"${createHash('sha256').update(body, 'utf8').digest('hex')}"`;
}

/**
 * RFC 9110 `If-None-Match` evaluation against a strong ETag: `*` matches any
 * representation; otherwise the candidate list (comma-separated) is compared
 * exactly to the current ETag.
 */
export function ifNoneMatchMatches(header: string | undefined, etag: string): boolean {
  if (header === undefined) {
    return false;
  }
  const trimmed = header.trim();
  if (trimmed.length === 0) {
    return false;
  }
  if (trimmed === '*') {
    return true;
  }
  return trimmed.split(',').some((candidate) => candidate.trim() === etag);
}
