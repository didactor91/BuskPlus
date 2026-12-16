#!/usr/bin/env bash
#
# infra/backup/test-restore.sh — T-107 quarterly restore drill (TDD §9, §11).
#
# Proves, in a CLEAN environment, end-to-end:
#   1. a throwaway age keypair is generated (never committed, never on any
#      long-lived server);
#   2. a clean PostgreSQL 16 container is migrated + seeded from the repo;
#   3. backup.sh produces a timestamped .sql.age file (public key only);
#   4. a SECOND clean PostgreSQL 16 container receives a full restore from
#      that encrypted file via restore.sh (private key, off-server only);
#   5. row counts of every public table match the source (93 stores);
#   6. restore.sh refuses a production-like target name without FORCE=1.
#
# Throwaway containers, network and temp dir use unique names and are
# removed on exit. Other running containers (e.g. buskplu-local-*) are
# never referenced or touched.
#
# Usage:
#   infra/backup/test-restore.sh
# Env overrides:
#   IMAGE_BACKUP (default buskplu/backup:t107-test)  runner image to build/use
#   IMAGE_API    (default buskplu/api:local)         image holding the
#                                                    migrate/seed CLI
#   PG_IMAGE     (default postgres:16-alpine)        throwaway DB engine

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
IMAGE_BACKUP="${IMAGE_BACKUP:-buskplu/backup:t107-test}"
IMAGE_API="${IMAGE_API:-buskplu/api:local}"
PG_IMAGE="${PG_IMAGE:-postgres:16-alpine}"

TAG="t107-$$"
SRC="buskplu-t107-src-$TAG"
DST="buskplu-t107-dst-$TAG"
NET="buskplu-t107-net-$TAG"

DB_USER="buskplu"
DB_PASS="t107-pass-$TAG"
DB_NAME="buskplu"
REST_USER="restore"
REST_PASS="t107-restore-$TAG"

TMP="$(mktemp -d /tmp/buskplu-t107.XXXXXX)"
BACKUPS="$TMP/backups"
mkdir -p "$BACKUPS"

step() { printf '\n=== %s ===\n' "$*"; }
fail() { printf 'FAIL: %s\n' "$*" >&2; exit 1; }

cleanup() {
  docker rm -f "$SRC" "$DST" >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
  rm -rf "$TMP"
}
trap cleanup EXIT

# --- 1. throwaway age keypair (in temp dir, never committed) ------------------
step "generating throwaway age keypair"
docker run --rm -v "$TMP:/k" "$PG_IMAGE" \
  sh -c 'apk add -q --no-cache age >/dev/null && age-keygen -o /k/age.key && chmod 0644 /k/age.key' >/dev/null
grep -q '^AGE-SECRET-KEY-' "$TMP/age.key" || fail "age keygen produced no secret key"
AGE_PUBLIC="$(grep -oi 'public key: age1[0-9a-z]*' "$TMP/age.key" | head -1 | cut -d' ' -f3)"
[ -n "$AGE_PUBLIC" ] || fail "could not extract age public key"
echo "public key: $AGE_PUBLIC (private key kept in $TMP, off any server)"

# --- 2. clean source PostgreSQL 16 + repo migrations and seeds ----------------
step "starting clean source PostgreSQL 16 ($SRC)"
docker network create "$NET" >/dev/null
docker run -d --name "$SRC" --network "$NET" \
  -e POSTGRES_USER="$DB_USER" -e POSTGRES_PASSWORD="$DB_PASS" \
  -e POSTGRES_DB="$DB_NAME" "$PG_IMAGE" >/dev/null
for _ in $(seq 1 60); do
  docker exec "$SRC" pg_isready -U "$DB_USER" -d "$DB_NAME" >/dev/null 2>&1 && break
  sleep 1
done
docker exec "$SRC" pg_isready -U "$DB_USER" -d "$DB_NAME" >/dev/null \
  || fail "source PostgreSQL never became ready"

step "applying repo migrations + seeds via migrate/seed CLI ($IMAGE_API)"
docker run --rm --network "$NET" \
  -e DATABASE_URL="postgres://$DB_USER:$DB_PASS@$SRC:5432/$DB_NAME" \
  -e RUN_SEEDS=1 \
  -v "$REPO_ROOT/apps/api/migrations:/app/apps/api/migrations:ro" \
  -v "$REPO_ROOT/apps/api/seeds:/app/apps/api/seeds:ro" \
  -w /app/apps/api "$IMAGE_API" node dist-cli/migrate-cli.js

# --- 3. build the backup runner image ----------------------------------------
step "building backup runner image ($IMAGE_BACKUP)"
docker build -t "$IMAGE_BACKUP" \
  -f "$REPO_ROOT/infra/backup/Dockerfile.backup" "$REPO_ROOT/infra/backup"

# --- 4. backup.sh with DATABASE_URL ------------------------------------------
step "running backup.sh (DATABASE_URL input)"
docker run --rm --network "$NET" \
  -e DATABASE_URL="postgres://$DB_USER:$DB_PASS@$SRC:5432/$DB_NAME" \
  -e AGE_RECIPIENT="$AGE_PUBLIC" -e BACKUP_DIR=/backups -e RETENTION_DAYS=30 \
  -v "$BACKUPS:/backups" "$IMAGE_BACKUP" backup.sh

BACKUP_FILE="$(ls "$BACKUPS" | grep -E "^${DB_NAME}-[0-9]{8}-[0-9]{6}\.sql\.age$" | head -1)"
[ -n "$BACKUP_FILE" ] || fail "no timestamped <db>-YYYYMMDD-HHMMSS.sql.age file produced"
echo "encrypted backup: $BACKUP_FILE"

# --- 5. backup.sh with PG* vars ----------------------------------------------
step "running backup.sh again (PG* vars input)"
docker run --rm --network "$NET" \
  -e PGHOST="$SRC" -e PGPORT=5432 -e PGUSER="$DB_USER" \
  -e PGPASSWORD="$DB_PASS" -e PGDATABASE="$DB_NAME" \
  -e AGE_RECIPIENT="$AGE_PUBLIC" -e BACKUP_DIR=/backups \
  -v "$BACKUPS:/backups" "$IMAGE_BACKUP" backup.sh
COUNT="$(ls "$BACKUPS" | wc -l)"
[ "$COUNT" -ge 2 ] || fail "PG*-vars backup did not produce a file"

# --- 6. backup.sh must reject a private key as recipient ---------------------
step "backup.sh must reject AGE-SECRET-KEY as recipient"
if docker run --rm --network "$NET" \
     -e DATABASE_URL="postgres://$DB_USER:$DB_PASS@$SRC:5432/$DB_NAME" \
     -e AGE_RECIPIENT="AGE-SECRET-KEY-BOGUS" -e BACKUP_DIR=/backups \
     -v "$BACKUPS:/backups" "$IMAGE_BACKUP" backup.sh >/dev/null 2>&1; then
  fail "backup.sh accepted a private key as AGE_RECIPIENT"
fi
echo "rejected as expected"

# --- 7. clean target PostgreSQL 16 (second container) ------------------------
step "starting second clean PostgreSQL 16 ($DST)"
docker run -d --name "$DST" --network "$NET" \
  -e POSTGRES_USER="$REST_USER" -e POSTGRES_PASSWORD="$REST_PASS" \
  -e POSTGRES_DB=postgres "$PG_IMAGE" >/dev/null
for _ in $(seq 1 60); do
  docker exec "$DST" pg_isready -U "$REST_USER" >/dev/null 2>&1 && break
  sleep 1
done
docker exec "$DST" pg_isready -U "$REST_USER" >/dev/null \
  || fail "target PostgreSQL never became ready"

RESTORE_ENV=(
  docker run --rm --network "$NET"
  -e PGHOST="$DST" -e PGPORT=5432 -e PGUSER="$REST_USER"
  -e PGPASSWORD="$REST_PASS" -e AGE_IDENTITY=/k/age.key
  -v "$TMP:/k:ro" -v "$BACKUPS:/backups:ro"
)

# --- 8. restore.sh must refuse a production-like name without FORCE ----------
step "restore.sh must refuse production-like target 'buskplu' without FORCE"
if docker run --rm --network "$NET" \
     -e PGHOST="$DST" -e PGPORT=5432 -e PGUSER="$REST_USER" \
     -e PGPASSWORD="$REST_PASS" -e AGE_IDENTITY=/k/age.key \
     -v "$TMP:/k:ro" -v "$BACKUPS:/backups:ro" \
     "$IMAGE_BACKUP" restore.sh "/backups/$BACKUP_FILE" "$DB_NAME" \
     >"$TMP/refusal.out" 2>&1; then
  fail "restore.sh ran against production-like name without FORCE=1"
fi
grep -q "FORCE" "$TMP/refusal.out" \
  || fail "refusal message does not mention FORCE (got: $(cat "$TMP/refusal.out"))"
echo "refused as expected: $(cat "$TMP/refusal.out")"

# --- 9. restore into a clean database ----------------------------------------
step "restoring $BACKUP_FILE into clean db 'buskplu_restored'"
docker run --rm --network "$NET" \
  -e PGHOST="$DST" -e PGPORT=5432 -e PGUSER="$REST_USER" \
  -e PGPASSWORD="$REST_PASS" -e AGE_IDENTITY=/k/age.key \
  -v "$TMP:/k:ro" -v "$BACKUPS:/backups:ro" \
  "$IMAGE_BACKUP" restore.sh "/backups/$BACKUP_FILE" buskplu_restored

# --- 10. row counts: source vs restored --------------------------------------
step "comparing row counts (source vs restored)"
TABLES="$(docker exec "$SRC" psql -U "$DB_USER" -d "$DB_NAME" -tAc \
  "SELECT string_agg(table_name, ' ' ORDER BY table_name)
     FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'")"
[ -n "$TABLES" ] || fail "no tables found in source database"
SQL=""
for t in $TABLES; do
  SQL="${SQL:+$SQL UNION ALL }SELECT '$t' AS t, count(*)::int AS n FROM \"$t\""
done
SQL="$SQL ORDER BY 1"

docker exec "$SRC" psql -U "$DB_USER" -d "$DB_NAME" -tA -c "$SQL" >"$TMP/src-counts.txt"
docker exec "$DST" psql -U "$REST_USER" -d buskplu_restored -tA -c "$SQL" \
  >"$TMP/dst-counts.txt"

echo "--- source row counts ---"
cat "$TMP/src-counts.txt"
echo "--- diff source vs restored ---"
if diff -u "$TMP/src-counts.txt" "$TMP/dst-counts.txt"; then
  echo "row counts identical"
else
  fail "restored row counts differ from source"
fi

STORES="$(awk -F'|' '$1 == " stores " || $1 ~ /^ *stores *$/ {print $2}' "$TMP/dst-counts.txt" | tr -d ' ')"
[ "$STORES" = "93" ] || fail "expected 93 stores in restored db, got: '$STORES'"
echo "stores restored: $STORES (expected 93) OK"

# --- 11. FORCE=1 explicitly overrides the production-name guard --------------
step "restore.sh with FORCE=1 into prod-like name 'buskplu_prod'"
docker run --rm --network "$NET" \
  -e PGHOST="$DST" -e PGPORT=5432 -e PGUSER="$REST_USER" \
  -e PGPASSWORD="$REST_PASS" -e AGE_IDENTITY=/k/age.key -e FORCE=1 \
  -v "$TMP:/k:ro" -v "$BACKUPS:/backups:ro" \
  "$IMAGE_BACKUP" restore.sh "/backups/$BACKUP_FILE" buskplu_prod >/dev/null
STORES_FORCE="$(docker exec "$DST" psql -U "$REST_USER" -d buskplu_prod -tAc \
  "SELECT count(*)::int FROM stores")"
[ "$STORES_FORCE" = "93" ] || fail "FORCE restore did not produce 93 stores"
echo "FORCE=1 restore verified (stores=$STORES_FORCE)"

# --- summary ------------------------------------------------------------------
step "RESULT"
ls -l "$BACKUPS"
echo "PASS: encrypted backup + clean-environment restore verified (T-107)"
