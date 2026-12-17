/**
 * Application errors (TDD §6): a stable machine `code`, an HTTP `status` and
 * an optional human `title`/`detail`. Transported as `application/problem+json`
 * by the single error handler in `problem.ts`.
 */

const STATUS_TITLES: Readonly<Record<number, string>> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  406: 'Not Acceptable',
  408: 'Request Timeout',
  409: 'Conflict',
  410: 'Gone',
  413: 'Payload Too Large',
  415: 'Unsupported Media Type',
  422: 'Unprocessable Entity',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  501: 'Not Implemented',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
  504: 'Gateway Timeout',
};

export function statusTitle(status: number): string {
  return STATUS_TITLES[status] ?? 'Error';
}

export interface AppErrorOptions {
  readonly code: string;
  readonly status: number;
  readonly title?: string;
  readonly detail?: string;
}

export class AppError extends Error {
  readonly code: string;
  readonly status: number;
  readonly title?: string;
  readonly detail?: string;

  constructor(options: AppErrorOptions) {
    const { code, status, title, detail } = options;
    super(detail ?? title ?? code);
    this.name = 'AppError';
    this.code = code;
    this.status = status;
    if (title !== undefined) {
      this.title = title;
    }
    if (detail !== undefined) {
      this.detail = detail;
    }
  }
}
