# BuskPlu Web · plataforma completa (F0–F3) + despliegue en servidor propio
Estado: en curso · Rama: `feat/buskplu-platform`
Implementa `docs/01-RFC.md` §4, `docs/02-TDD.md` §1–§13, `docs/03-DOMAIN-PLANNER-SPEC.md` y `tasks/backlog.yaml`, más el Caddy multi-dominio pedido para convivir con otro proyecto en el servidor.

## Specs
- **S1**: "mejora el proyecto, desarrollalo, crea uan front, un backend, haz que pueda servirlo en mi propio server"
- **S2**: "F3 completo: plataforma entera"
- **S3**: "lo voy a levantar en mi propio server junto con otro proyecto, dejalo preparado, pero necesitare caonfigurar caddy con varios dominios/subdominios"
- **S4**: "Pero los datos reales los quiero, ya que quiero usar la pagina para comprobar esa informacion, quiero que se sirva informacion real y veridica"
- **S5**: "expose it through github pages, do the repo public, and publishit"
- **S6**: "update the readme with the project description, It's a util to help truck drivers to suministrate to PlusFresc supermarkets. The shops data are public, it's from their web (plusfresc.cat, like https://www.plusfresc.cat/wp-json/plusfresc-api/v1/shop-details/44)"

## Tasks
- T-000 · S1,S2 · inline · commit: 7a2f556 — Monorepo: workspaces, tsconfig estricto, eslint, prettier, vitest, playwright, script `check`
- T-001 · S2 · worker(devops) · commit: 7a2f556 — CI: workflow `check` en PR con caché
- T-002 · S2,S4 · worker(domain) · commit: 8266b71 — `packages/schema`: store, facility, trip, plan, error
- T-010 · S2 · worker(domain) · commit: 07c6b0c — domain: tipos, expansión T/F y parser de viaje
- T-011 · S2 · worker(domain) · commit: fe9a852 — domain: instalación como dato y distancia
- T-012 · S2 · worker(domain) · commit: 654cf0f — domain: planLoad (columnas iguales, LIFO, vacíos)
- T-013 · S2 · worker(domain) · commit: 8672165 — domain: viajes internos hielo y neveras
- T-020 · S2 · worker(ui) · commit: 1cc29be — web: BaseElement, store, router, tokens CSS, `bp-app` y `bp-tabs` accesibles
- T-021 · S2 · worker(ui) · commit: badcac4 — web: buscador (`bp-store-list`, `bp-store-card`) con datos reales de tiendas
- T-022 · S2 · worker(ui) · commit: 185209a — web: Mi Ruta (viajes, paradas, tipos, carros, hecha, km)
- T-023 · S2 · worker(ui) · commit: e662554 — web: Plan semanal y Guardadas con IndexedDB, exportar e importar JSON (incluye copias v11)
- T-024 · S2 · worker(ui) · commit: 1ce6c6f — web: pestaña Carga (`bp-load-planner`, `bp-truck-view`, `bp-dock-map`)
- T-025 · S2 · worker(ui) · commit: 2e5ff1e — web: PWA offline (service worker, manifest, iOS)
- T-026 · S2 · worker(a11y-perf) · commit: 9499fbb — a11y-perf: auditoría y presupuestos con Lighthouse CI
- T-027 · S2 · worker(qa) · commit: 0c126af — qa: e2e móvil de los flujos críticos
- T-030 · S1,S3 · worker(devops) · commit: 53e4ad4 — devops: compose, Dockerfile, Caddy y despliegue
- T-031 · S3 · worker(devops) · commit: 50f1fc2 — infra: Caddy multi-dominio/subdominio compatible con otro proyecto del mismo servidor
- T-100 · S2,S4 · worker(db) · commit: b0bd123 — db: migraciones iniciales de TDD §7 y semillas reales desde legacy
- T-101 · S2 · worker(api) · commit: 63d06ec — api: arranque Fastify, config validada, logs, errores problem+json, healthz/readyz
- T-102 · S2 · worker(security) · commit: 2f0db8b — api: autenticación por sesión, roles y limitación de intentos
- T-103 · S2,S4 · worker(api) · commit: e00bcff — api: GET stores y facilities con ETag
- T-104 · S2 · worker(security) · commit: b1f2170 — security: cifrado de campos AES-GCM, índice ciego y rotación de claves
- T-105 · S2 · worker(api) · commit: 72f90fd — api: plantillas, viajes, paradas y POST /sync idempotente
- T-106 · S2 · worker(ui) · commit: 0ec768b — web: cliente API tipado, outbox y sincronización
- T-107 · S2,S3 · worker(devops) · commit: 141ee9c — devops: PostgreSQL en compose y copias cifradas con age
- T-200 · S2 · worker(api) · commit: 77d5f4c — api+db: clientes, camiones, usuarios, user_clients, repostajes y CRUD admin
- T-210 · S2 · worker(ui) · commit: 55dccbf — web: `bp-data-table` y vistas admin con filtros, orden y paginación
- T-220 · S2 · worker(ui) · commit: d49eeaf — web: publicar viaje multipaso, cierre con km finales y repostajes
- T-230 · S2 · worker(ui) · commit: 47d51ee — web: landing pública
- T-240 · S2 · worker(security) · commit: af2cc9d — security: auditoría final y revisión RGPD

## Log
- L1 (2026-12-16, usuario): "mejora el proyecto, desarrollalo, crea uan front, un backend, haz que pueda servirlo en mi propio server"
- L2 (2026-12-16, decisión usuario): alcance = "F3 completo: plataforma entera".
- L3 (2026-12-16, decisión usuario): servidor = "lo voy a levantar en mi propio server junto con otro proyecto, dejalo preparado, pero necesitare caonfigurar caddy con varios dominios/subdominios".
- L4 (2026-12-16, usuario, requisitos previos de datos y README): "Pero los datos reales los quiero, ya que quiero usar la pagina para comprobar esa informacion, quiero que se sirva informacion real y veridica"; "expose it through github pages, do the repo public, and publishit"; "update the readme with the project description, It's a util to help truck drivers to suministrate to PlusFresc supermarkets. The shops data are public, it's from their web (plusfresc.cat, like https://www.plusfresc.cat/wp-json/plusfresc-api/v1/shop-details/44)".
- L5 (evidencia 2026-12-16): verificación independiente `gentle-ai-verify` item 5 = PASS en `071de52` (repo público, Pages `built`, HTTP 200 en `/` y `legacy/BuskPlu_v11.html`, sha256 idéntico, sin secretos ni rutas locales en el historial). Riesgos residuales anotados: Pages sirve todo el árbol `main`; sin gate de CI; sin licencia.
- L6 (decisión técnica 2026-12-16): se sigue el TDD (monorepo npm workspaces, Web Components nativos sin frameworks, Fastify + zod, PostgreSQL 16, Docker Compose + Caddy) y `tasks/backlog.yaml` con sus criterios de aceptación. Se añade T-031 para el Caddy multi-dominio/subdominio pedido en L3.
- L7 (evidencia 2026-12-16): slice boundary: commits en `feat/buskplu-platform` 7a2f556 (T-000+T-001), 8266b71 (T-002), 1cc29be (T-020), fe9a852 (types + T-011), 07c6b0c (T-010 + re-exports raíz); ~3434 líneas autoradas. CI run 49781310437 = success en 7a2f556. Tests: schema 57, web 36, domain 60 en verde. Siguientes slices a ~400 líneas.
- L8 (evidencia 2026-12-16): commits posteriores 8672165 (T-013), 63d06ec (T-101), badcac4 (T-021), b0bd123 (T-100), c562f6e (argon2), b1f2170 (T-104), 185209a (T-022), f1db739 (fake-indexeddb), 654cf0f (T-012 + umbrales de cobertura TDD §10 en vitest.config.ts). Suite completa 35 ficheros / 368 tests en verde; cobertura global 91,32 % stmts / 95,52 % lines; domain 99 % stmts. Umbral api ramas 74,78 % < 80 %: se cierra al llegar T-102/T-103/T-105.
- L9 (decisión de revisión T-012): `deliverySteps.stop` 1-based y `outFrom`/`putEmpties` con índices de columna 0-based (paridad con el legacy); `simulateDelivery` acepta tercer parámetro opcional `capacity: 30|34 = 30`; `Cart.blocked` sigue la semántica legacy del flag `x`.
- L10 (evidencia/corrección 2026-12-16): T-102 registró auth sin prefijo → corregido en `eb0abbd` a `/api/v1/auth/login`, `/api/v1/auth/logout`, `/api/v1/me` (TDD §8; Caddy solo proxya `/api/*`). Pendientes anotados: (a) Mi Ruta sigue usando el adaptador localStorage de T-022 en vez del IndexedDB de T-023; (b) `apps/web/src/app/bp-app.test.ts` tiene flake intermitente de montaje perezoso (falla ~2/5 ejecuciones en paralelo, pasa aislado).
- L11 (evidencia 2026-12-16): commits 53e4ad4 (T-030), 50f1fc2 (T-031), 2f0db8b (T-102), 2e5ff1e (T-025), 141ee9c+42f4778 (T-107), c72c076 (lhci/axe/webkit), 72f90fd (T-105), 47d51ee (T-230), 3e50a0d (fix flake bp-app.test.ts: espera con deadline 2 s en vez de 20 ticks; 3 pasadas completas seguidas 281/281 tests web). Queda pendiente (a) del L10 (Mi Ruta a IndexedDB).
- L12 (evidencia 2026-12-16): T-026 auditado: Lighthouse rendimiento 100 / accesibilidad 100 / buenas prácticas 100 (96 en rutas con error de consola, corregido después en `0130f8a`), axe 0 violaciones serias, JS inicial 12,6 kB gzip en `/` (entry 4,80 kB), mayor chunk perezoso 29,91 kB. Hallazgo real de `NotSupportedError` por `<style>` inyectado en constructores de 10 componentes → corregido en `0130f8a` (estilos a connectedCallback/render). Commit `9499fbb` (lighthouserc, tests/a11y, docs/audits, CI audit job). Re-ejecutar auditorías al cierre.
- L13 (evidencia 2026-12-16): T-027 e2e: 3 pasadas deterministas 32 pasan / 10 fallan por 3 bugs reales de app → corregidos en `405d74a` (import de valor `bp-store-card`, estilos fuera de constructores en `bp-type-picker`/`bp-cart-stepper`/`bp-trip-switcher`, fallback a `PRECACHE_NAME` en `sw-core`). Commit e2e `0c126af` (tests/e2e, playwright webServer + preview, `apps/web/package.json` preview script). Pendiente: re-ejecutar `npx playwright test` tras T-220. Mi Ruta migrada a IndexedDB con espejo legacy (pendiente 32 cerrado; commits posteriores).
- L14 (evidencia 2026-12-16): T-220 (d49eeaf) + gap de API cerrado en `ea8bdee` (`/api/v1/me` ahora expone `defaultTruckId`, `defaultClientId`, `clients`; nuevo `GET /api/v1/trucks` autenticado). Web 437 tests en verde. Lanzados en paralelo: `npm run check` completo (job) y T-240 (docs/security).
- L15 (evidencia 2026-12-16): T-240 entregada (`af2cc9d`: docs/security/AUDIT.md con hallazgos High/Medium/Low y recomendaciones, docs/security/RGPD.md con inventario, retención, export y borrado) y defecto real corregido en `af8546d` (`DELETE /api/v1/users/:id` con viajes devolvía 500 → ahora 409 USER_IN_USE con test). `npm run check` falló solo por umbral de ramas api 74,79 % < 80 %; delegada remediación de cobertura (solo tests).
- L16 (evidencia 2026-12-16): remediación de cobertura `e678719`: +77 tests de comportamiento en 13 ficheros, ramas api 74,80 % → 86,06 %, suite API 901 tests en verde; incluye fix real de `updateTemplate` (PATCH /plan-templates con `truckId` desconocido devolvía 500 → ahora 400 VALIDATION_ERROR, validado antes del UPDATE, con test). Verificación final completa en curso (job): npm run check, 3× playwright, auditorías y push de rama.
- L17 (cierre 2026-12-16): último bug offline corregido en `41d473f` (precache de assets hasheados vía `precache-assets.json` emitido por Vite + `ignoreVary` en los `cache.match` del SW porque los módulos llevan `Vary: Origin`). Verificación final observada: `npm run check` exit 0 — 88 ficheros / 902 tests; cobertura global 90,6 % stmts / 76,14 % ramas / 90,6 % fn / 93,52 % líneas; umbrales domain ≥90 % y api ≥80 % en verde; `npx playwright test` 3 pasadas seguidas 42/42; `npm run audit:a11y` 6/6 (0 violaciones serias); `npm run audit:lighthouse` exit 0, aserciones OK en 5 URLs; `docker compose config` OK. Rama `feat/buskplu-platform` subida: `41d473f` en origin y cierre documental en `cd1bcc7`. 30/30 tareas del backlog + T-031 + pendientes 31/32 cerrados.
- L18 (verificación independiente 2026-12-16, `gentle-ai-verify` item 5): PASS en estado remoto (`cd1bcc7` = origin, `main` intacto en `071de52`), `npm run check` (902 tests, umbrales verdes), compose standalone/alongside/backup + Caddy validate, sin secretos ni rutas locales ni `.env` en HEAD, artefactos de entrega presentes. Item e2e no verificable bajo su HOME aislado (sin navegadores); re-ejecutado por el padre con HOME normal tras matar un `vite preview` huérfano: 42/42 en 10,5 s.
