# Informe · endurecimiento de seguridad

- **Rama**: `security/hardening`
- **Estado**: cambios y verificación local en verde; pendiente de CI y revisión nativa

## Alcance revisado

`npm audit` (0 vulnerabilidades), búsqueda de `eval`/`new Function`/`innerHTML`/
`child_process`/`unsafe`, revisión de auth/sesión/CSRF/rate-limit, cripto,
validación zod, SQL, service worker, backups, compose, Caddy y workflows.

## Cambios

1. **Rate limiting**: rechazos sin registro (sin extensión de ventana), reserva
   de intentos de login antes de argon2 (cubre concurrencia y emails
   inexistentes) y límite adicional por email (20/15 min) contra password
   spraying distribuido.
2. **CSRF double-submit**: cookie `__Host-buskplu_csrf` emitida en login,
   comparación en tiempo constante con `X-CSRF-Token`, limpieza en logout y
   lectura de la cookie en los clientes web (`client.ts` y `refuel-api.ts`).
3. **Conflictos admin**: `PATCH /clients` y `PATCH /trucks` a valores únicos
   existentes devuelven 409 (`CLIENT_EXISTS` / `TRUCK_EXISTS`) en vez de 500.
4. **Configuración**: fallo rápido en producción sin `DATABASE_URL`,
   `APP_ENC_KEYS` o `APP_BIDX_KEY`.
5. **Service worker**: bypass de toda API privada (no se cachea en dispositivo
   compartido) e `ignoreVary` solo para assets `cache-first`.
6. **Workflows**: `permissions: contents: read`, `persist-credentials: false` y
   validación estricta `^sha-[0-9a-f]{7,40}$` de la etiqueta de rollback.
7. **Infra**: restore descifrado en flujo sin fichero plano temporal;
   `set -euo pipefail`; contenedores con `no-new-privileges`, `cap_drop: [ALL]`
   y API `read_only` con `/tmp` en tmpfs.
8. **Documentación**: nueva sección 8 en `docs/security/AUDIT.md` con lo
   corregido y los residuales aceptados.

## Decisiones

- **D1 · Double-submit sin migración de BD**: la cookie CSRF se emite en el
  login y se valida contra la cabecera; no requiere tocar la tabla `sessions`.
- **D2 · Límite por email con ventana 15 min / 20 intentos**: frena spraying
  sin bloquear logins normales de un mismo email desde distintas IPs.
- **D3 · API privada fuera del cache del SW**: solo el catálogo público sigue
  con stale-while-revalidate; el resto es network-only.

## Verificación

- Tests dirigidos: auth (rate-limit, csrf, cookies, config, routes), admin y
  service worker en verde; `npm run check` local exit 0; `npx prettier --check .`
  en verde; `docker compose config` (principal y backup) OK; `bash -n` de
  `restore.sh` OK.
