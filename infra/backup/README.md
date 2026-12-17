# Copias de seguridad cifradas con `age` (T-107 · TDD §9, §11)

`pg_dump` cifrado con `age` y retención de 30 días. Diseño clave:

- **`backup.sh` solo usa la clave PÚBLICA** (`AGE_RECIPIENT`): generar una
  copia nunca requiere la clave privada.
- **La clave PRIVADA vive fuera del servidor** (portátil, USB cifrado o
  gestor de secretos). Solo se monta en el contenedor durante una
  restauración (`AGE_IDENTITY_HOST`), nunca se copia al servidor y jamás se
  commitea.
- **Restaurar sobre producción es una decisión humana**: si el nombre de la
  base destino parece producción (`buskplu`, o contiene `prod`/`production`/
  `live`), `restore.sh` se niega salvo `FORCE=1` explícito.
- Los ficheros generados son `<db>-AAAAMMDD-HHMMSS.sql.age` (sello UTC,
  `chmod 0600`, `umask 077`); en el directorio de copias no aparece jamás
  plaintext.

## Imagen y un solo comando

Imagen pequeña (cliente PostgreSQL 16 + `age`, sin motor de BD):

```sh
cd infra
docker build -t buskplu/backup:local -f backup/Dockerfile.backup backup
```

Copia diaria — una orden (usa `infra/.env`: `DATABASE_URL`,
`AGE_RECIPIENT`, `RETENTION_DAYS`; escribe en `./backups` o
`BACKUP_HOST_DIR`):

```sh
cd infra
docker compose -f docker-compose.backup.yml run --rm backup
```

Alternativa sin compose (red de la pila principal como externa):

```sh
docker run --rm --network buskplu_backend \
  -e DATABASE_URL="postgres://…" -e AGE_RECIPIENT="age1…" \
  -e BACKUP_DIR=/backups -v ./backups:/backups \
  buskplu/backup:local backup.sh
```

## Variables de entorno

| Variable                                     | Script                 | Valor                                                                                          |
| -------------------------------------------- | ---------------------- | ---------------------------------------------------------------------------------------------- |
| `AGE_RECIPIENT`                              | backup.sh              | **Obligatoria.** Clave pública `age1…` (o `ssh-ed25519 …`). Una clave privada se rechaza.      |
| `DATABASE_URL`                               | backup.sh / restore.sh | Conexión destino/origen. Tiene prioridad sobre `PG*`.                                          |
| `PGHOST/PGPORT/PGUSER/PGPASSWORD/PGDATABASE` | backup.sh / restore.sh | Conexión alternativa a `DATABASE_URL` (`PGDATABASE` para el dump; en restore + `<target-db>`). |
| `BACKUP_DIR`                                 | backup.sh              | Default `/backups`.                                                                            |
| `RETENTION_DAYS`                             | backup.sh              | Default `30`. `0` desactiva el podado.                                                         |
| `PGDUMP_EXTRA_ARGS`                          | backup.sh              | Flags extra de `pg_dump`. Default `--no-owner --no-privileges` (restauración portable).        |
| `AGE_IDENTITY`                               | restore.sh             | **Obligatoria.** Ruta de la clave PRIVADA (fichero `age.key`).                                 |
| `FORCE`                                      | restore.sh             | `1` = autorización explícita del operador para un nombre tipo producción.                      |

En `infra/.env` (fuera del repo) añadir:

```
AGE_RECIPIENT=age1…          # solo la PÚBLICA
RETENTION_DAYS=30            # opcional
# BACKUP_HOST_DIR=/srv/buskplu/backups   # opcional: otra ruta del host
```

## Custodia de claves (regla de alojamiento)

1. Generar el par FUERA del servidor (portátil del operador):
   `age-keygen -o age.key` → el fichero contiene la clave privada y un
   comentario `# public key: age1…`.
2. Al servidor SOLO la pública: `AGE_RECIPIENT=age1…` en `infra/.env`.
3. La privada `age.key` se guarda en el gestor de secretos / USB cifrado
   del operador, con al menos una copia fuera del servidor. Sin ella, las
   copias son datos basura: es el único punto de fallo del sistema.
4. Nada de esto entra en el repo ni en `infra/env.example` con valores
   reales (no hay secretos en ficheros del repo).

## Programación (host cron o systemd timer)

El `compose` de copias se lanza desde el HOST con cron/timer (ejemplo
03:00 UTC diario):

```cron
0 3 * * * cd /srv/buskplu/infra && docker compose -f docker-compose.backup.yml run --rm backup >> /var/log/buskplu-backup.log 2>&1
```

systemd timer equivalente (`/etc/systemd/system/buskplu-backup.service` +
`.timer`, con `OnCalendar=*-*-* 03:00:00 UTC` y `WorkingDirectory=/srv/buskplu/infra`,
`ExecStart=docker compose -f docker-compose.backup.yml run --rm backup`).

Las copias se replican además FUERA del servidor (rsync/rclone/S3) tras
cada ejecución: la retención local de 30 días no sustituye a la copia
externa.

## Restauración

```sh
cd infra
AGE_IDENTITY_HOST=/ruta/off-server/age.key \
  docker compose -f docker-compose.backup.yml run --rm restore \
  /backups/<db>-AAAAMMDD-HHMMSS.sql.age buskplu_restored
```

- Crea la base destino si no existe y restaura en una única transacción
  (`ON_ERROR_STOP`, `--single-transaction`).
- Con `DATABASE_URL` en el entorno, esa URL es el destino (y el nombre de
  base sale de la URL; no se pasa argumento).
- **Guardia de producción**: nombre `buskplu` o que contenga
  `prod`/`production`/`live` (mayúsculas incluidas) → se niega. Tras una
  decisión explícita y consciente: `FORCE=1` (se registrará un WARNING).
- Comprobar después: recuentos de filas por tabla (`stores` = 93 con las
  semillas reales) frente al origen.

## Ejercicio trimestral de restauración (obligatorio, TDD §9)

Ejecutar el ejercicio completo en entorno LIMPIO — contenedores
desechables propios, no toca la pila en marcha —:

```sh
infra/backup/test-restore.sh          # genera claves, origen, copia, destino limpio y compara recuentos
```

Checklist:

1. `infra/backup/test-restore.sh` termina con `PASS` (recuentos idénticos
   origen/restauración, `stores = 93`, guardia de producción probada).
2. En producción: restaurar la copia más reciente del MES en curso en una
   base temporal del servidor (nombre `buskplu_restored_YYYYQn`) y verificar
   recuentos (`SELECT count(*) FROM stores` = 93 u otro esperado).
3. Confirmar que la clave privada usada es la vigente y que sigue FUERA del
   servidor (solo se montó para la restauración).
4. Confirmar que la copia externa (rsync/rclone/S3) es reciente y legible.
5. Registrar fecha, operador y resultado del ejercicio; si falla, corregir
   y repetir ANTES de volver a necesitarla.

## Retención

- Local: 30 días (`RETENTION_DAYS`); el podado solo toca ficheros
  `<db>-*.sql.age` del propio `BACKUP_DIR`.
- Externa: regla del operador (mínimo recomendado: 30 días completos +
  copia mensual retenida un año).
