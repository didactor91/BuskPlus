/**
 * T-106 · typed API errors (TDD §6): every failure surfaced by the API is an
 * RFC 9457 `application/problem+json` document with a stable `code`, mapped
 * onto `ApiError`; transport-level failures (offline, CORS, DNS) become
 * `ApiNetworkError` so the sync engine can tell "retry" apart from "answer".
 */

export interface ProblemDocument {
  readonly type: string;
  readonly title: string;
  readonly status: number;
  readonly code: string;
  readonly detail?: string;
  readonly instance?: string;
}

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly problem: ProblemDocument | null;
  readonly detail?: string;

  constructor(options: {
    readonly code: string;
    readonly status: number;
    readonly message: string;
    readonly problem?: ProblemDocument | null;
  }) {
    super(options.message);
    this.name = 'ApiError';
    this.code = options.code;
    this.status = options.status;
    this.problem = options.problem ?? null;
    this.detail = options.problem?.detail;
  }
}

export class ApiNetworkError extends Error {
  readonly code: string;

  constructor(cause: unknown) {
    super('network request failed', { cause });
    this.name = 'ApiNetworkError';
    this.code = 'NETWORK_ERROR';
  }
}

const isProblemStatus = (status: number): boolean =>
  Number.isInteger(status) && status >= 400 && status <= 599;

/**
 * Structural validation boundary for a problem document: `title` and the
 * stable `code` are required by TDD §6; unknown members are preserved by the
 * caller through the `detail`/`instance` fields only.
 */
export function parseProblemDocument(raw: unknown, fallbackStatus: number): ProblemDocument | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const doc = raw as Record<string, unknown>;
  const rawStatus = doc['status'];
  const status =
    typeof rawStatus === 'number' && isProblemStatus(rawStatus) ? rawStatus : fallbackStatus;
  const title = doc['title'];
  const code = doc['code'];
  if (typeof title !== 'string' || title.length === 0) return null;
  if (typeof code !== 'string' || code.length === 0) return null;
  const detail = doc['detail'];
  const instance = doc['instance'];
  const type = doc['type'];
  return {
    type: typeof type === 'string' && type.length > 0 ? type : 'about:blank',
    title,
    status,
    code,
    ...(typeof detail === 'string' && detail.length > 0 ? { detail } : {}),
    ...(typeof instance === 'string' && instance.length > 0 ? { instance } : {}),
  };
}
