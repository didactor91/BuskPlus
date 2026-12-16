/**
 * Process entry (TDD §11): load and validate the environment, build the app
 * and listen. An invalid configuration must fail fast with a clear error and
 * a non-zero exit code. `buildApp` lives in `core/app.ts` so tests can import
 * it without touching process state; this module only runs as a real entry.
 */
import { pathToFileURL } from 'node:url';

import { buildApp } from './core/app';
import { ConfigError, loadConfig } from './core/config';
import { createLogger } from './core/logger';

function isEntrypoint(): boolean {
  const argvPath = process.argv[1];
  if (!argvPath) {
    return false;
  }
  try {
    return import.meta.url === pathToFileURL(argvPath).href;
  } catch {
    return false;
  }
}

if (isEntrypoint()) {
  try {
    const config = loadConfig();
    const logger = createLogger(config);
    const app = buildApp(config, { logger });
    await app.listen({ port: config.port, host: config.host });
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(`configuration error: ${error.message}`);
    } else if (error instanceof Error) {
      console.error(`fatal: ${error.message}`);
    } else {
      console.error(`fatal: ${String(error)}`);
    }
    process.exit(1);
  }
}
