# Informe · endurecimiento de seguridad

- **Rama**: `security/hardening`
- **Estado**: cambios y verificación local en verde; pendiente de CI y revisión nativa

## Alcance revisado

`npm audit` (0 vulnerabilidades), búsqueda de `eval`/`new Function`/`innerHTML`/
`child_process`/`unsafe`, revisión de auth/sesión/CSRF/rate-limit, cripto,
validación zod, SQL, service worker, backups, compose, Caddy y workflows.

## Cambios

1. **Rate limiting**: rechazos sin registro (sin extensión de ventana) y
   reserva de intentos de login antes de argon2 (cubre concurrencia y emails
   inexistentes), devolviendo el intento ante errores de infraestructura. Se
   descartó el límite global por email por introducir un lockout DoS dirigido
   (hallazgo R4-001 de la revisión nativa).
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
7. **Infra**: restore valida descifrado y volcado no vacío antes de tocar la BD
   (sin restauraciones parciales), con temp privado `umask 077`, limpieza
   garantizada y `set -euo pipefail` (hallazgo R4-002 corregido); contenedores
   con `no-new-privileges`, `cap_drop: [ALL]` y API `read_only` con `/tmp` en
   tmpfs.
8. **Documentación**: nueva sección 8 en `docs/security/AUDIT.md` con lo
   corregido y los residuales aceptados.

## Decisiones

- **D1 · Double-submit sin migración de BD**: la cookie CSRF se emite en el
  login y se valida contra la cabecera; no requiere tocar la tabla `sessions`.
- **D2 · Presupuesto por IP+email sin límite global por email**: mantiene el
  freno de fuerza bruta por red y evita el lockout DoS dirigido sobre una
  cuenta; el spraying muy distribuido queda como residual documentado.
- **D3 · API privada fuera del cache del SW**: solo el catálogo público sigue
  con stale-while-revalidate; el resto es network-only.

## Verificación

- Tests dirigidos: auth (rate-limit, csrf, cookies, config, routes), admin y
  service worker en verde; `npm run check` local exit 0; `npx prettier --check .`
  en verde; `docker compose config` (principal y backup) OK; `bash -n` de
  `restore.sh` OK.
