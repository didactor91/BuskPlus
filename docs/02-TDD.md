# TDD-001 · Diseño técnico de BuskPlu Web

Estado: Borrador · Depende de RFC-001 · Idioma: español, identificadores en inglés.

## 1. Alcance

Describe cómo se construye lo definido en el RFC. Cuando un detalle de comportamiento de carga o parser no esté aquí, manda `03-DOMAIN-PLANNER-SPEC.md`.

## 2. Arquitectura

```
buskplu/
├─ apps/
│  ├─ web/            PWA: Web Components + router + IndexedDB (Vite)
│  └─ api/            Fastify + zod + postgres.js (Node 22)
├─ packages/
│  ├─ domain/         parser, tipos, planificador (puro, sin DOM ni IO)
│  └─ schema/         zod: contratos web ↔ api, tipos inferidos
├─ infra/             docker-compose.yml, Caddyfile, scripts de backup
├─ docs/  tasks/  reports/  legacy/
└─ AGENTS.md
```

Dependencias permitidas: `web → domain, schema` · `api → domain, schema` · `domain → (nada)` · `schema → zod`.

## 3. packages/domain

API pública (todo síncrono y puro):

- `parseTrip(text, catalog) → { stops, ignored }`
- `docksFor(types) → Dock[]` y `expandTypes(types)` (T y F se expanden a base)
- `distance(facility, order, opts) → meters`
- `planLoad(input) → PlanResult` (ver spec §4 y §6)
- `simulateDelivery(columns, stops) → { moves, steps }`
  La instalación se pasa como dato (`Facility`), no como constante.

## 4. packages/schema

Un archivo por agregado: `store`, `facility`, `trip`, `plan`, `user`, `refuel`, `error`. Cada uno exporta el esquema zod y el tipo inferido. La API valida con ellos y el front los reutiliza. Los errores siguen `application/problem+json` (RFC 9457).

## 5. Frontend

### 5.1 Base

- `BaseElement` (≤150 líneas): extiende `HTMLElement`, reflexiona atributos observados, programa `render()` con `queueMicrotask`, limpia listeners en `disconnectedCallback`. Plantillas con `<template>` y actualizaciones por nodos, sin innerHTML con datos sin escapar.
- Estado: `createStore<T>()` mínimo (get, set, subscribe, selectores) con persistencia en IndexedDB mediante un adaptador. Sin estado global implícito: los componentes reciben datos por propiedades.
- Router: History API, rutas declarativas, carga perezosa por ruta, foco gestionado al navegar.
- Estilos: variables CSS (tokens de v11: `--bg`, `--surface`, `--text`, `--muted`, `--accent`…), modo claro/oscuro, `:focus-visible` visible, `prefers-reduced-motion`.

### 5.2 Catálogo de componentes

| Etiqueta                          | Responsabilidad                                | Entradas              | Eventos                  |
| --------------------------------- | ---------------------------------------------- | --------------------- | ------------------------ |
| `bp-app`                          | Shell, pestañas, outlet del router             | —                     | —                        |
| `bp-tabs`                         | Pestañas accesibles (flechas, Inicio/Fin)      | `items`, `value`      | `change`                 |
| `bp-store-list` / `bp-store-card` | Buscador y tarjeta (llamar, mapa, "Más datos") | `store`               | `add`, `copy`            |
| `bp-trip-switcher`                | Chips de viaje                                 | `trips`, `active`     | `select`                 |
| `bp-trip-editor`                  | Mi Ruta: paradas, tipos, carros, hecha         | `trip`                | `change`, `done`         |
| `bp-type-picker`                  | Tipos S V C P RC                               | `value`               | `change`                 |
| `bp-cart-stepper`                 | Contador de carros (≥44 px)                    | `value`, `min`, `max` | `change`                 |
| `bp-plan-week`                    | Plantillas por día y turno                     | `plan`                | `load`, `save`           |
| `bp-library`                      | Guardadas: guardar, exportar, importar         | —                     | `import`, `export`       |
| `bp-load-planner`                 | Carga: opciones, tabla, resultado              | `trip`, `facility`    | `change`                 |
| `bp-truck-view`                   | Camión desde arriba, SVG con `role="img"`      | `columns`             | —                        |
| `bp-dock-map`                     | Plano de la plataforma                         | `facility`, `order`   | —                        |
| `bp-wizard`                       | Flujo multipaso (publicar viaje)               | `steps`               | `next`, `finish`         |
| `bp-data-table`                   | Admin: filtros, orden, paginación              | `columns`, `rows`     | `sort`, `filter`, `edit` |
| `bp-select-search`                | Selector buscable                              | `options`, `value`    | `change`                 |
| `bp-dialog`, `bp-toast`           | Diálogo modal y avisos (`aria-live`)           | —                     | `close`                  |

### 5.3 Offline y PWA

Service worker (Workbox o propio, ver ADR-006): precache del shell, `stale-while-revalidate` para `/api/v1/stores` y `/facilities`, `network-first` con caída a caché para el resto. IndexedDB: stores `trips`, `plans`, `settings`, `outbox`. Cada mutación lleva un UUIDv7 como clave de idempotencia y se reintenta con retroceso exponencial.

### 5.4 Presupuestos

JS inicial ≤ 70 kB gzip; cada ruta perezosa ≤ 30 kB; Lighthouse ≥ 95 en rendimiento, accesibilidad y mejores prácticas.

## 6. Backend

Capas: `routes` (HTTP y validación) → `services` (reglas) → `repos` (SQL). Configuración validada con zod al arrancar. Logging estructurado con pino y `request_id`. Limitación de peticiones en `/auth/*` y escrituras. `AppError` con código estable; un manejador único devuelve `problem+json`. Migraciones SQL numeradas ejecutadas al desplegar.

## 7. Base de datos (PostgreSQL 16)

```sql
CREATE TYPE role AS ENUM ('admin','employee','driver');
CREATE TYPE trip_kind AS ENUM ('ruta','neveras','carros');
CREATE TYPE trip_status AS ENUM ('open','closed');

CREATE TABLE clients (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL UNIQUE, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE trucks  (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), plate text NOT NULL UNIQUE, alias text, active boolean NOT NULL DEFAULT true);
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), role role NOT NULL, name text NOT NULL,
  email_enc bytea NOT NULL, email_bidx bytea NOT NULL UNIQUE,   -- cifrado + índice ciego
  phone_enc bytea, dni_enc bytea, password_hash text NOT NULL,
  default_truck_id uuid REFERENCES trucks, default_client_id uuid REFERENCES clients,
  active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE user_clients (user_id uuid REFERENCES users ON DELETE CASCADE, client_id uuid REFERENCES clients, PRIMARY KEY (user_id, client_id));
CREATE TABLE sessions (token_hash bytea PRIMARY KEY, user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE, expires_at timestamptz NOT NULL, user_agent text, created_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE facilities (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_id uuid NOT NULL REFERENCES clients, name text NOT NULL, entry_pos int NOT NULL);
CREATE TABLE docks (facility_id uuid REFERENCES facilities ON DELETE CASCADE, code char(1) NOT NULL, name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('dry','fresh','unload','office')), pos int NOT NULL, PRIMARY KEY (facility_id, code));
CREATE TABLE stores (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_id uuid NOT NULL REFERENCES clients, shop_code text NOT NULL,
  name text NOT NULL, address text, city text, lat double precision, lng double precision, phone text, opening text,
  has_wifi boolean NOT NULL DEFAULT false, active boolean NOT NULL DEFAULT true, UNIQUE (client_id, shop_code));

CREATE TABLE plan_templates (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_id uuid NOT NULL REFERENCES clients, truck_id uuid REFERENCES trucks, name text NOT NULL, route_no int);
CREATE TABLE plan_trips (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), template_id uuid NOT NULL REFERENCES plan_templates ON DELETE CASCADE,
  weekday smallint NOT NULL CHECK (weekday BETWEEN 1 AND 6), shift char(1) NOT NULL CHECK (shift IN ('M','T')),
  position smallint NOT NULL, kind trip_kind NOT NULL DEFAULT 'ruta', load_label text);
CREATE TABLE plan_stops (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), plan_trip_id uuid NOT NULL REFERENCES plan_trips ON DELETE CASCADE,
  position smallint NOT NULL, store_id uuid NOT NULL REFERENCES stores, types text[] NOT NULL DEFAULT '{}');

CREATE TABLE trips (id uuid PRIMARY KEY,                            -- generado por el cliente (UUIDv7)
  client_id uuid NOT NULL REFERENCES clients, driver_id uuid NOT NULL REFERENCES users, truck_id uuid NOT NULL REFERENCES trucks,
  trip_date date NOT NULL, shift char(1) CHECK (shift IN ('M','T')), kind trip_kind NOT NULL DEFAULT 'ruta', load_label text,
  status trip_status NOT NULL DEFAULT 'open', km_start int NOT NULL, km_end int,
  opened_at timestamptz NOT NULL DEFAULT now(), closed_at timestamptz, version int NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (km_end IS NULL OR km_end >= km_start), CHECK ((status = 'closed') = (km_end IS NOT NULL)));
CREATE UNIQUE INDEX one_open_trip_per_driver ON trips (driver_id) WHERE status = 'open';
CREATE TABLE trip_stops (id uuid PRIMARY KEY, trip_id uuid NOT NULL REFERENCES trips ON DELETE CASCADE, position smallint NOT NULL,
  store_id uuid NOT NULL REFERENCES stores, types text[] NOT NULL DEFAULT '{}', carts smallint NOT NULL DEFAULT 0,
  done boolean NOT NULL DEFAULT false, note_enc bytea);
CREATE TABLE trip_stop_docks (trip_stop_id uuid REFERENCES trip_stops ON DELETE CASCADE, dock char(1) NOT NULL, carts smallint NOT NULL CHECK (carts >= 0), PRIMARY KEY (trip_stop_id, dock));
CREATE TABLE refuels (id uuid PRIMARY KEY, driver_id uuid NOT NULL REFERENCES users, truck_id uuid NOT NULL REFERENCES trucks,
  refuel_date date NOT NULL, km int NOT NULL, liters numeric(7,2) NOT NULL CHECK (liters > 0));
CREATE TABLE audit_log (id bigserial PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(), actor_id uuid, action text NOT NULL, entity text NOT NULL, entity_id text, diff jsonb);
```

Índices: `trips (driver_id, trip_date)`, `trip_stops (trip_id, position)`, `stores (client_id, lower(name))`, `refuels (truck_id, refuel_date)`. Un viaje cerrado es inmutable (trigger o comprobación en servicio, con test).

## 8. API REST `/api/v1`

JSON, `problem+json` en errores, ETag en lecturas de catálogo.

| Método y ruta                                                                                                                                       | Rol                     | Descripción                               |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- | ----------------------------------------- |
| `POST /auth/login`, `POST /auth/logout`, `GET /me`                                                                                                  | todos                   | Sesión por cookie                         |
| `GET /stores`, `GET /facilities/:id`                                                                                                                | autenticado             | Catálogos (ETag, caché)                   |
| `POST/PATCH/DELETE /stores`, `/facilities`, `/trucks`, `/clients`, `/users`                                                                         | admin                   | CRUD                                      |
| `GET/POST/PATCH /plan-templates`                                                                                                                    | admin, employee         | Plantillas semanales                      |
| `POST /trips` · `PATCH /trips/:id` · `POST /trips/:id/close`                                                                                        | driver                  | Abrir, editar, cerrar con km finales      |
| `GET /trips?from&to&driver`                                                                                                                         | driver (propios), admin | Consulta                                  |
| `POST /refuels`, `GET /refuels`                                                                                                                     | driver, admin           | Repostajes                                |
| `POST /sync`                                                                                                                                        | driver                  | Lote idempotente de mutaciones del outbox |
| Autorización por rol y por propiedad del recurso (un conductor solo ve y edita lo suyo). Todas las escrituras relevantes dejan fila en `audit_log`. |

## 9. Seguridad y cifrado

- Transporte: TLS 1.3 (Caddy), HSTS, redirección a HTTPS.
- Contraseñas: argon2id. Sesión: token aleatorio de 32 bytes, solo se guarda su hash; cookie `HttpOnly; Secure; SameSite=Lax`; CSRF con cabecera personalizada más comprobación de origen.
- Cifrado de campos (`email`, `phone`, `dni`, `note`): AES-256-GCM, nonce aleatorio de 12 bytes, AAD = `tabla.columna.id`. Formato guardado: `[versión 1 B][keyId 1 B][nonce 12 B][ciphertext‖tag]`. Claves en `APP_ENC_KEYS` (`id:base64`), nunca en el repo ni en la BD; las escrituras usan la más reciente, la lectura acepta las anteriores. Rotación: tarea de re-cifrado por lotes y retirada de la clave vieja al terminar.
- Búsqueda por valor cifrado: índice ciego `HMAC-SHA256(valor normalizado, APP_BIDX_KEY)` solo para coincidencia exacta (login por email).
- Copias: `pg_dump` cifrado con `age`; la clave privada fuera del servidor; prueba de restauración trimestral.
- Exportación del cliente: archivo JSON con cifrado opcional (WebCrypto: PBKDF2-SHA256 ≥ 600 000 iteraciones + AES-GCM, sal y nonce en la cabecera).
- Cabeceras: CSP estricta sin `unsafe-inline`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`. Limitación de intentos de login.
- Datos personales de conductores: minimizar, definir retención, permitir exportar y borrar (revisión RGPD en F3; no es asesoramiento legal).

## 10. Estrategia de pruebas

| Nivel                                                                                                     | Herramienta                                            | Alcance                                                                                           | Umbral          |
| --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------- | --------------- |
| Unitarias de dominio                                                                                      | Vitest + fast-check                                    | parser, distancias, planificador (tests dorados y propiedades)                                    | ≥ 90 %          |
| Componentes                                                                                               | Vitest + happy-dom o Playwright CT                     | eventos, accesibilidad por teclado, estados vacíos                                                | cada componente |
| API integración                                                                                           | Vitest + PostgreSQL real (Testcontainers)              | rutas, permisos, cifrado, migraciones                                                             | ≥ 80 %          |
| E2E                                                                                                       | Playwright (viewport 390×844, WebKit y Chromium) + axe | flujos críticos: buscar y llamar, crear viaje, cargar el día, Carga, exportar e importar, offline | todos verdes    |
| Rendimiento                                                                                               | Lighthouse CI                                          | presupuestos de §5.4                                                                              | ≥ 95            |
| Flujo TDD: el worker escribe primero los tests rojos de los criterios de aceptación y después implementa. |

## 11. Despliegue y operación

- `infra/docker-compose.yml`: `caddy` (80/443, estáticos de `apps/web/dist`, proxy `/api`), `api`, `db` (volumen persistente). Secretos por variables de entorno desde un fichero fuera del repo.
- CI (GitHub Actions): `check` en cada PR; en `main`, construir imágenes, subirlas y desplegar con `docker compose pull && up -d` por SSH con clave de despliegue restringida; migraciones antes de arrancar la nueva versión; reversión por etiqueta de imagen.
- Operación: `/healthz` y `/readyz`, monitor de disponibilidad externo, logs rotados, copias diarias cifradas con retención 30 días.

## 12. Migración desde BuskPlu v11

La v11 guarda la ruta, plantillas del plan y los carros de Carga en `localStorage` (constantes `STORE_KEY` y `buskplusLoad` del HTML) y exporta copias `buskplu-copia-AAAA-MM-DD.json`. La F1 incluye un importador que lee ese JSON, lo valida con `packages/schema` y lo guarda en IndexedDB. El listado de tiendas se extrae una vez del bloque `application/json#data` del HTML para sembrar `stores`.

## 13. ADRs previstos

ADR-001 monorepo con npm workspaces · ADR-002 Web Components nativos frente a Lit · ADR-003 PostgreSQL frente a SQLite · ADR-004 sesiones frente a JWT · ADR-005 cifrado de campos e índice ciego · ADR-006 service worker propio o Workbox · ADR-007 sincronización y resolución de conflictos (último escritor por campo con `version`; un viaje cerrado no se modifica).
