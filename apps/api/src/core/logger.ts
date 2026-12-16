/**
 * Structured logging (TDD §6): pino with JSON output; Fastify binds each
 * request to a child logger carrying the generated `request_id`.
 */
import pino from 'pino';
import type { Logger } from 'pino';

import type { AppConfig } from './config';

export function createLogger(config: AppConfig): Logger {
  return pino({
    level: config.logLevel,
    base: { service: 'buskplu-api', env: config.nodeEnv },
  });
}
