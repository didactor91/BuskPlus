# Informe · BuskPlu Web · plataforma completa (F0–F3) + despliegue en servidor propio

- **Rama**: `feat/buskplu-platform` (46 commits sobre `main`)
- **Estado**: 30/30 tareas del backlog + T-031; verificación completa en verde; pendiente de PR/merge a `main`
- **Fuentes**: `docs/01-RFC.md`, `docs/02-TDD.md`, `docs/03-DOMAIN-PLANNER-SPEC.md`, `tasks/backlog.yaml`

## Qué se entregó

1. **Monorepo npm workspaces** (`packages/schema`, `packages/domain`, `apps/web`, `apps/api`) con TypeScript estricto, ESLint/Prettier, Vitest, Playwright y puerta de calidad `npm run check`.
2. **Dominio puro** (`packages/domain`): parser de viaje, expansión T/F, instalación como dato y distancia, `planLoad` (columnas iguales, LIFO, vacíos), simulación de entrega e itinerarios internos (hielo y neveras). Sin DOM ni IO.
3. **Web Components nativos** (`apps/web`): buscador con 93 tiendas reales de PlusFresc, Mi Ruta (con persistencia IndexedDB y espejo legacy), Plan semanal y Guardadas con exportar/importar JSON, pestaña Carga (`bp-load-planner`, `bp-truck-view`, `bp-dock-map`), administración (`bp-data-table`), publicar viaje multipaso con cierre de km y repostajes, y landing pública. PWA offline con service worker, manifest e iOS.
4. **API Fastify + zod** (`apps/api`): auth por sesión con roles y limitación de intentos, tiendas e instalaciones con ETag, plantillas/viajes/paradas y `POST /sync` idempotente, CRUD admin de clientes, camiones, usuarios y repostajes, errores `problem+json`, `healthz`/`readyz`.
5. **Datos y seguridad**: PostgreSQL 16 con migraciones de TDD §7 y semillas reales desde `legacy/`, cifrado AES-GCM con índice ciego y rotación de claves, auditoría en `audit_log`, procedimientos RGPD de exportación y borrado.
6. **Despliegue**: Docker Compose, Dockerfile, Caddy multi-dominio/subdominio compatible con otro proyecto del mismo servidor, copias cifradas con `age`.
7. **Calidad verificada**: `npm run check` (902 tests, cobertura global 90,6 % stmts / 93,52 % líneas; umbrales domain ≥ 90 % y api ≥ 80 %), Playwright 42/42 en 3 pasadas, axe 0 violaciones serias, Lighthouse 100/100/100 en las rutas auditadas, presupuesto JS inicial ≤ 70 kB (12,6 kB gzip en `/`).

## Decisiones relevantes

- **D1 · Se sigue el TDD y el backlog**: monorepo npm workspaces, Web Components sin frameworks, Fastify + zod, PostgreSQL 16, Docker Compose + Caddy; T-031 añade el Caddy multi-dominio pedido para convivir con otro proyecto en el servidor.
- **D2 · Paridad con el legacy**: `deliverySteps.stop` 1-based y `outFrom`/`putEmpties` con columnas 0-based; `simulateDelivery` acepta capacidad opcional 30/34; `Cart.blocked` conserva la semántica del flag `x`.
- **D3 · API bajo `/api/v1`**: auth en `/api/v1/auth/*` y `/api/v1/me` (TDD §8 y proxy de Caddy sobre `/api/*`).
- **D4 · Mi Ruta en IndexedDB** con espejo legacy para no perder los datos del prototipo v11.
- **D5 · Estilos fuera de constructores**: los `<style>` se inyectan en `connectedCallback`/`render` (evita `NotSupportedError` en Web Components).
- **D6 · Offline**: precache de assets hasheados vía `precache-assets.json` emitido por Vite e `ignoreVary` en los `cache.match` del SW (los módulos llevan `Vary: Origin`).

## Riesgos residuales

- **R1 · Merge pendiente**: `feat/buskplu-platform` no está integrada en `main`; GitHub Pages sigue sirviendo solo el prototipo legacy (`legacy/BuskPlu_v11.html`). El merge es decisión del usuario.
- **R2 · Pages sirve todo el árbol `main`**: incluye `legacy/` y estáticos; revisar que no se publique nada indeseado al integrar.
- **R3 · Sin licencia** declarada en el repositorio.
- **R4 · Verificación e2e** no reproducible en HOME aislado sin navegadores Playwright; se ejecutó en el HOME normal (42/42). Documentado para futuros CI.
- **R5 · Bits de infraestructura**: el despliegue en el servidor propio requiere configurar variables de `.env`, TLS de Caddy y el bloque de dominio para el otro proyecto.

## Verificación

- `npm run check` → exit 0 (88 ficheros / 902 tests).
- `npx playwright test` → 3 pasadas, 42/42.
- `npm run audit:a11y` → 6/6, 0 violaciones serias.
- `npm run audit:lighthouse` → exit 0, aserciones OK en 5 URLs.
- `docker compose config` → OK; Caddy validate → OK.
- Verificación independiente (`gentle-ai-verify` item 5) → PASS en `071de52` y estado remoto, sin secretos ni rutas locales ni `.env` en HEAD.
- Evidencia detallada por tarea en `odd/tasks/buskplu-platform.md` (L1–L18).
