/**
 * Problem mapping (TDD §6, RFC 9457): every error surfaced by the app —
 * `AppError`, Fastify errors or unexpected failures — is mapped by a single
 * error handler into an `application/problem+json` document validated against
 * `appErrorSchema` from `@buskplu/schema`. Internal detail is never leaked for
 * 5xx responses.
 */
import type { AppError as AppErrorDocument } from '@buskplu/schema';

import { AppError, statusTitle } from './errors';

interface MappedProblem {
  readonly status: number;
  readonly code: string;
  readonly title?: string;
  readonly detail?: string;
}

function isWithinProblemRange(status: number): boolean {
  return Number.isInteger(status) && status >= 400 && status <= 599;
}

export function toProblem(error: unknown): MappedProblem {
  if (error instanceof AppError) {
    return { status: error.status, code: error.code, title: error.title, detail: error.detail };
  }

  // Fastify errors (and thrown objects) carry an HTTP `statusCode` and a
  // stable `code`; unexpected failures must stay opaque.
  if (typeof error === 'object' && error !== null && 'statusCode' in error) {
    const statusCode: unknown = error.statusCode;
    const status =
      typeof statusCode === 'number' && isWithinProblemRange(statusCode) ? statusCode : 500;

    let code = 'INTERNAL_ERROR';
    if ('code' in error) {
      const candidate: unknown = error.code;
      if (typeof candidate === 'string' && candidate.length > 0) {
        code = candidate;
      }
    }

    let detail: string | undefined;
    if (status < 500 && error instanceof Error) {
      detail = error.message;
    }

    return { status, code, detail };
  }

  return { status: 500, code: 'INTERNAL_ERROR' };
}

export function toProblemDocument(error: unknown, requestId: string): AppErrorDocument {
  const mapped = toProblem(error);
  const status = isWithinProblemRange(mapped.status) ? mapped.status : 500;
  return {
    type: 'about:blank',
    title: mapped.title ?? statusTitle(status),
    status,
    code: mapped.code,
    ...(mapped.detail !== undefined ? { detail: mapped.detail } : {}),
    request_id: requestId,
  };
}
