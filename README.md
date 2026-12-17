# BuskPlu Web

Utilidad para conductores de camión que suministran a los supermercados
Plusfresc: reúne las tiendas reales, organiza la ruta y el plan semanal,
calcula la colocación de la carga en el camión (muelles, columnas, vacíos y
viajes internos) y registra viajes, cierres de km y repostajes.

Demo pública (versión legacy): https://didactor91.github.io/BuskPlus/

La plataforma nueva (PWA + API + PostgreSQL) está desplegada en `main` y se
sirve en servidor propio con Docker Compose y Caddy; ver
[`docs/RUNBOOK.md`](docs/RUNBOOK.md).

## Contenido

| Pieza           | Ruta                      | Rol                                                                                                                              |
| --------------- | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Web (PWA)       | `apps/web`                | Web Components nativos + TypeScript, router, offline con service worker, IndexedDB y outbox de sincronización                    |
| API             | `apps/api`                | Fastify 5 + zod + PostgreSQL 16: sesión con roles/CSRF/rate limit, catálogo, planes, viajes, sync idempotente, admin y auditoría |
| Dominio         | `packages/domain`         | Parser de viaje, expansión T/F, distancia, planificador de carga y simulación (puro, sin DOM ni IO)                              |
| Contratos       | `packages/schema`         | Esquemas zod (fuente de verdad de contratos)                                                                                     |
| Infraestructura | `infra/`                  | Docker Compose, Dockerfile de la API, Caddy multi-dominio/subdominio, backups cifrados con age y scripts de despliegue           |
| Legacy          | `legacy/BuskPlu_v11.html` | Prototipo de un solo HTML con datos reales de tiendas; referencia de comportamiento                                              |

Documentación de diseño y operación: [`docs/01-RFC.md`](docs/01-RFC.md),
[`docs/02-TDD.md`](docs/02-TDD.md),
[`docs/03-DOMAIN-PLANNER-SPEC.md`](docs/03-DOMAIN-PLANNER-SPEC.md),
[`docs/RUNBOOK.md`](docs/RUNBOOK.md),
[`docs/security/AUDIT.md`](docs/security/AUDIT.md) y
[`docs/security/RGPD.md`](docs/security/RGPD.md).

## Requisitos

- Node.js 22 o superior (`.nvmrc` incluido) con npm workspaces.
- Docker disponible para los tests de API (PostgreSQL efímero por fichero) y
  para el despliegue con Compose.
- Navegadores de Playwright para e2e y auditorías:
  `npx playwright install chromium`.

## Puesta en marcha

```sh
npm ci
npm run check        # lint + typecheck + tests con cobertura + build
```

Desarrollo:

```sh
npm run dev --workspace @buskplu/web   # Vite
npm run dev --workspace @buskplu/api   # API (requiere DATABASE_URL, APP_ENC_KEYS y APP_BIDX_KEY)
```

Variables de entorno: ver `infra/env.example` y `docs/RUNBOOK.md` §2. La web
llama a `/api/v1` en el mismo origen que sirve Caddy en producción.

## Comandos

| Comando                           | Qué hace                                                         |
| --------------------------------- | ---------------------------------------------------------------- |
| `npm run lint`                    | ESLint                                                           |
| `npm run typecheck`               | TypeScript estricto en todos los workspaces                      |
| `npm test`                        | Vitest (tests unitarios e integración)                           |
| `npm run test:coverage`           | Vitest con cobertura y umbrales por paquete                      |
| `npm run test:e2e`                | Playwright (flujos móviles FR-D1..D5 y offline)                  |
| `npm run build`                   | Build de todos los workspaces                                    |
| `npm run check`                   | Puerta de calidad completa: lint + typecheck + cobertura + build |
| `npm run audit:a11y`              | Auditoría de accesibilidad con axe sobre el build                |
| `npm run audit:lighthouse`        | Auditoría de rendimiento con Lighthouse CI                       |
| `npm run format` / `format:check` | Prettier                                                         |

Los tests de API usan PostgreSQL real: por defecto Testcontainers (`postgres:16-alpine`);
si se define `TEST_DATABASE_URL`, cada fichero crea y borra su propia base de
datos sobre ese servidor (modo usado por CI).

## CI

- `.github/workflows/check.yml`: en pull requests (y push a `main`) ejecuta
  `npm ci && npm run check` con un servicio PostgreSQL 16, y las auditorías de
  accesibilidad y Lighthouse con mediana de tres mediciones.
- `.github/workflows/deploy.yml`: build de la imagen de la API a GHCR y
  despliegue al servidor propio. El despliegue continuo se activa definiendo la
  variable de repositorio `DEPLOY_ENABLED=true` y el environment `production`
  con revisor requerido; el rollback se lanza con `workflow_dispatch` y
  `rollback_image_tag`.

## Despliegue en servidor propio

El procedimiento completo está en [`docs/RUNBOOK.md`](docs/RUNBOOK.md):
configuración de `infra/.env`, primer despliegue manual, Caddy multi-dominio o
integración con el proxy existente de otro proyecto, backups cifrados con age,
restauración, rollback y operación. El compose y los ejemplos de Caddy viven
en `infra/`.

## Datos de tiendas

El listado de tiendas es público y procede de la web de Plusfresc, que expone
los datos de cada tienda en JSON, por ejemplo:

- `https://www.plusfresc.cat/wp-json/plusfresc-api/v1/shop-details/44`

`legacy/BuskPlu_v11.html` incrusta una instantánea de esos datos (93 tiendas con
nombre, dirección, teléfono, horario, coordenadas y servicios) que también se
usa como semilla real de la base de datos.

## Seguimiento

- `tasks/backlog.yaml`: backlog ejecutable por fases con criterios de aceptación.
- `odd/tasks/`: especificación y evidencia de la entrega por tareas y slices.
- `reports/`: informes de entrega con decisiones y riesgos.

## Licencia

[MIT](LICENSE).
