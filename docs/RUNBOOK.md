# RUNBOOK · BuskPlu en servidor propio (T-030 · S1, S3)

Despliegue reproducible de BuskPlu (PWA + API + PostgreSQL) sobre Docker
Compose con Caddy, diseñado para convivir con **otro proyecto** en el mismo
servidor (S3). Este runbook es el procedimiento de operación; el código de
infraestructura vive en `infra/`.

Referencias: RFC §5.1 (arquitectura), TDD §5.4 (presupuestos), §8 (API), §9
(TLS 1.3, HSTS, cabeceras, cifrado), §11 (despliegue y operación).

## 1. Piezas

| Pieza | Fichero | Rol |
|---|---|---|
| Compose | `infra/docker-compose.yml` | `db` (postgres:16, volumen persistente `buskplu_db-data`), `migrate` (one-shot), `api`, `caddy` (perfil `standalone`) |
| Override modo B | `infra/docker-compose.alongside.yml` | añade la API a la red del proxy existente; nuestro Caddy no arranca |
| Imagen API | `infra/Dockerfile.api` | multi-stage: build tsup del monorepo, runtime node 22 slim, usuario no root |
| CLI migraciones | `infra/api/migrate-cli.ts` | ejecuta migraciones y semillas idempotentes antes de arrancar la API |
| Caddy | `infra/caddy/Caddyfile` + `infra/caddy/sites/*.caddy` | TLS automático, estáticos, proxy `/api`, cabeceras (TDD §9) |
| Despliegue CI | `.github/workflows/deploy.yml` | build + push GHCR + SSH (`pull && up -d`), rollback por etiqueta |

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

| | Modo A · standalone | Modo B · alongside |
|---|---|---|
| Quién posee 80/443 | nuestro Caddy | el proxy del otro proyecto |
| Arranque | `docker compose up -d` con `COMPOSE_PROFILES=standalone` en `.env` | `docker compose up -d` con `COMPOSE_FILE=docker-compose.yml:docker-compose.alongside.yml` y `PROXY_NETWORK=<red>` en `.env` |
| Caddy propio | arranca (perfil `standalone`) | **no arranca** (el perfil está desactivado) |
| La API es alcanzable | internamente: `api:3000`; host: `127.0.0.1:API_LOCAL_PORT` | por el proxy del otro proyecto: `http://api:3000` (red compartida) o `http://127.0.0.1:API_LOCAL_PORT` |

- **Conflicto de puertos nunca silencioso**: si otro proyecto ya usa 80/443 y
  se fuerza el modo A, `docker compose up` falla con
  `port is already allocated`. Ese fallo es el buscado; no se cambian puertos
  por debajo para «que entre»: se elige el modo. (En la máquina de desarrollo
  actual, p. ej., otro stack con Caddy ya publica 80/443: ahí el modo correcto
  es el B, o no publicar nada.)
- **Modo B, dos formas de alcanzar la API** desde el proxy del otro proyecto:
  1. *Red compartida* (recomendada): `PROXY_NETWORK` con el nombre de la red
     del otro proxy (`docker network ls`) y `docker network inspect` para
     confirmar. Nuestro contenedor `api` se une a esa red y el otro Caddy la
     proxifica a `http://api:3000` con el `Host` del dominio. Como el proxy
     ajeno es quien termina TLS y añade cabeceras, T-031 define el bloque de
     sitio equivalente con las mismas cabeceras del §9.
  2. *Loopback del host*: sin red compartida, el otro Caddy proxifica a
     `http://127.0.0.1:API_LOCAL_PORT`. Aislamiento máximo, un salto más.
- T-031 (multi-dominio/subdominio) se construye sobre la estructura §10 sin
  tocar el compose.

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

1. `npm run check` (puerta de calidad).
2. Build de la imagen `infra/Dockerfile.api` y push a GHCR con etiquetas
   `main` (rolling) y `sha-<hash>` (fijas, para rollback).
3. Artefacto `web-dist` (estáticos de la PWA) → rsync al servidor.
4. `scripts/preflight.sh` en el servidor (falla sin tocar servicios).
5. `scripts/deploy.sh` → `docker compose pull && up -d`; migraciones antes de
   la nueva versión porque `api` espera `migrate` completado con éxito.
6. Smoke check de `/healthz` y `/readyz` por loopback.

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

T-107 automatiza `pg_dump` cifrado con `age` (clave privada fuera del
servidor) con retención de 30 días y prueba de restauración trimestral
(TDD §9, §11). Hasta entonces, copia manual mínima:

```sh
docker compose exec -T db pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB" \
  | age -r "$AGE_PUBLIC_KEY" > "backup-$(date +%F).sql.age"
```

Guardado fuera del servidor; la restauración se prueba antes de contar con ella.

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

## 10. Multi-dominio y preparación para T-031

`Caddyfile` global solo declara opciones (ACME opcional) e importa
`/etc/caddy/sites/*.caddy`. Cada sitio es un fichero autónomo con dominio por
entorno (`{$BUSKPLU_DOMAIN}`), así que:

- añadir un subdominio = añadir `sites/<algo>.caddy` con su `{$VAR}` y la
  variable en `infra/.env`;
- dar servicio a otro proyecto del mismo servidor (o al revés) = otro fichero
  de sitio, sin tocar el nuestro;
- T-031 formaliza el reparto multi-sitio (detalles de compartición) sobre
  esta estructura sin cambiar el compose ni el Caddyfile global.
