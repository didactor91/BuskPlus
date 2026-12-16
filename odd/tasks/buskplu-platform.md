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
- T-000 · S1,S2 · inline · commit: pendiente — Monorepo: workspaces, tsconfig estricto, eslint, prettier, vitest, playwright, script `check`
- T-001 · S2 · worker(devops) · commit: pendiente — CI: workflow `check` en PR con caché
- T-002 · S2,S4 · worker(domain) · commit: pendiente — `packages/schema`: store, facility, trip, plan, error
- T-010 · S2 · worker(domain) · commit: pendiente — domain: tipos, expansión T/F y parser de viaje
- T-011 · S2 · worker(domain) · commit: pendiente — domain: instalación como dato y distancia
- T-012 · S2 · worker(domain) · commit: pendiente — domain: planLoad (columnas iguales, LIFO, vacíos)
- T-013 · S2 · worker(domain) · commit: pendiente — domain: viajes internos hielo y neveras
- T-020 · S2 · worker(ui) · commit: pendiente — web: BaseElement, store, router, tokens CSS, `bp-app` y `bp-tabs` accesibles
- T-021 · S2 · worker(ui) · commit: pendiente — web: buscador (`bp-store-list`, `bp-store-card`) con datos reales de tiendas
- T-022 · S2 · worker(ui) · commit: pendiente — web: Mi Ruta (viajes, paradas, tipos, carros, hecha, km)
- T-023 · S2 · worker(ui) · commit: pendiente — web: Plan semanal y Guardadas con IndexedDB, exportar e importar JSON (incluye copias v11)
- T-024 · S2 · worker(ui) · commit: pendiente — web: pestaña Carga (`bp-load-planner`, `bp-truck-view`, `bp-dock-map`)
- T-025 · S2 · worker(ui) · commit: pendiente — web: PWA offline (service worker, manifest, iOS)
- T-026 · S2 · worker(a11y-perf) · commit: pendiente — a11y-perf: auditoría y presupuestos con Lighthouse CI
- T-027 · S2 · worker(qa) · commit: pendiente — qa: e2e móvil de los flujos críticos
- T-030 · S1,S3 · worker(devops) · commit: pendiente — devops: compose, Dockerfile, Caddy y despliegue
- T-031 · S3 · worker(devops) · commit: pendiente — infra: Caddy multi-dominio/subdominio compatible con otro proyecto del mismo servidor
- T-100 · S2,S4 · worker(db) · commit: pendiente — db: migraciones iniciales de TDD §7 y semillas reales desde legacy
- T-101 · S2 · worker(api) · commit: pendiente — api: arranque Fastify, config validada, logs, errores problem+json, healthz/readyz
- T-102 · S2 · worker(security) · commit: pendiente — api: autenticación por sesión, roles y limitación de intentos
- T-103 · S2,S4 · worker(api) · commit: pendiente — api: GET stores y facilities con ETag
- T-104 · S2 · worker(security) · commit: pendiente — security: cifrado de campos AES-GCM, índice ciego y rotación de claves
- T-105 · S2 · worker(api) · commit: pendiente — api: plantillas, viajes, paradas y POST /sync idempotente
- T-106 · S2 · worker(ui) · commit: pendiente — web: cliente API tipado, outbox y sincronización
- T-107 · S2,S3 · worker(devops) · commit: pendiente — devops: PostgreSQL en compose y copias cifradas con age
- T-200 · S2 · worker(api) · commit: pendiente — api+db: clientes, camiones, usuarios, user_clients, repostajes y CRUD admin
- T-210 · S2 · worker(ui) · commit: pendiente — web: `bp-data-table` y vistas admin con filtros, orden y paginación
- T-220 · S2 · worker(ui) · commit: pendiente — web: publicar viaje multipaso, cierre con km finales y repostajes
- T-230 · S2 · worker(ui) · commit: pendiente — web: landing pública
- T-240 · S2 · worker(security) · commit: pendiente — security: auditoría final y revisión RGPD

## Log
- L1 (2026-12-16, usuario): "mejora el proyecto, desarrollalo, crea uan front, un backend, haz que pueda servirlo en mi propio server"
- L2 (2026-12-16, decisión usuario): alcance = "F3 completo: plataforma entera".
- L3 (2026-12-16, decisión usuario): servidor = "lo voy a levantar en mi propio server junto con otro proyecto, dejalo preparado, pero necesitare caonfigurar caddy con varios dominios/subdominios".
- L4 (2026-12-16, usuario, requisitos previos de datos y README): "Pero los datos reales los quiero, ya que quiero usar la pagina para comprobar esa informacion, quiero que se sirva informacion real y veridica"; "expose it through github pages, do the repo public, and publishit"; "update the readme with the project description, It's a util to help truck drivers to suministrate to PlusFresc supermarkets. The shops data are public, it's from their web (plusfresc.cat, like https://www.plusfresc.cat/wp-json/plusfresc-api/v1/shop-details/44)".
- L5 (evidencia 2026-12-16): verificación independiente `gentle-ai-verify` item 5 = PASS en `071de52` (repo público, Pages `built`, HTTP 200 en `/` y `legacy/BuskPlu_v11.html`, sha256 idéntico, sin secretos ni rutas locales en el historial). Riesgos residuales anotados: Pages sirve todo el árbol `main`; sin gate de CI; sin licencia.
- L6 (decisión técnica 2026-12-16): se sigue el TDD (monorepo npm workspaces, Web Components nativos sin frameworks, Fastify + zod, PostgreSQL 16, Docker Compose + Caddy) y `tasks/backlog.yaml` con sus criterios de aceptación. Se añade T-031 para el Caddy multi-dominio/subdominio pedido en L3.
