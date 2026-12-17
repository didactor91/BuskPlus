/**
 * Readiness registry (TDD §11): pluggable named checks. With no checks
 * registered the service reports ready; later tasks (T-100) register the
 * database check.
 */

export type ReadinessCheck = () => Promise<void> | void;

export type CheckResult =
  { readonly status: 'ok' } | { readonly status: 'unavailable'; readonly error: string };

export interface ReadinessReport {
  readonly ok: boolean;
  readonly checks: Readonly<Record<string, CheckResult>>;
}

export interface ReadinessRegistry {
  register(name: string, check: ReadinessCheck): void;
  run(): Promise<ReadinessReport>;
}

export function createReadinessRegistry(): ReadinessRegistry {
  const checks = new Map<string, ReadinessCheck>();

  return {
    register(name, check) {
      checks.set(name, check);
    },
    async run() {
      const results = await Promise.all(
        [...checks.entries()].map(async ([name, check]) => {
          try {
            await check();
            return [name, { status: 'ok' } as const] as const;
          } catch (error) {
            return [
              name,
              {
                status: 'unavailable',
                error: error instanceof Error ? error.message : String(error),
              } as const,
            ] as const;
          }
        }),
      );

      return {
        ok: results.every(([, result]) => result.status === 'ok'),
        checks: Object.fromEntries(results),
      };
    },
  };
}
