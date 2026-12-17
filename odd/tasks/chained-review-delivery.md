# Chained review delivery · BuskPlu Web (slices revisables bajo RDD)

Estado: **completado** · Entrega final en `main` (`65ffecd`): slices 01-17 mergeados (PRs #3-#20)

## Specs
- **S1**: "Mantener RDD y revisar por slices" — dividir la entrega en candidatos pequeños que quepan en el presupuesto de revisión nativo.
- **S2**: "Abrir PR y fusionar a main" — publicar la plataforma en `main` (GitHub Pages sirve desde `main`).
- **S3**: "lo voy a levantar en mi propio server junto con otro proyecto, dejalo preparado, pero necesitare caonfigurar caddy con varios dominios/subdominios"

## Tasks
- T-1 · S1 · hecho — CI con PostgreSQL service + `TEST_DATABASE_URL` + teardown tolerante.
- T-2 · S1 · hecho — Slices encadenados (≤160 KB de patch) y ramas creadas.
- T-3 · S1 · hecho — Revisión nativa y merge secuencial por slice (8 revisiones nativas aprobadas y reconocidas; 5 correcciones acotadas validadas).
- T-4 · S2 · hecho — Verificación final: `check` en `main` en verde; Pages sirve la demo legacy (build estático de `main`) y la plataforma nueva se despliega en servidor propio vía Caddy.

## Presupuesto y correcciones
- Presupuesto medido: cabe ~160 KB de patch (prompt por lente ~181 KB); falla ~195 KB.
- Slice 07 (`review-222cd22e24c2e0c9`) aprobado tras corregir 2 CRITICAL: `trustProxy: 'loopback,uniquelocal'` (IP por cliente) y restauración de web-dist previo en fallos de preflight/rollback.
- Linaje previo `review-7d1ae2d620a92069` quedó escalado tras rechazo del validador (R4-002 sin mecanismo de restauración de frontend).

## Slices

| Slice | Rama | Commit límite | Contenido |
| --- | --- | --- | --- |
| 01-06 | `main` | `d9d3fe3` | bootstrap, schema/domain/web core, API core+migrations, crypto, Mi Ruta+planner |
| 07 | `main` | `d9d3fe3` | infra compose/Caddy, auth/sesión, prefijo /api/v1, rollback seguro y trustProxy |
| 08 | `feat/step-08` | `1f0d262` | Carga + catálogo ETag |
| 09 | `feat/step-09` | `881b0d6` | Plan semanal/IndexedDB |
| 10 | `feat/step-10` | `081ce19` | backups age + env docs + PWA |
| 11 | `feat/step-11` | `f089411` | deps Lighthouse/axe |
| 12 | `feat/step-12` | `bd7fae9` | plantillas/viajes/sync API + landing |
| 13 | `feat/step-13` | `925d6f7` | fix estilos + auditorías CI + admin API |
| 14 | `feat/step-14` | `4d55faf` | cliente API/outbox + fix web/offline |
| 15 | `feat/step-15` | `23e0044` | admin UI + e2e + type-only + Mi Ruta IndexedDB |
| 16 | `feat/step-16` | `fee65f5` | publicar viaje + repostajes |
| 17 | `feat/step-17` | `65ffecd` (merge) | docs seguridad + cobertura + umbrales + fixes + informes + este doc |

## Log
- L1 (2026-12-16, usuario): "continua donde lo dejamos!"
- L4 (decisión usuario): "Mantener RDD y revisar por slices".
- L9 (evidencia): slices 01-06 mergeados (PRs #3-#9); slices 07 reconstruido con fixes de CI/cobertura/flake.
- L10 (evidencia): slice 07 PR #10 mergeado tras revisión nativa aprobada y reconocida.
- L11 (evidencia 2026-12-17): slice 07-17 completados y mergeados (PRs #10-#20). Revisiones nativas aprobadas: slice 08/09/11/12/15 con `reviewDue: false`; slice 10 (`review-09f1e9a7f1739d40`), 13 (`review-64200e13d3609e04`), 14 (`review-4711ec4d6f03a6e9`), 16 (`review-c5f15c2f530e4496`) y 17 (`review-022e372dd5008b6f`) con correcciones/bugs reales arreglados antes del merge. `main` final: `65ffecd`, `check` en verde.
- L12 (evidencia 2026-12-17): limpieza y pulido: ramas de trabajo eliminadas (locales y remotas), formateo Prettier completo (PR #21 + este PR), `deploy.yml` con `npm ci` y `DEPLOY_ENABLED`, README/LICENSE/.nvmrc y cierre de esta especificación (`reports/repo-polish.md`).
