# RUNBOOK · BuskPlu en servidor propio (T-030 · S1, S3)

Despliegue reproducible de BuskPlu (PWA + API + PostgreSQL) sobre Docker
Compose con Caddy, diseñado para convivir con **otro proyecto** en el mismo
servidor (S3). Este runbook es el procedimiento de operación; el código de
infraestructura vive en `infra/`.

Referencias: RFC §5.1 (arquitectura), TDD §5.4 (presupuestos), §8 (API), §9
(TLS 1.3, HSTS, cabeceras, cifrado), §11 (despliegue y operación).

## 1. Piezas

| Pieza                        | Fichero                                                                                                       | Rol                                                                                                                   |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Compose                      | `infra/docker-compose.yml`                                                                                    | `db` (postgres:16, volumen persistente `buskplu_db-data`), `migrate` (one-shot), `api`, `caddy` (perfil `standalone`) |
| Override modo B              | `infra/docker-compose.alongside.yml`                                                                          | añade la API a la red del proxy existente con el alias estable `buskplu-api`; nuestro Caddy no arranca                |
| Imagen API                   | `infra/Dockerfile.api`                                                                                        | multi-stage: build tsup del monorepo, runtime node 22 slim, usuario no root                                           |
| CLI migraciones              | `infra/api/migrate-cli.ts`                                                                                    | ejecuta migraciones y semillas idempotentes antes de arrancar la API                                                  |
| Caddy                        | `infra/caddy/Caddyfile` + `infra/caddy/sites/*.caddy`                                                         | TLS automático, estáticos, proxy `/api`, cabeceras (TDD §9)                                                           |
| Ejemplos multi-sitio (T-031) | `infra/caddy/sites/buskplu-admin.caddy.example`, `infra/caddy/integrations/other-caddy-buskplu.caddy.example` | segundo sitio/subdominio y snippet listo para el Caddy del otro proyecto (§10)                                        |
| Despliegue CI                | `.github/workflows/deploy.yml`                                                                                | build + push GHCR + SSH (`pull && up -d`), rollback por etiqueta                                                      |

**Cómo llegan los estáticos de la web**: no se hornean en ninguna imagen. El
workflow los construye con Vite (`apps/web/dist`), los sube como artefacto y
los sincroniza por rsync a `infra/web-dist` en el servidor; Caddy los monta
read-only en `/srv/web` desde `${WEB_DIST_PATH}` (por defecto `./web-dist`;
en desarrollo local, `WEB_DIST_PATH=../apps/web/dist`). Alternativa descartada:
hornear una imagen `caddy`+dist obliga a reconstruir imagen para cada cambio de
estático, y un volumen con nombre repartido entre imágenes oculta el estado.

**Cómo llegan las migraciones**: `migrate()`/`seed()` resuelven sus
directorios por defecto desde `import.meta.url`, que tras el bundling tsup no
coincide con la jerarquía del contenedor; por eso `infra/Dockerfile.api`
empaqueta `infra/api/migrate-cli.ts` y el servicio `migrate` pasa
`APP_MIGRATIONS_DIR` y `APP_SEEDS_DIR` explícitos.

## 2. Variables (`infra/.env`)

Copiar `infra/env.example` → `infra/.env` (git-ignorado) y rellenar. Sin este
fichero nada arranca: la configuración de la API se valida con zod y falla al
inicio (TDD §6), y `scripts/preflight.sh` lo exige. Claves:

- `BUSKPLU_DOMAIN` — dominio público (lo consume `sites/*.caddy` vía `{$VAR}`).
- `BUSKPLU_ADMIN_DOMAIN` — opcional, solo si se instala el segundo sitio de
  ejemplo (§10.1); cada sitio nuevo lleva su propia variable.
- `BUSKPLU_API_IMAGE` — imagen GHCR (`ghcr.io/<owner>/buskplu-api:main`).
- `POSTGRES_PASSWORD` / `DATABASE_URL` — la contraseña va URL-encodida en la
  URL y debe coincidir con `POSTGRES_PASSWORD`.
- `APP_ENC_KEYS`, `APP_BIDX_KEY` — `openssl rand -base64 32` (TDD §9).
- `API_LOCAL_PORT` — puerto loopback de la API (defecto 8080).
- Modo de despliegue: `COMPOSE_PROFILES=standalone` (modo A) o
  `PROXY_NETWORK` + `COMPOSE_FILE=docker-compose.yml:docker-compose.alongside.yml` (modo B).

## 3. Punto de control humano (obligatorio antes del primer despliegue)

Nada de esto se automatiza; es la barrera explícita que exige el backlog:

1. **DNS**: el dominio apunta (A/AAAA) al servidor y, según el modo (§4),
   los puertos 80/443 quedan libres para nuestro Caddy o ya los posee el otro
   proxy.
2. **Servidor**: Docker + Compose instalados; `infra/.env` creado con valores
   reales; `infra/caddy/sites/buskplu.caddy` creado desde el `.example`
   (solo modo A).
3. **GitHub**: environment `production` con revisor requerido
   (Settings → Environments) — el job `deploy` espera tu aprobación — y los
   secrets del §6 cargados.
4. **Copias**: plan de copias aceptado (§8; T-107 lo automatiza cifrado con `age`).
5. **Primer despliegue a mano**, paso a paso (§5), validando `healthz`,
   `readyz` y HTTPS antes de activar el despliegue automático.

Redes de seguridad añadidas para que ningún paso «pase en silencio»:

- `scripts/preflight.sh` falla si falta `infra/.env` o el sitio de Caddy, y
  valida el compose con el `.env` real antes de tocar servicios.
- Caddy no arranca mientras no exista ningún `sites/*.caddy` (error
  `open /etc/caddy/sites/*.caddy: no such file or directory`): no se publica
  nada sin configurar un dominio. Y si `BUSKPLU_DOMAIN` no está definida en
  `infra/.env`, el fichero de sitio se parsea como opciones globales y falla
  con `unrecognized global option: tls`: ambos fallos se resuelven creando el
  sitio y definiendo la variable.
- Los placeholders `CHANGE-ME` de `env.example` hacen fallar la API al
  arrancar (validación zod): nunca se sirve tráfico con credenciales falsas.

## 4. Modos: Caddy propio vs proxy existente (S3)

|                      | Modo A · standalone                                                | Modo B · alongside                                                                                                          |
| -------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| Quién posee 80/443   | nuestro Caddy                                                      | el proxy del otro proyecto                                                                                                  |
| Arranque             | `docker compose up -d` con `COMPOSE_PROFILES=standalone` en `.env` | `docker compose up -d` con `COMPOSE_FILE=docker-compose.yml:docker-compose.alongside.yml` y `PROXY_NETWORK=<red>` en `.env` |
| Caddy propio         | arranca (perfil `standalone`)                                      | **no arranca** (el perfil está desactivado)                                                                                 |
| La API es alcanzable | internamente: `api:3000`; host: `127.0.0.1:API_LOCAL_PORT`         | por el proxy del otro proyecto: `http://api:3000` (red compartida) o `http://127.0.0.1:API_LOCAL_PORT`                      |

- **Conflicto de puertos nunca silencioso**: si otro proyecto ya usa 80/443 y
  se fuerza el modo A, `docker compose up` falla con
  `port is already allocated`. Ese fallo es el buscado; no se cambian puertos
  por debajo para «que entre»: se elige el modo. (En la máquina de desarrollo
  actual, p. ej., otro stack con Caddy ya publica 80/443: ahí el modo correcto
  es el B, o no publicar nada.)
- **Modo B, dos formas de alcanzar la API** desde el proxy del otro proyecto:
  1. _Red compartida_ (recomendada): `PROXY_NETWORK` con el nombre de la red
     del otro proxy (`docker network ls`) y `docker network inspect` para
     confirmar. Nuestro contenedor `api` se une a esa red y el otro Caddy la
     proxifica a `http://api:3000` con el `Host` del dominio. Como el proxy
     ajeno es quien termina TLS y añade cabeceras, T-031 define el bloque de
     sitio equivalente con las mismas cabeceras del §9.
  2. _Loopback del host_: sin red compartida, el otro Caddy proxifica a
     `http://127.0.0.1:API_LOCAL_PORT`. Aislamiento máximo, un salto más.
- T-031 (multi-dominio/subdominio) se construye sobre la estructura §10; el
  override añade además el alias estable `buskplu-api` en la red compartida
  para que el proxy existente tenga un upstream DNS fijo.

## 5. Primer despliegue manual (reproducible)

En el servidor, con el checklist del §3 cerrado:

```sh
# 1. Copiar infraestructura (o dejar que el workflow lo haga; ver §6)
rsync -az infra/ usuario@servidor:$DEPLOY_DIR/infra/

# 2. Configurar (interactivo, valores reales, fuera del repo)
cd $DEPLOY_DIR/infra
cp env.example .env && $EDITOR .env          # dominio, imagen GHCR, claves, modo
cp caddy/sites/buskplu.caddy.example caddy/sites/buskplu.caddy   # solo modo A

# 3. Preflight: valida sin arrancar nada
bash scripts/preflight.sh

# 4. Desplegar: pull + migraciones + API (y Caddy si modo A)
bash scripts/deploy.sh

# 5. Verificar
docker compose ps
docker compose logs --tail 50 api migrate
curl -fsS http://127.0.0.1:${API_LOCAL_PORT:-8080}/healthz
curl -fsS http://127.0.0.1:${API_LOCAL_PORT:-8080}/readyz
curl -I https://$BUSKPLU_DOMAIN               # TLS + cabeceras del TDD §9
```

Las semillas (`RUN_SEEDS=1`, idempotentes: catálogo real de 93 tiendas, S4)
se aplican con las migraciones en el servicio `migrate` de cada despliegue.

## 6. Despliegue continuo (GitHub Actions)

`.github/workflows/deploy.yml`, en cada push a `main` (y `workflow_dispatch`):

1. `npm ci && npm run check` (puerta de calidad).
2. Build de la imagen `infra/Dockerfile.api` y push a GHCR con etiquetas
   `main` (rolling) y `sha-<hash>` (fijas, para rollback).
3. Artefacto `web-dist` (estáticos de la PWA) → rsync al servidor.
4. `scripts/preflight.sh` en el servidor (falla sin tocar servicios).
5. `scripts/deploy.sh` → `docker compose pull && up -d`; migraciones antes de
   la nueva versión porque `api` espera `migrate` completado con éxito.
6. Smoke check de `/healthz` y `/readyz` por loopback.

**Activación**: el job `deploy` solo se ejecuta en `push` a `main` si la
variable de repositorio `DEPLOY_ENABLED` vale `true` (Settings → Variables →
Actions). `workflow_dispatch` (despliegue manual o rollback) siempre puede
lanzarlo. Sin esa variable el workflow queda en verde con el `build` y el
`deploy` omitido.

Secrets requeridos (solo nombres, nunca valores en el repo): `DEPLOY_HOST`,
`DEPLOY_USER`, `DEPLOY_SSH_KEY`, `DEPLOY_PORT` (opcional), `DEPLOY_DIR`.
Usar una clave de despliegue dedicada y restringida (TDD §11). El
environment `production` con revisor requerido es el control humano: el job
`deploy` no arranca sin aprobación.

Nota GHCR: si el paquete es privado, el servidor necesita `docker login
ghcr.io`; con el repo público (S5) se puede hacer público el paquete.

## 7. Rollback (por etiqueta de imagen)

```sh
# En el servidor: ver qué hay corriendo y qué etiquetas existen
docker compose ps
docker images | grep buskplu-api

# Volver a una etiqueta fija publicada por CI (p. ej. sha-abc1234)
bash scripts/deploy.sh sha-abc1234
```

Equivalente desde GitHub: `workflow_dispatch` con
`rollback_image_tag=sha-abc1234`. El script fija
`BUSKPLU_API_IMAGE=<base>:<tag>` solo para esa ejecución; el siguiente
despliegue normal vuelve a la etiqueta rolling (`main`).

**Base de datos**: las migraciones SQL son solo hacia adelante e idempotentes
(`schema_migrations`); re-ejecutar una imagen antigua no deshace migraciones.
Si una migración es incompatible con la versión anterior (lo contrario de lo
esperado), se restaura la copia de seguridad previa al despliegue problemático
(§8) — por eso el backup es parte del checklist del §3.

## 8. Copias de seguridad (T-107)

`pg_dump` cifrado con `age` (TDD §9, §11). Regla de alojamiento de claves:

- Al servidor SOLO la clave PÚBLICA: `AGE_RECIPIENT=age1…` en `infra/.env`.
- La clave PRIVADA (`age.key`) JAMÁS se copia al servidor ni al repo: vive
  en el portátil/USB/gestor de secretos del operador y solo se monta en el
  contenedor durante una restauración (`AGE_IDENTITY_HOST`). Detalle y
  variables: `infra/backup/README.md`.
- `backup.sh` solo usa la pública: generar una copia nunca requiere la
  privada, y rechaza una clave privada pasada como destinatario.

### 8.1 Copia (una orden, desde `infra/`)

```sh
docker compose -f docker-compose.backup.yml run --rm backup
```

Usa `DATABASE_URL` y `AGE_RECIPIENT` de `infra/.env`; escribe ficheros
`<db>-AAAAMMDD-HHMMSS.sql.age` (0600, sello UTC) en `./backups`
(`BACKUP_HOST_DIR` para otra ruta del host) y poda lo anterior a
`RETENTION_DAYS` (30 por defecto). Programación diaria en el HOST
cron/systemd timer — ejemplo y alternativa `docker run` en
`infra/backup/README.md`. Las copias se replican además fuera del servidor
tras cada ejecución.

### 8.2 Restauración

```sh
AGE_IDENTITY_HOST=/ruta/off-server/age.key \
  docker compose -f docker-compose.backup.yml run --rm restore \
  /backups/<db>-AAAAMMDD-HHMMSS.sql.age buskplu_restored
```

Crea la base destino si no existe y restaura en una única transacción.
Comprobar después los recuentos de filas frente al origen (con las
semillas reales: `SELECT count(*) FROM stores` = 93).

### 8.3 Control humano (obligatorio antes del primer uso en producción)

1. Generar el par FUERA del servidor (`age-keygen -o age.key`) y guardar
   la privada con copia fuera del servidor; al servidor solo
   `AGE_RECIPIENT=age1…` en `infra/.env`.
2. Ejecutar el ejercicio completo en entorno limpio:
   `infra/backup/test-restore.sh` debe terminar en `PASS` (origen migrado y
   semillado desde el repo, copia cifrada, restauración en un segundo
   PostgreSQL limpio, recuentos idénticos y `stores = 93`).
3. Confirmar que el directorio de copias solo contiene `.age` (ningún
   plaintext) y que en el repo no aparece ninguna clave privada.
4. Restaurar sobre un nombre que parece producción (`buskplu`, o que
   contenga `prod`/`production`/`live`) se NIEGA sin `FORCE=1`: si algún
   día hay que sobreescribir producción, `FORCE=1` es una decisión
   explícita y consciente del operador, no un parámetro por defecto.

## 9. Exposición, seguridad y operación

- **TLS 1.3 + HSTS + redirección HTTP→HTTPS**: automático por el sitio de
  Caddy (`tls { protocols tls1.3 }`); HSTS `max-age=31536000;
includeSubDomains; preload` (TDD §9).
- **Cabeceras** (TDD §9): CSP estricta sin `unsafe-inline` (los bundles son
  ficheros externos; los componentes usan constructable stylesheets),
  `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `-Server`.
- **robots / sin documentación**: se sirve `robots.txt` con `Disallow: /`
  (herramienta privada para el equipo de reparto). Solo llegan al servidor
  `infra/` y `web-dist`: `docs/`, `odd/`, `legacy/` y el resto del repo nunca
  se copian ni se sirven. El sitio público de GitHub Pages (S5) es un canal
  separado.
- **`/healthz` y `/readyz`** no se exponen por Caddy: solo red docker o
  loopback del host. El monitor de disponibilidad externo (TDD §11) observa
  la URL pública del dominio.
- **Logs**: pino a stdout con rotación del driver `json-file`
  (10 MB × 3, TDD §11).
- **No hay secretos en el repo**: `infra/.env` vive solo en el servidor;
  `env.example` lleva placeholders que fallan si se usan tal cual.

## 10. Multi-dominio y subdominios (T-031 · S3)

Estructura multi-sitio operativa: el `Caddyfile` global solo declara opciones
(ACME opcional) e importa `/etc/caddy/sites/*.caddy`; cada sitio es un
fichero autónomo con el dominio por entorno (`{$VAR}`, nunca hardcodeado).
Regla simple: **un dominio = un fichero en `sites/` + una variable en
`infra/.env`**. Ejemplos incluidos:

| Ejemplo                                          | Qué demuestra                                                 |
| ------------------------------------------------ | ------------------------------------------------------------- |
| `sites/buskplu.caddy.example`                    | sitio principal (PWA + `/api`)                                |
| `sites/buskplu-admin.caddy.example`              | segundo sitio/subdominio servido por el mismo Caddy           |
| `integrations/other-caddy-buskplu.caddy.example` | snippet listo para el Caddy del OTRO proyecto (modo B, §10.4) |

### 10.1 Añadir un dominio o subdominio (modo A)

1. **DNS**: registro A/AAAA del nuevo nombre → IP del servidor
   (`dig +short <dominio>`).
2. **Fichero de sitio**: `cp caddy/sites/buskplu.caddy.example
caddy/sites/<nombre>.caddy` (o el de admin) y adaptar; el dominio va como
   `{$NUEVA_VAR}`.
3. **Variable**: `NUEVA_VAR=<dominio real>` en `infra/.env`.
4. **Validar sin tocar tráfico**:
   ```sh
   docker compose exec caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
   ```
   Si falla, corregir y revalidar: el sitio en producción no se ve afectado
   hasta el paso 5.
5. **Aplicar**:
   - Variable ya presente en el contenedor → recarga sin downtime:
     ```sh
     docker compose exec caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
     ```
   - Variable NUEVA → el `reload` relee el fichero pero las variables viven
     en el entorno del proceso: recrear primero el contenedor
     (`docker compose up -d caddy`; breve ventana, los certificados
     persisten en `caddy-data`).
     Un `{$VAR}` sin definir se expande a vacío y la configuración no compila:
     el fallo es ruidoso, nunca un dominio vacío silencioso.
6. **Verificar**: `curl -I https://<dominio>` (TLS + cabeceras TDD §9).

### 10.2 DNS y ACME

- Cada bloque emite su certificado (HTTP-01/TLS-ALPN) al recargar; el DNS
  debe resolver públicamente ANTES. Errores de emisión:
  `docker compose logs caddy`.
- HTTP-01 necesita el puerto 80 abierto al mundo: otra razón por la que solo
  hay un dueño de 80/443 (§10.3).
- Nombre NO público (p. ej. `admin.lan`): `tls internal` en ese bloque (CA
  local de Caddy); no mezclarlo con dominios públicos en el mismo bloque.
- Wildcard (`*.dominio`): exige DNS-01 y un plugin de proveedor DNS que
  `caddy:2-alpine` no incluye; el patrón soportado es un dominio explícito
  por fichero.
- Cuenta ACME opcional: `ACME_EMAIL` en `infra/.env`.

### 10.3 Convivencia: solo un dueño de 80/443

- Regla: exactamente un proceso publica 80 y 443 en el host. Nuestro Caddy
  solo en modo A (perfil `standalone`); en modo B el dueño es el proxy del
  otro proyecto y nuestro `caddy` ni siquiera se define fuera del perfil.
- Cómo detectar conflictos antes de arrancar:
  ```sh
  ss -ltnp | grep -E ':(80|443)\b'                               # host
  docker ps --format '{{.Names}}\t{{.Ports}}' | grep -E '443->'   # contenedor
  docker network ls && docker network inspect <red-candidata>    # red compartida
  ```
- Forzar el modo A con los puertos ocupados hace fallar
  `docker compose up` con `port is already allocated`: es el fallo buscado
  (§4). Nunca se «liberan» puertos ajenos ni se cambian los nuestros en
  silencio.
- En modo B nunca se arranca un segundo Caddy para BuskPlu: §10.4.

### 10.4 Integración con el Caddy existente del otro proyecto (modo B)

El proxy que YA posee 80/443 sirve BuskPlu (estáticos + `/api`) sin segundo
Caddy, con el snippet
`infra/caddy/integrations/other-caddy-buskplu.caddy.example` (cabeceras
idénticas a TDD §9):

1. **Red compartida**: crearla o reutilizar la del otro proyecto:
   ```sh
   docker network ls
   docker network create buskplu-proxy    # si no existe una compartida
   ```
2. **Nuestra API en la red** (solo `api`; `db` nunca sale de `backend`):
   en `infra/.env`:
   ```
   PROXY_NETWORK=buskplu-proxy
   COMPOSE_FILE=docker-compose.yml:docker-compose.alongside.yml
   # COMPOSE_PROFILES=standalone   ← comentada en modo B
   ```
   `docker compose up -d` arranca solo `db`/`migrate`/`api`. En la red
   compartida la API es `http://buskplu-api:3000` (alias estable definido en
   `docker-compose.alongside.yml`).
3. **El otro Caddy** (en su compose, servicio `caddy`):
   - redes: la suya + `buskplu-proxy` (`external: true`);
   - estáticos: `- /ruta/a/buskplu/infra/web-dist:/srv/buskplu/web:ro`
     (sincronizados por CI a `infra/web-dist`, §1; no se hornean en imagen);
   - entorno: `BUSKPLU_DOMAIN=<dominio real>` (alimenta `{$BUSKPLU_DOMAIN}`).
4. **Importar el snippet**: copiarlo al directorio de sitios del otro Caddy
   (p. ej. `sites/buskplu.caddy` si usa el mismo patrón de import) o pegar
   el bloque en su Caddyfile; validar y recargar EL SUYO:
   ```sh
   docker compose -f <compose-del-otro> exec caddy \
     caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
   docker compose -f <compose-del-otro> exec caddy \
     caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
   ```
5. **Verificar**:
   ```sh
   curl -I https://$BUSKPLU_DOMAIN                    # TLS + cabeceras TDD §9
   curl -fsS https://$BUSKPLU_DOMAIN/api/v1/stores    # /api → nuestra API
   docker inspect -f '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' <id-api>
   ```
6. **Qué queda interno**: `api:3000` solo dentro de docker (host:
   `127.0.0.1:API_LOCAL_PORT`); `db` sin puertos; `/healthz` y `/readyz`
   sin exponer por proxy.
7. **Alternativa por loopback** (sin red compartida, §4): el otro Caddy
   proxifica a `http://127.0.0.1:API_LOCAL_PORT` (cambiar el upstream del
   bloque); aislamiento máximo, un salto más.

### 10.5 Rollback (multi-dominio y modo B)

- **Quitar un dominio**: borrar `sites/<nombre>.caddy` y recargar (§10.1.5);
  el certificado permanece en `caddy-data` hasta caducar, sin impacto.
  Volver = restaurar el fichero desde el `.example` y recargar.
- **Dejar el modo B** (el otro proxy deja de servir BuskPlu), en orden:
  1. quitar el bloque importado del Caddy del otro proyecto y recargarlo;
  2. `docker compose down` en `infra/` (solo nuestros servicios; la red
     externa no se toca);
  3. decidir el modo en `infra/.env` (comentar `COMPOSE_FILE` y restaurar
     `COMPOSE_PROFILES=standalone` para el modo A) y `docker compose up -d`.
- **Volver a una imagen anterior**: §7 (etiqueta `sha-<hash>`); las
  migraciones son solo hacia adelante (§7).
