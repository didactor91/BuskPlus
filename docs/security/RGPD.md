# RGPD · Procedimiento de privacidad de BuskPlu (T-240 · S2)

Estado: propuesta operativa · Fecha: 2026-12-16 · Aplica a la plataforma
BuskPlu (`apps/api` + PostgreSQL 16) tal como está implementada en la rama
`feat/buskplu-platform`.

> **Aviso importante — esto NO es asesoramiento legal.** Este documento es
> ingeniería: describe qué datos se tratan y procedimientos técnicos
> reproducibles. La responsabilidad del cumplimiento RGPD (bases de
> tratamiento, plazos legales, registro de actividades, notificaciones a la
> AEPD) es del responsable del tratamiento (el cliente/operador). Revisar
> este documento con un profesional antes de tratar datos reales, como pide
> RFC §4.2 y TDD §9.

---

## 1. Inventario de datos personales tratados

Fuente de verdad del esquema: `apps/api/migrations/0001_initial_schema.sql`.

| #   | Categoría                             | Campos / tablas                                                                                                                                                           | ¿Cifrado?                                                                                   | Finalidad y notas                                                                                                                                                                                   |
| --- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Identificación y contacto del usuario | `users.name` (texto claro), `users.email_enc` / `email_bidx`, `users.phone_enc`, `users.dni_enc` (AES-256-GCM, `apps/api/src/crypto/field-cipher.ts:89-103`)              | Email/teléfono/DNI cifrados en reposo; **nombre en claro**                                  | Gestión de cuentas y acceso (login por índice ciego del email, `apps/api/src/crypto/blind-index.ts:10-19`)                                                                                          |
| 2   | Credenciales                          | `users.password_hash` (argon2id, `apps/api/src/auth/password.ts:13-25`)                                                                                                   | Hash (no reversible)                                                                        | Autenticación                                                                                                                                                                                       |
| 3   | Preferencias y vínculos               | `users.default_truck_id`, `default_client_id`; `user_clients`                                                                                                             | No (ids sin valor personal directo)                                                         | Operativa de la app                                                                                                                                                                                 |
| 4   | Sesiones                              | `sessions.token_hash` (SHA-256 del token, nunca el token), `user_agent`, `expires_at`, `created_at`                                                                       | Token irreversiblemente hasheado; `user_agent` en claro                                     | Seguridad; el user_agent es metadato personal                                                                                                                                                       |
| 5   | Actividad operativa del conductor     | `trips` (fechas, turnos, km, camión), `trip_stops` (tiendas, tipos, carros, hecho), `trip_stop_docks`, `note_enc` (nota de parada cifrada), `refuels` (fecha, km, litros) | Solo `note_enc`; el resto en claro pero ligado por `driver_id` (pseudonimizado, no anónimo) | Funcionalidad principal (Mi Ruta, Carga, repostajes)                                                                                                                                                |
| 6   | Registro de auditoría                 | `audit_log.actor_id` (uuid del usuario), `action`, `entity_id`, `diff` (JSONB)                                                                                            | En claro                                                                                    | Trazabilidad de escrituras; `diff` puede contener `name` en claro en `user.created` (`apps/api/src/admin/routes.ts:233-241`) y `user_agent` en `auth.login` (`apps/api/src/auth/routes.ts:165-171`) |
| 7   | Catálogo con contactos de terceros    | `stores.phone`, `stores.address`, `stores.city`; `clients.name`                                                                                                           | No                                                                                          | Catálogo servido a los conductores (datos de contacto de tiendas: datos personales de empleados del cliente)                                                                                        |
| 8   | Copias de seguridad                   | Todo lo anterior, dentro de `*.sql.age`                                                                                                                                   | Cifrado en tránsito/reposo con `age` (`infra/backup/backup.sh`)                             | Contingencia; retención 30 días local                                                                                                                                                               |
| 9   | Datos en el dispositivo del conductor | IndexedDB (viajes, planes, outbox)                                                                                                                                        | No cifrado por la app                                                                       | La app es PWA; el dato local es del dispositivo del trabajador                                                                                                                                      |

**Minimización (estado real):** se cifra lo que TDD §9 exige (email, teléfono,
DNI, nota). Quedan en claro y son personales: `users.name`,
`sessions.user_agent`, `audit_log.diff` (name/user_agent), km/fechas/rutas
asociadas a `driver_id`, y los contactos de tiendas. Recomendaciones de
minimización adicional: AUDIT §6.9.

## 2. Retención propuesta (por categoría)

Propuesta de partida para que el responsable la confirme; los valores son
decisiones de negocio, no requisitos técnicos.

| Categoría                                                   | Retención propuesta                                                                                                                      | Justificación                                                            | Cómo se aplica hoy                                                                                                                                                                                                                           |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sesiones (`sessions`)                                       | Caducidad técnica 30 días (TTL, `apps/api/src/auth/routes.ts:36`); proponer reducirla a 7–14 días. Purga diaria de filas caducadas       | Riesgo de suplantación decrece con la vida de la sesión                  | Limpieza oportunista solo en login (`apps/api/src/auth/sessions.ts:30`); **no hay job** → recomendación P1.2 de AUDIT                                                                                                                        |
| Viajes y paradas (`trips`, `trip_stops`, `trip_stop_docks`) | 24 meses desde el cierre                                                                                                                 | Histórico operativo útil (km, incidencias); después, borrar o anonimizar | No hay purga automática                                                                                                                                                                                                                      |
| Repostajes (`refuels`)                                      | 24 meses (o el plazo contable que fije el responsable)                                                                                   | Gestión de flota                                                         | No hay purga automática                                                                                                                                                                                                                      |
| Notas de parada (`trip_stops.note_enc`)                     | Vida del viaje (se borran con el viaje)                                                                                                  | Contenido efímero de operación                                           | Cascada FK con `trips`                                                                                                                                                                                                                       |
| Auditoría (`audit_log`)                                     | 12 meses, luego purga/anonimización                                                                                                      | Trazabilidad de seguridad                                                | **OJO**: el libro de idempotencia de `/sync` vive aquí (`apps/api/src/sync/routes.ts:76-80`): una purga agresiva rompería los reintentos del outbox. Purgar solo filas antiguas y, a medio plazo, mover el ledger a tabla propia (AUDIT R-1) |
| Usuarios inactivos (`users`)                                | Eliminación a los 12 meses de inactividad (o al terminar la relación laboral) + 30 días de gracia                                        | Mínimización                                                             | No hay job; borrado manual (§5)                                                                                                                                                                                                              |
| Copias de seguridad                                         | 30 días local (`RETENTION_DAYS`, `infra/env.example`); externa según decisión del operador (mínimo recomendado: 30 días + mensual 1 año) | Contingencia                                                             | `backup.sh` poda local automáticamente                                                                                                                                                                                                       |
| Datos locales del dispositivo                               | Vida del dato en el navegador; borrar al desinstalar/cerrar cuenta                                                                       | Es del trabajador                                                        | No gestionado por la plataforma (documentarlo en la ECE)                                                                                                                                                                                     |

## 3. Derecho de acceso: procedimiento de EXPORTACIÓN

Objetivo: entregar a la persona interesada un archivo JSON legible con todos
sus datos, con los campos cifrados descifrados. Todo se ejecuta en el
servidor, sin exponer claves por la red. **No requiere cambios de código**:
usa `psql` + un script `node` efímero que implementa el formato de
`apps/api/src/crypto/field-cipher.ts` (`[versión 1 B][keyId 1 B][nonce 12 B][ciphertext‖tag]`, AAD `tabla.columna.id`).

**Punto de control humano (paso 0):** verificar la identidad del solicitante
fuera del sistema (llamada/confirmación al número o email ya conocido) y
registrar la solicitud (fecha, solicitante, alcance, entrega). Solo el
operador con acceso a `infra/.env` ejecuta lo siguiente.

### Paso 1 · Extraer los datos crudos a JSON (con `psql`)

En el servidor, dentro del entorno del contenedor de BD (o con un `psql`
con `DATABASE_URL`):

```sh
docker compose exec db psql -U buskplu -d buskplu -At -c "
SELECT json_build_object(
  'user', (SELECT row_to_json(u) FROM (
      SELECT id, role, name, created_at, active,
             encode(email_enc,'hex') AS email_enc_hex,
             encode(phone_enc,'hex') AS phone_enc_hex,
             encode(dni_enc,'hex')   AS dni_enc_hex
      FROM users WHERE id = 'UUID-DEL-USUARIO') u),
  'clients', (SELECT coalesce(json_agg(row_to_json(t)),'[]'::json) FROM (
      SELECT c.id, c.name FROM user_clients uc JOIN clients c ON c.id = uc.client_id
      WHERE uc.user_id = 'UUID-DEL-USUARIO') t),
  'trips', (SELECT coalesce(json_agg(trip_row),'[]'::json) FROM (
      SELECT tr.id, tr.trip_date, tr.shift, tr.kind, tr.status,
             tr.km_start, tr.km_end, tr.opened_at, tr.closed_at, tr.version,
             (SELECT coalesce(json_agg(stop_row),'[]'::json) FROM (
                SELECT s.id, s.position, s.store_id, s.types, s.carts, s.done,
                       encode(s.note_enc,'hex') AS note_enc_hex
                FROM trip_stops s WHERE s.trip_id = tr.id ORDER BY s.position) stop_row)
        AS stops
      FROM trips tr WHERE tr.driver_id = 'UUID-DEL-USUARIO') trip_row),
  'refuels', (SELECT coalesce(json_agg(row_to_json(r)),'[]'::json) FROM (
      SELECT id, truck_id, refuel_date, km, liters
      FROM refuels WHERE driver_id = 'UUID-DEL-USUARIO') r),
  'sessions', (SELECT coalesce(json_agg(row_to_json(s)),'[]'::json) FROM (
      SELECT created_at, expires_at, user_agent
      FROM sessions WHERE user_id = 'UUID-DEL-USUARIO') s)
);" > /tmp/buskplu-export-raw.json
```

(Sustituir `UUID-DEL-USUARIO` por el identificador real, obtenido del panel
admin o de `WHERE email_bidx = …`.) Nota: si una columna cifrada es `NULL`, el
JSON la trae como `null` y el script del paso 2 lo tolera.

### Paso 2 · Descifrar los campos cifrados (script `node` efímero)

Crear `/tmp/buskplu-export-decrypt.mjs` (fuera del repo, se borra al acabar):

```js
// Descifra los campos AES-256-GCM de BuskPlu con el formato de
// apps/api/src/crypto/field-cipher.ts (TDD §9). Requiere APP_ENC_KEYS del .env.
import { createDecipheriv } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const [, , inFile, outFile] = process.argv;
if (!inFile || !outFile) {
  console.error('uso: node decrypt.mjs in.json out.json');
  process.exit(1);
}

// "id:base64" separados por coma → pares [idByte, keyBuffer]
const keyset = process.env.APP_ENC_KEYS.split(',').map((part) => {
  const sep = part.indexOf(':');
  return [Number(part.slice(0, sep)), Buffer.from(part.slice(sep + 1), 'base64')];
});
if (keyset.some(([id, k]) => !Number.isInteger(id) || k.length !== 32)) {
  console.error('APP_ENC_KEYS inválida');
  process.exit(1);
}

const data = JSON.parse(readFileSync(inFile, 'utf8'));
const hexOrNull = (v) => (v && v !== 'null' ? Buffer.from(v, 'hex') : null);

function decrypt(ref, stored) {
  if (stored === null) return null;
  const buf = stored;
  const key = keyset.find(([id]) => id === buf.readUInt8(1));
  if (!key) throw new Error(`clave ${buf.readUInt8(1)} no configurada (${ref})`);
  const nonce = buf.subarray(2, 14);
  const tail = buf.subarray(14);
  const tag = tail.subarray(tail.length - 16);
  const ct = tail.subarray(0, tail.length - 16);
  const d = createDecipheriv('aes-256-gcm', key[1], nonce);
  d.setAAD(Buffer.from(ref, 'utf8')); // AAD = "tabla.columna.id"
  d.setAuthTag(tag);
  return Buffer.concat([d.update(ct), d.final()]).toString('utf8');
}

const user = data.user;
const uid = user.id;
user.email = decrypt(`users.email_enc.${uid}`, hexOrNull(user.email_enc_hex));
user.phone = decrypt(`users.phone_enc.${uid}`, hexOrNull(user.phone_enc_hex));
user.dni = decrypt(`users.dni_enc.${uid}`, hexOrNull(user.dni_enc_hex));
delete user.email_enc_hex;
delete user.phone_enc_hex;
delete user.dni_enc_hex;

for (const trip of data.trips) {
  for (const stop of trip.stops) {
    stop.note = decrypt(`trip_stops.note_enc.${stop.id}`, hexOrNull(stop.note_enc_hex));
    delete stop.note_enc_hex;
  }
}

writeFileSync(outFile, JSON.stringify(data, null, 2), { mode: 0o600 });
console.log(`export descifrado escrito en ${outFile}`);
```

Ejecutarlo **con las claves solo en el entorno del proceso**, nunca como
argumento (los argumentos son visibles en `ps`):

```sh
set -a; . ./infra/.env; set +a   # exporta APP_ENC_KEYS al entorno de este shell
node /tmp/buskplu-export-decrypt.mjs /tmp/buskplu-export-raw.json /tmp/buskplu-export.json
```

### Paso 3 · Verificar, entregar y limpiar

1. Verificación humana: abrir el JSON y comprobar que `user.email` es
   legible (prueba de que las claves y el AAD son correctos) y que las
   categorías esperadas están presentes.
2. Entrega: por un canal cifrado acordado con la persona (p. ej. adjunto
   cifrado o enlace con caducidad). El fichero contiene PII en claro.
3. Limpieza obligatoria: `shred -u /tmp/buskplu-export-raw.json /tmp/buskplu-export-decrypt.mjs`
   (o `rm -P` si no hay `shred`) y confirmar que no queda copia en `/tmp`.
   Registrar la entrega (fecha, qué se entregó) en el registro de
   solicitudes del responsable.

**Salida esperada del bundle:** `{ user (con email/phone/dni en claro),
clients, trips[con stops y notes descifradas], refuels, sessions }`.

## 4. Derecho de supresión: procedimiento de BORRADO/ELIMINACIÓN

Advertencia previa (leer antes de ejecutar):

- **Las copias de seguridad no se reescriben**: el dato borrado seguirá en
  los `.age` hasta que la retención (30 días) lo pode. Esto es lo normal y
  debe comunicarse a la persona interesada (supresión "tan pronto como sea
  posible", con el plazo de las copias documentado). Alternativa extrema
  (restaurar y purgar cada copia) solo si el caso lo exige: decisión humana.
- **PostgreSQL no devuelve el espacio ni borra restos físicos al instante**
  (WAL, autovacuum pendiente): la eliminación lógica es lo estándar; un
  `VACUUM FULL` posterior compacta pero bloquea tablas — decisión del
  operador en ventana de mantenimiento.
- **`audit_log` conserva huella**: sus filas no tienen FK con `users`
  (`0001_initial_schema.sql:161`) y su `diff` puede llevar `name`/`user_agent`
  en claro. El paso 4.4 los anonimiza.

**Punto de control humano (paso 0):** confirmar la identidad y la voluntad de
borrar, decidir qué se borra (todo el sujeto vs. solo viajes), y **exportar
antes si procede** (§3) — tras borrar, ya no se puede reconstruir el bundle.
Registrar la decisión con fecha y operador.

### Paso 4.1 · Orden de borrado (por las claves ajenas)

`trips.driver_id` y `refuels.driver_id` son `NOT NULL REFERENCES users` **sin
`ON DELETE`** (`0001_initial_schema.sql:114,151`), así que el usuario no se
puede borrar hasta vaciar su historial. Orden correcto (cascadas automáticas
donde las hay):

```text
refuels (driver)           → manual
trips (driver)             → manual; borra en cascada trip_stops y trip_stop_docks
users (id)                 → cascada sessions (0001:47) y user_clients (0001:40)
```

### Paso 4.2 · La traba real: viajes cerrados son inmutables

El trigger `trips_closed_immutable` (`0001_initial_schema.sql:178-193,232-235`)
**impide `DELETE` de viajes cerrados por diseño** (ADR-007). Para el borrado
RGPD hay que desactivar temporalmente esos triggers **dentro de una única
transacción** (si la transacción falla, se restauran solos al hacer
rollback). Es una excepción consciente al principio de inmutabilidad: la
autoriza el operador, y así queda en el registro de la solicitud.

### Paso 4.3 · Script de borrado (transacción única)

```sql
BEGIN;

-- Excepción consciente a la inmutabilidad de viajes cerrados (RGPD).
ALTER TABLE trips            DISABLE TRIGGER trips_closed_immutable;
ALTER TABLE trip_stops       DISABLE TRIGGER trip_stops_closed_immutable;
ALTER TABLE trip_stop_docks  DISABLE TRIGGER trip_stop_docks_closed_immutable;

DELETE FROM refuels WHERE driver_id = 'UUID-DEL-USUARIO';
DELETE FROM trips   WHERE driver_id = 'UUID-DEL-USUARIO';
DELETE FROM users   WHERE id       = 'UUID-DEL-USUARIO';  -- cascada: sessions, user_clients

ALTER TABLE trips            ENABLE TRIGGER trips_closed_immutable;
ALTER TABLE trip_stops       ENABLE TRIGGER trip_stops_closed_immutable;
ALTER TABLE trip_stop_docks  ENABLE TRIGGER trip_stop_docks_closed_immutable;

COMMIT;
```

Si el borrado de `users` falla por una FK no prevista (p. ej. un nuevo
documento que referencie usuarios), la transacción entera revierte y los
triggers vuelven a estar activos: no se deja nada a medias.

**Alternativa recomendada cuando no se exige el borrado total:** _bloqueo con
mínimo dato_ — conservar solo el email cifrado (práctica reconocida: impide
re-registros y satisface la FK), vaciar el resto y desactivar. Es ejecutable
tal cual porque `email_enc`/`email_bidx` quedan intactos y las demás
columnas son anulables:

```sql
UPDATE users SET name = '( eliminado )', phone_enc = NULL, dni_enc = NULL, active = false
WHERE id = 'UUID-DEL-USUARIO';
```

(Con esta variante la fila y su email persisten: es una decisión del
responsable documentar esa retención mínima y su base legal. Para el borrado
completo usar la ruta `DELETE` del paso 4.3; probar en staging antes de
producción.)

### Paso 4.4 · Qué queda y cómo se anonimiza: `audit_log`

Tras el borrado quedan en `audit_log` las filas con `actor_id = uuid borrado`
y `entity_id` de sus viajes. Anonimizarlas:

```sql
-- Quitar el vínculo con el sujeto y cualquier dato personal del diff.
UPDATE audit_log
SET actor_id = NULL,
    diff = diff - 'name' - 'user_agent' - 'email'
WHERE actor_id = 'UUID-DEL-USUARIO';
```

(`entity_id` se conservan como identificadores opacos para la trazabilidad
técnica; el responsable puede valorar borrar también esas filas si su asesor
lo considera.) Nota: **el libro de idempotencia de `/sync` vive en estas
filas** (`mutation_id` en `diff`); quitar `mutation_id` del `diff` rompería
reintentos antiguos del outbox — por eso la consulta anterior no lo toca y
solo se purgan filas por antigüedad (§2).

### Paso 4.5 · Verificación posterior

```sql
SELECT count(*) FROM users   WHERE id = 'UUID-DEL-USUARIO';   -- 0
SELECT count(*) FROM trips   WHERE driver_id = 'UUID-DEL-USUARIO'; -- 0
SELECT count(*) FROM refuels WHERE driver_id = 'UUID-DEL-USUARIO'; -- 0
SELECT count(*) FROM sessions WHERE user_id = 'UUID-DEL-USUARIO'; -- 0
SELECT count(*) FROM audit_log WHERE actor_id = 'UUID-DEL-USUARIO'; -- 0
```

Y registrar: fecha, operador, alcance, entregas previas, copias pendientes
de caducar (30 días) y confirmación a la persona interesada.

## 5. Control humano y responsabilidades (resumen)

| Momento                     | Decisión humana obligatoria                                                                                      |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Solicitud de acceso/borrado | Verificar identidad y alcance; registrar la solicitud                                                            |
| Antes del borrado           | Decidir exportar (§3) y la variante (borrado total vs. des-apersonalización §4.3)                                |
| Paso 4.2                    | Autorizar la excepción a la inmutabilidad de viajes cerrados (queda registrada)                                  |
| Copias de seguridad         | Asumir/comunicar que el dato persiste hasta la caducidad de retención; caso extremo: restaurar-purgar cada copia |
| Retención (§2)              | El responsable confirma plazos con su asesor legal                                                               |
| Al final                    | Verificación §4.5 + comunicación a la persona interesada                                                         |

Estos procedimientos se ejecutan a mano y con registro; automatizarlos en
producto (endpoints de export/borrado autoservicio) es la recomendación P3.11
de `docs/security/AUDIT.md`.
