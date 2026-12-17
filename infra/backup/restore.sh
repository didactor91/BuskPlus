#!/bin/sh
#
# infra/backup/restore.sh — T-107 (TDD §9, §11): encrypted restore.
#
# Decrypts a backup produced by backup.sh with the age PRIVATE identity and
# restores it into a target database. The private key must live OFF the
# server (laptop, USB, password manager); it is handed to the container only
# for the duration of this run.
#
# Usage (inside the runner image):
#   restore.sh <backup>.sql.age [<target-db>]
#
# Target connection (env):
#   DATABASE_URL           full URL of the target database (its own db name
#                          is used). Cannot be combined with <target-db>.
#   PGHOST/PGPORT/PGUSER/PGPASSWORD + <target-db>
#                          connection to the target server by PG* vars.
#   AGE_IDENTITY           required: path of the age PRIVATE key file.
#
# Human control point: if the target database name looks like production
# (buskplu, or contains prod/production/live, case-insensitive), the script
# refuses to run unless FORCE=1 is explicitly set.
#
# Exit codes: 0 ok; 1 configuration/precondition/guard error; 2 restore error.

set -euo pipefail
umask 077

msg() { printf 'restore: %s\n' "$*"; }
die() { printf 'restore: ERROR: %s\n' "$*" >&2; exit 1; }

usage() {
  printf 'usage: restore.sh <backup>.sql.age [<target-db>]\n' >&2
  printf '  target = DATABASE_URL, or PG* vars + <target-db>\n' >&2
  printf '  AGE_IDENTITY must point to the age PRIVATE key (kept off the server)\n' >&2
}

[ "$#" -ge 1 ] || { usage; exit 1; }
FILE="$1"
case "$FILE" in
  *.sql.age) ;;
  *) die "expected a *.sql.age file, got: $FILE" ;;
esac
[ -r "$FILE" ] || die "backup file not readable: $FILE"

: "${AGE_IDENTITY:?set AGE_IDENTITY to the path of the age PRIVATE key}"
[ -r "$AGE_IDENTITY" ] || die "age identity not readable: $AGE_IDENTITY"

# ── target database name ───────────────────────────────────────────────────────
TARGET_DB=""
if [ -n "${DATABASE_URL:-}" ]; then
  [ "$#" -le 1 ] || die "pass either DATABASE_URL or a <target-db> argument, not both"
  TARGET_DB="$(printf '%s' "$DATABASE_URL" |
    sed -e 's|^[a-z][a-z0-9+.-]*://||' -e 's|^[^/]*/*||' -e 's|[?].*$||')"
  [ -n "$TARGET_DB" ] || die "DATABASE_URL has no database name"
  ROOT_URL="$(printf '%s' "$DATABASE_URL" |
    sed -e 's|^\([a-z][a-z0-9+.-]*://[^/]*\)/.*|\1/postgres|')"
else
  [ "$#" -ge 2 ] || { usage; exit 1; }
  TARGET_DB="$2"
  ROOT_URL=""
fi
case "$TARGET_DB" in
  *[!A-Za-z0-9_]*) die "target db name must match [A-Za-z0-9_]+, got: $TARGET_DB" ;;
esac

# ── human control point: production-name guard ────────────────────────────────
LOWER_DB="$(printf '%s' "$TARGET_DB" | tr '[:upper:]' '[:lower:]')"
case "$LOWER_DB" in
  buskplu|*prod*|*live*)
    if [ "${FORCE:-0}" != "1" ]; then
      printf 'restore: REFUSED: target "%s" looks like a production database.\n' \
        "$TARGET_DB" >&2
      printf 'restore: restore over production is a human decision: re-run with FORCE=1 to override.\n' >&2
      exit 1
    fi
    msg "WARNING: FORCE=1: overwriting production-like target '$TARGET_DB' on purpose" >&2
    ;;
esac

# ── create the target database if it does not exist ───────────────────────────
SQL_DB_NAME="$(printf '%s' "$TARGET_DB" | sed "s/'/''/g")"
if [ -n "$ROOT_URL" ]; then
  EXISTS="$(psql "$ROOT_URL" -tAc \
    "SELECT 1 FROM pg_database WHERE datname = '$SQL_DB_NAME'")"
else
  EXISTS="$(psql -d postgres -tAc \
    "SELECT 1 FROM pg_database WHERE datname = '$SQL_DB_NAME'")"
fi
if [ "$EXISTS" != "1" ]; then
  if [ -n "$ROOT_URL" ]; then
    psql "$ROOT_URL" -q -c "CREATE DATABASE \"$TARGET_DB\""
  else
    psql -d postgres -q -c "CREATE DATABASE \"$TARGET_DB\""
  fi
  msg "created database $TARGET_DB"
fi

# ── decrypt in a stream straight into psql (no plaintext dump on disk) ────────
if [ -n "$ROOT_URL" ]; then
  age -d -i "$AGE_IDENTITY" "$FILE" | psql -v ON_ERROR_STOP=1 -1 -q "$DATABASE_URL" >/dev/null
else
  age -d -i "$AGE_IDENTITY" "$FILE" | psql -v ON_ERROR_STOP=1 -1 -q -d "$TARGET_DB" >/dev/null
fi

msg "restored $FILE into $TARGET_DB"
