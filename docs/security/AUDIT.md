# AUDIT · Informe de seguridad de BuskPlu (T-240 · S2)

Estado: informe final de auditoría · Fecha: 2026-12-16 · Alcance: plataforma
completa F3 (`apps/api`, `apps/web`, `infra/`) contra `docs/02-TDD.md` §9 y
`docs/01-RFC.md` §4.2.

**Este informe es documentación de ingeniería, no asesoramiento legal.** La
revisión RGPD correspondiente está en `docs/security/RGPD.md` y su nota de
alcance vale aquí también.

---

## 1. Ámbito y método

Auditoría de lectura (sin modificaciones de código) sobre la implementación
actual de la rama `feat/buskplu-platform`:

- `apps/api/src/core/` — config validada, errores `problem+json`, cabeceras
  base, health/readiness.
- `apps/api/src/auth/` — argon2id, sesiones, cookies, CSRF, rate limiting,
  audit writer, `/me`.
- `apps/api/src/crypto/` — cifrado AES-256-GCM por campo, índice ciego,
  rotación.
- `apps/api/src/admin/`, `apps/api/src/trips/`, `apps/api/src/plans/`,
  `apps/api/src/sync/`, `apps/api/src/catalog/`.
- `apps/api/migrations/0001_initial_schema.sql`.
- `infra/caddy/`, `infra/backup/`, `infra/docker-compose.yml`,
  `infra/env.example`, `docs/RUNBOOK.md`.

Método: inspección de código con referencias `fichero:línea`, contraste con
cada punto de TDD §9 y RFC §4.2, y revisión de los procedimientos de
operación (backups, despliegue, rotación).

---

## 2. Activos

| Activo                                                             | Dónde vive                                                                           | Sensibilidad                                         |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------ | ---------------------------------------------------- |
| PII de usuarios (email, teléfono, DNI, nombre, hash de contraseña) | `users` (`email_enc`, `email_bidx`, `phone_enc`, `dni_enc`, `name`, `password_hash`) | Alta                                                 |
| Viajes y notas de conductor                                        | `trips`, `trip_stops` (`note_enc`), `trip_stop_docks`, `refuels`                     | Media (patrón de trabajo, ubicaciones, km)           |
| Sesiones                                                           | `sessions` (`token_hash`, `user_agent`, `expires_at`)                                | Media (suplantación)                                 |
| Claves de cifrado de campos e índice ciego                         | solo `APP_ENC_KEYS` / `APP_BIDX_KEY` en `infra/.env` (fuera del repo)                | Crítica                                              |
| Hashes de contraseña                                               | `users.password_hash`                                                                | Crítica                                              |
| Copias de seguridad                                                | `*.sql.age` cifradas con `age`                                                       | Crítica (contienen TODO lo anterior)                 |
| Registro de auditoría                                              | `audit_log` (dif JSONB, actor_id, user_agent)                                        | Media (metadatos personales en claro)                |
| Catálogo del cliente                                               | `clients`, `stores`, `facilities`, `docks`, `plan_templates`                         | Comercial (teléfono y dirección de tiendas en claro) |

## 3. Actores y modelo de amenazas (resumen)

- **Conductor legítimo**: puede leer/escribir solo sus viajes, repostajes y
  sesión; la app web le da acceso a todo su propio dato (sin borrado
  autoservicio).
- **Admin de la plataforma**: CRUD completo de catálogo y usuarios, puede
  descifrar PII vía la API (el DTO la descifra en el límite). Es el actor con
  mayor poder: un admin comprometido ve toda la PII en claro.
- **Atacante anónimo en la red**: se enfrenta a TLS 1.3, HSTS, CSP estricta,
  rate limiting y CSRF; la superficie pública es la PWA estática + `/api/v1`.
- **Atacante con acceso a la BD (dump o volumen)**: obtiene PII cifrada
  (AES-256-GCM + AAD), hashes argon2id, `audit_log` y metadatos en claro
  (nombres, user_agent, km, fechas) — las claves NO están en la BD ni en el
  dump de tablas de la aplicación (viven en `infra/.env` del contenedor), pero
  sí en el mismo servidor.
- **Operador/n Insider**: acceso físico al servidor: `.env` con claves + volumen
  de BD = datos en claro. Mitigación parcial: la clave age de backups está
  fuera del servidor.
- **Cadena de suministro**: dependencias npm (lockfile); CI despliega en push a
  `main` con environment `production` con revisor requerido (control humano).

---

## 4. Hallazgos contra TDD §9

Convenciones: ✅ implementado y verificado en el código · ⚠️ implementado con
limitación real · ❌ hueco o riesgo residual.

| #   | Requisito TDD §9                                                                                                             | Estado | Evidencia                                                                                                                                                                                                                                                 | Notas                                                                                                                                                                             |
| --- | ---------------------------------------------------------------------------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | TLS 1.3 (Caddy) + HSTS + redirección HTTPS                                                                                   | ✅     | `infra/caddy/sites/buskplu.caddy.example:12` (`protocols tls1.3`), `:43` (HSTS 1 año, preload); HTTP→HTTPS automático de Caddy; idéntico en modo B (`infra/caddy/integrations/other-caddy-buskplu.caddy.example:63-70`)                                   | En modo B las cabeceras dependen de importar el snippet en el Caddy ajeno; verificación manual `curl -I` (RUNBOOK §10.4.5). No hay gate automático que falle si faltan cabeceras. |
| 2   | Contraseñas argon2id                                                                                                         | ✅     | `apps/api/src/auth/password.ts:13-25` (m=19456, t=2, p=1, parámetros OWASP); verificación nunca lanza en hash corrupto (`:27-33`)                                                                                                                         | Política de contraseña mínima 8 chars (`apps/api/src/admin/contracts.ts:78`): débil para el rol admin; sin comprobación contra listas filtradas.                                  |
| 3   | Sesión: token aleatorio 32 B, solo hash en BD                                                                                | ✅     | `apps/api/src/auth/sessions.ts:11-21` (`randomBytes(32)`, SHA-256 para guardar)                                                                                                                                                                           | El token completo solo existe en la cookie.                                                                                                                                       |
| 4   | Cookie `HttpOnly; Secure; SameSite=Lax`                                                                                      | ✅     | `apps/api/src/auth/cookies.ts:9-15`                                                                                                                                                                                                                       | Sin `__Host-` prefix (aceptable: la app es same-origin).                                                                                                                          |
| 5   | CSRF: cabecera personalizada + comprobación de origen                                                                        | ✅     | `apps/api/src/auth/csrf.ts:31-52`, aplicado como hook global a todo método mutante (`apps/api/src/auth/routes.ts:107-109`)                                                                                                                                | `allowedOrigins` vacío por defecto: solo same-origin; correcto para la PWA servida por el mismo dominio.                                                                          |
| 6   | Cifrado de campos AES-256-GCM, nonce 12 B, AAD `tabla.columna.id`                                                            | ✅     | `apps/api/src/crypto/field-cipher.ts:6-9` (formato exacto), `:89-103` (encrypt), `:75-78` (AAD)                                                                                                                                                           | Cubre `email`, `phone`, `dni` (`users`) y `note` (`trip_stops`) — `apps/api/src/admin/repository.ts:225-246`, `apps/api/src/trips/repository.ts:269-275`.                         |
| 7   | Claves en `APP_ENC_KEYS` (`id:base64`), nunca en repo ni BD; escrituras con la más reciente, lecturas aceptan las anteriores | ✅     | `apps/api/src/core/config.ts:65-112` (validación zod: 32 B, ids únicos 0-255); `apps/api/src/crypto/field-cipher.ts:67-83`                                                                                                                                | Las claves viven en `infra/.env` del mismo servidor que la BD (custodia dual): ver R-7.                                                                                           |
| 8   | Rotación: re-cifrado por lotes y retirada de la clave vieja                                                                  | ⚠️     | `apps/api/src/crypto/field-cipher.ts:151-176` (`rotateField`, idempotente) y `:183-197` (`rotateBatch`, puro) — solo usados en tests (`apps/api/src/crypto/field-cipher.test.ts:180-258`)                                                                 | No existe scheduler/CLI de rotación ni job de re-cifrado: la rotación es un procedimiento manual pendiente de automatizar. Ver R-2.                                               |
| 9   | Índice ciego HMAC-SHA256 sobre valor normalizado, solo coincidencia exacta                                                   | ✅     | `apps/api/src/crypto/blind-index.ts:10-19` (trim + lowercase + HMAC); login por email `apps/api/src/auth/routes.ts:120-124`                                                                                                                               | Búsqueda admin por substring de email impossible by design (`apps/api/src/admin/repository.ts:356-394`, filtro solo por nombre) — coherente con §9.                               |
| 10  | Copias: `pg_dump` cifrado con `age`; clave privada fuera del servidor; prueba de restauración trimestral                     | ✅/⚠️  | `infra/backup/backup.sh:22-40` (rechaza clave privada como destinatario, solo pública), `infra/backup/README.md` (custodia §Custodia, ejercicio trimestral), `infra/backup/test-restore.sh`                                                               | La programación diaria es cron/systemd del HOST (ejemplo en README, no desplegada por el repo); el ejercicio trimestral es manual. Ver R-5.                                       |
| 11  | Cabeceras: CSP sin `unsafe-inline`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`                        | ✅     | API: `apps/api/src/core/app.ts:44-50` (`default-src 'none'; frame-ancestors 'none'`); PWA: `infra/caddy/sites/buskplu.caddy.example:43-47` (CSP estricta, sin `unsafe-inline` ni `unsafe-eval`)                                                           | Modo B duplica las cabeceras vía snippet; su ausencia no rompe nada ruidosamente. Ver R-8.                                                                                        |
| 12  | Limitación de intentos de login                                                                                              | ⚠️     | `apps/api/src/auth/routes.ts:29-30` (30/min por IP en `/auth/*`; 5/15 min por IP+email en login), `apps/api/src/auth/rate-limit.ts:41-42,82`                                                                                                              | Limitador **en memoria por proceso**: se pierde al reiniciar, no se comparte entre réplicas, y la clave IP+email permite rotar IPs contra una cuenta. Ver R-1.                    |
| 13  | Minimizar, retención, exportar y borrar datos de conductores (RGPD)                                                          | ⚠️     | Minimización parcial: solo 4 campos cifrados; `sessions.user_agent`, `users.name`, `audit_log.diff` con `name` en claro. **No existen endpoints de export/borrado autoservicio**; el borrado admin falla con 500 si el usuario tiene viajes (ver R-3/R-4) | Procedimiento manual documentado en `docs/security/RGPD.md`. Ver R-3.                                                                                                             |

Otros controles transversales verificados (fuera de la lista literal de §9
pero exigidos por §6/§8 y relevantes para seguridad):

- **Autorización y IDOR**: guardas de rol y propiedad (`apps/api/src/auth/guards.ts:30-70`); un conductor solo ve sus viajes/repostajes, peticiones con `driver` ajeno → 403 sin divulgación (`apps/api/src/trips/routes.ts:185-198`, `apps/api/src/admin/routes.ts:434-452`).
- **Enumeración de usuarios**: mensaje genérico de credenciales inválidas y verificador argon2 quemado cuando el email no existe, igualando tiempos (`apps/api/src/auth/routes.ts:52-56,127-131`).
- **SQL siempre parametrizado**: revisados todos los repos; el patrón ILIKE escapa `%` y `_` (`apps/api/src/admin/repository.ts:73-78`).
- **Errores `problem+json`** con `request_id` y sin detalle interno en 5xx (`apps/api/src/core/problem.ts:19-56`, `apps/api/src/core/errors.ts`).
- **Inmutabilidad del viaje cerrado** por triggers de BD (`apps/api/migrations/0001_initial_schema.sql:178-242`), no solo en servicio.
- **Migraciones antes de la nueva versión** (`infra/docker-compose.yml`, `depends_on: migrate: service_completed_successfully`).
- **Sin secretos en el repo**: `infra/env.example` solo placeholders `CHANGE-ME` que hacen fallar la validación zod al arrancar; `.env` git-ignorado.
- **`/healthz`/`/readyz` no expuestos por Caddy** (solo red docker/loopback); `readyz` no filtra detalle interno en 5xx porque no llega al público.
- **Rate limit en rutas de escritura** (120/min por IP): `apps/api/src/admin/routes.ts:33`, `apps/api/src/trips/routes.ts:39`, `apps/api/src/sync/routes.ts:37`.

---

## 5. Limitaciones reales observadas (honestidad del informe)

Estas son las limitaciones que un lector debe asumir tal cual; ninguna se
oculta en la tabla anterior:

1. **Rate limiting en memoria, por proceso** (`apps/api/src/auth/rate-limit.ts:42`):
   un reinicio de la API borra los contadores; si mañana hay varias réplicas
   detrás de Caddy, cada una lleva su propio contador y los límites se
   multiplican por N; un atacante que rota IPs evita el límite por IP+email
   (5 intentos) contra una cuenta concreta. Mitigado por el coste argon2id
   (≈19 MiB/verificación) y el verificador quemado, pero es una limitación
   estructural mientras no haya almacén compartido (Redis/Postgres).
2. **No hay scheduler de rotación de claves**: `rotateBatch` está probado pero
   nadie lo invoca en producción. Añadir una clave nueva a `APP_ENC_KEYS` es
   seguro (lectura acepta todas), pero el re-cifrado de filas y la retirada
   de la clave vieja son hoy un procedimiento manual sin script ni job.
3. **El libro de idempotencia de `/sync` vive en `audit_log`**
   (`apps/api/src/sync/routes.ts:76-80`): la detección de duplicados consulta
   filas de auditoría por `mutation_id`. Consecuencia: una política de
   purga/borrado de `audit_log` demasiado agresiva rompería la idempotencia
   de reintentos del outbox. Cualquier retención de `audit_log` debe
   coordinarse con este acoplamiento (ver RGPD §3 y R-6).
4. **TTL de sesión = 30 días por defecto**
   (`apps/api/src/auth/routes.ts:36`), sin caducidad por inactividad ni
   revocación por dispositivo (el logout borra solo el token actual). La
   limpieza de sesiones expiradas es oportunista: solo ocurre en cada login
   (`apps/api/src/auth/sessions.ts:30`), no hay job periódico.
5. **Custodia de claves**: `APP_ENC_KEYS`, `APP_BIDX_KEY` y
   `DATABASE_URL` (con contraseña) están en `infra/.env` del mismo servidor
   que la BD. Compromiso del servidor = datos + claves = PII en claro. La
   clave age de backups sí está fuera del servidor (bien), pero es un punto
   único de fallo del operador: perderla es perder las copias (riesgo ya
   anotado en RFC §7).
6. **`audit_log` no está cifrado en reposo** ni a nivel de campo: guarda en
   claro el `name` del usuario creado (`apps/api/src/admin/routes.ts:233-241`
   — el email sí se omite deliberadamente), el `user_agent` de cada login
   (`apps/api/src/auth/routes.ts:165-171`), y `entity_id` de los eventos.
   `sessions.user_agent` también es texto claro. No son secretos, pero son
   datos personales que el esquema de cifrado de §9 no cubre.
7. **Cifrado a nivel de disco ausente**: el volumen `db-data` no lleva
   LUKS/dm-crypt; el cifrado es de aplicación (4 campos). Datos como
   `stores.phone`/`address` (contactos de tiendas), km, fechas y patrones de
   ruta quedan en claro en disco y en las copias (que sí están cifradas con
   age). TDD §9 no exige más, pero es el límite real de la protección.
8. **CSP en modo B verificada a mano**: si el operador del otro Caddy no
   importa el snippet con las cabeceras (`infra/caddy/integrations/other-caddy-buskplu.caddy.example`),
   la PWA se sirve sin CSP y nada del despliegue de BuskPlu lo detecta.
9. **Borrado de usuario admin con viajes falla con 500**: `DELETE /api/v1/users/:id`
   (`apps/api/src/admin/repository.ts:473-477`) no mapea la violación FK de
   `trips.driver_id`/`refuels.driver_id` (sin `ON DELETE`, `0001:114,151`),
   así que borrar un conductor con historial revienta como `INTERNAL_ERROR`
   en lugar de un 409 con código estable. Es además el síntoma de que el
   borrado RGPD no está resuelto en producto (ver RGPD §5).
10. **Sin MFA y sin política robusta de contraseñas para admins** (mínimo 8
    caracteres, `apps/api/src/admin/contracts.ts:78`). Para una herramienta
    interna con pocos usuarios es un riesgo aceptado, pero debe constar.

---

## 6. Recomendaciones priorizadas

**P1 · Antes de datos reales en producción**

1. **Decidir y documentar la retención de `audit_log`** coordinada con el
   libro de idempotencia de `/sync` (R-3, hallazgo 3): p. ej. purga de filas
   con `at < now() - interval '12 months'` salvo las que llevan
   `mutation_id` recientes, o mover el ledger a una tabla propia en la
   próxima migración (solución estructural preferible).
2. **Job de limpieza de sesiones expiradas** (cron diario en el host o
   statement en el contenedor `migrate`): `DELETE FROM sessions WHERE expires_at < now()`
   — hoy solo se limpia al entrar (`apps/api/src/auth/sessions.ts:30`).
3. **Revisar el TTL de sesión de 30 días**: para una herramienta de equipo
   basta 7–14 días (variable de entorno en `AuthRoutesOptions.sessionTtlMs`,
   ya existe el gancho `apps/api/src/auth/routes.ts:99`).
4. **Cerrar el 500 del borrado admin** (`admin/repository.ts:473`): mapear
   FK 23503 a 409 `USER_IN_USE` como el resto de entidades.

**P2 · Corto plazo**

5. **Script/CLI de rotación de claves** que recorra `users` (email, phone,
   dni) y `trip_stops` (note) con `rotateBatch` por lotes idempotentes,
   registre progreso y permita retirar la clave vieja al terminar (la primitiva
   ya está probada; falta el "pegamento" de lectura/escritura).
6. **Rate limiting persistente** si se prevén varias réplicas o se quiere
   tolerancia a reinicios (tabla `rate_limit` en Postgres o Redis); mínimo:
   añadir un contador por **email** además del de IP+email para frenar el
   password spraying con rotación de IPs.
7. **Verificación automática de cabeceras en el despliegue** (modo A y B):
   extender el smoke check post-deploy para afirmar HSTS + CSP en la URL
   pública, de modo que un Caddy ajeno mal configurado falle el deploy en
   lugar de requerir un `curl -I` humano.
8. **Elevar la política de contraseñas admin** (≥ 12 caracteres) y valorar
   TOTP para el rol admin.

**P3 · Deseable**

9. Cifrar o minimizar los metadatos personales de `audit_log`
   (`user.created` podría omitir el `name` igual que omite el email) y
   `sessions.user_agent` (truncar a familia de SO/navegador).
10. Documentar (y decidir) el cifrado a nivel de disco del volumen de BD o
    del host (LUKS), como defensa en profundidad frente al robo físico.
11. Endpoints de exportación/borrado RGPD en producto (hoy: procedimiento
    manual en `docs/security/RGPD.md`).
12. Automatizar la programación de backups y el recordatorio del ejercicio
    trimestral de restauración en CI (hoy: cron del host + checklist
    manual).

---

## 7. Verificación de este informe

Cada referencia `fichero:línea` fue comprobada contra el árbol en el momento
de redactar (rama `feat/buskplu-platform`). Las pruebas automatizadas
existentes cubren: cifrado/rotación (`field-cipher.test.ts`, `blind-index.test.ts`),
sesiones/cookies/CSRF/guards/rate-limit (`apps/api/src/auth/*.test.ts`),
CRUD admin con campos cifrados (`apps/api/src/admin/*.test.ts`), sync
idempotente (`apps/api/src/sync/sync.test.ts`) y restauración de backups
(`infra/backup/test-restore.sh`). No hay prueba automatizada de cabeceras
Caddy ni del TTL de sesión en producción (configuración por entorno).

---

## 8. Endurecimiento posterior (post-entrega · 2026-12-17)

Segunda pasada de endurecimiento sobre `main` tras la revisión de los avisos
informativos de las revisiones nativas por slices:

**Corregido**

- **Rate limiting**: las peticiones rechazadas ya no se registran (un flood no
  extiende la ventana ni hace crecer el bucket indefinidamente). En login, los
  intentos se reservan **antes** de la verificación argon2id (concurrencia y
  emails inexistentes consumen presupuesto) y se añade un límite por **email**
  (`20/15 min`)… **no**: se descartó el límite global por email para evitar un
  lockout DoS dirigido (un atacante podría bloquear el login correcto de una
  víctima desde otras IPs). El presupuesto queda por IP+email, reservado antes
  de argon2 (concurrencia y emails inexistentes cuentan) y se devuelve ante
  errores de infraestructura; un login correcto limpia el contador.
- **CSRF**: doble envío con cookie `__Host-buskplu_csrf` (Secure, SameSite=Lax,
  Path=/, legible por el cliente same-origin) emitida en el login y limpiada en
  el logout; la cabecera `X-CSRF-Token` debe coincidir en tiempo constante
  cuando la cookie está presente, además de la comprobación de `Origin`. El
  cliente web lee el token de la cookie.
- **Conflictos admin**: renombrar un cliente o cambiar la matrícula de un
  camión a un valor existente devuelve `409 CLIENT_EXISTS` / `409 TRUCK_EXISTS`
  (antes 500 por violación única no capturada).
- **Configuración**: en `NODE_ENV=production` el arranque falla si faltan
  `DATABASE_URL`, `APP_ENC_KEYS` o `APP_BIDX_KEY`.
- **Service worker**: las rutas privadas de API (`/api/v1/trips`, `/refuels`,
  `/auth/*`, `/me`, `/sync`, admin) se marcan `bypass` y nunca se cachean (solo
  el catálogo público `stores`/`facilities`); `ignoreVary` queda acotado a
  assets inmutables `cache-first` (los módulos con `Vary: Origin`), nunca a
  navegación ni API.
- **Workflows**: `check.yml` declara `permissions: contents: read`; ambos
  workflows hacen checkout con `persist-credentials: false`; la validación de
  `rollback_image_tag` exige `^sha-[0-9a-f]{7,40}$`.
- **Backups**: `restore.sh` valida el descifrado y que el volcado no esté vacío
  **antes** de tocar la base de datos (un backup corrupto no deja restauración
  parcial), con fichero temporal privado (`umask 077`, contenedor efímero) y
  limpieza garantizada; `set -euo pipefail`.
- **Contenedores**: `no-new-privileges`, `cap_drop: [ALL]` en API, migraciones,
  backup y restore; la API corre con sistema de ficheros `read_only` y `tmpfs`
  en `/tmp`.
- **Dependencias y código**: `npm audit` sin vulnerabilidades; sin `eval`,
  `new Function`, `innerHTML` ni ejecución de procesos en código de producción;
  SQL parametrizado en todo el API (las únicas llamadas `unsafe` son bases de
  datos de test y el runner de migraciones propias).

**Residual aceptado**

- Rate limiting en memoria por proceso (válido para una sola réplica; reiniciar
  limpia contadores). El password spraying muy distribuido entre muchas IPs
  queda acotado por el límite por IP de `/auth/*` y el presupuesto IP+email;
  un contador por email consultado sin bloquear credenciales válidas (tabla o
  Redis) es trabajo futuro.
- Fuerza de contraseña mínima de 8 caracteres (subir a ≥12 para admin/TOTP es
  trabajo de producto).
- `audit_log` y sesiones expiradas sin job de purga programado (Runbook).
- El fallback CSRF sin cookie (sesiones antiguas o clientes sin cookie) exige
  cabecera y mismo origen; el navegador con login normal siempre tiene cookie
  double-submit.
- El despliegue en servidor requiere secrets/entorno y `DEPLOY_ENABLED=true`.
