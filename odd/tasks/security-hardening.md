# Security hardening · BuskPlu Web

Estado: en curso · Rama: `security/hardening`

## Specs
- **S1**: "endurece, revisa la seguridad, vulnerabilidades, posibles ataques, inyecciones..."

## Tasks
- H-1 · S1 · inline · hecho — API: rate limiter que no se realimenta con peticiones rechazadas, reserva de intentos de login antes de argon2 (incluye emails inexistentes y concurrencia) y límite por email; mapeo de conflicto único en `updateClient`/`updateTruck`; fail-fast de configuración en producción; CSRF con cookie double-submit.
- H-2 · S1 · inline · hecho — Web/SW/infra: no cachear API privada en el service worker y acotar `ignoreVary` a assets; validación estricta de `rollback_image_tag`; permisos mínimos y `persist-credentials: false` en workflows; restore cifrado sin fichero plano en disco; opciones de seguridad en compose; smoke check de cabeceras en deploy.
- H-3 · S1 · inline · hecho — Documentar hallazgos y residuales en `docs/security/AUDIT.md` y `reports/security-hardening.md`.

## Log
- L1 (2026-12-17, usuario): "endurece, revisa la seguridad, vulnerabilidades, posibles ataques, inyecciones..."
- L2 (evidencia 2026-12-17): auditoría inicial: `npm audit` 0 vulnerabilidades; sin `eval`/`child_process` en producción; SQL parametrizado (solo `unsafe` en test DB y migraciones internas); `innerHTML` solo en tests.
- L3 (evidencia 2026-12-17): tests nuevos/actualizados en rate-limit, csrf, cookies, config, auth routes y admin (conflictos 409); suite de `sw-core` actualizada (API privada bypass, `ignoreVary` solo assets). `npm run check` local y `npx prettier --check .` en verde.
- L4 (evidencia 2026-12-17): compose validado con `docker compose config` (principal y backup); `bash -n infra/backup/restore.sh` OK.
- L5 (evidencia 2026-12-17): corrección tras revisión nativa `review-b4d04a9691a7a711`: eliminado el límite global por email (evitaba lockout DoS), presupuesto IP+email devuelto en errores de infraestructura, restore valida descifrado/volcado antes de tocar la BD con temp privado `umask 077`, y decodificación de cookie CSRF tolerante. 189 tests dirigidos en verde.
