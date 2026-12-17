#!/bin/sh
#
# infra/backup/backup.sh — T-107 (TDD §9, §11): encrypted PostgreSQL backup.
#
# pg_dump piped into `age -r <recipient>`: the archive is encrypted with the
# recipient PUBLIC key, so this script NEVER needs the age private identity.
# The private key is used only by restore.sh and must live off the server.
#
# Configuration (env):
#   AGE_RECIPIENT        required. age public key ("age1…") or an ssh
#                        recipient ("ssh-ed25519 AAAA…").
#   DATABASE_URL         target connection. Takes precedence over PG* vars.
#   PGHOST/PGPORT/PGUSER/PGPASSWORD/PGDATABASE
#                        target connection when DATABASE_URL is unset.
#   BACKUP_DIR           default /backups. Must exist or be creatable.
#   RETENTION_DAYS       default 30. Files older than this are pruned.
#   PGDUMP_EXTRA_ARGS    extra pg_dump flags. Default: --no-owner
#                        --no-privileges (portable restore into any target).
#
# Output: <db>-YYYYMMDD-HHMMSS.sql.age (UTC timestamp), mode 0600.
# Exit codes: 0 ok; 1 configuration/precondition error; 2 dump/encrypt error.

set -eu
umask 077

msg() { printf 'backup: %s\n' "$*"; }
die() { printf 'backup: ERROR: %s\n' "$*" >&2; exit 1; }

BACKUP_DIR="${BACKUP_DIR:-/backups}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
PGDUMP_EXTRA_ARGS="${PGDUMP_EXTRA_ARGS:---no-owner --no-privileges}"

# ── checks ────────────────────────────────────────────────────────────────────
# The backup path must stay public-key-only: warn loudly if an identity is
# visible, and refuse a private key passed as recipient.
if [ -n "${AGE_IDENTITY:-}" ]; then
  msg "WARNING: AGE_IDENTITY is set but ignored: backups are public-key-only" >&2
fi
[ -n "${AGE_RECIPIENT:-}" ] || die "AGE_RECIPIENT is required (age public key)"
case "$AGE_RECIPIENT" in
  AGE-SECRET-KEY-*)
    die "AGE_RECIPIENT looks like a PRIVATE key; pass the public key (age1…)" ;;
esac

mkdir -p "$BACKUP_DIR"
[ -w "$BACKUP_DIR" ] || die "BACKUP_DIR '$BACKUP_DIR' is not writable"

case "$RETENTION_DAYS" in
  ''|*[!0-9]*) die "RETENTION_DAYS must be a non-negative integer" ;;
esac

# ── target connection and database name ───────────────────────────────────────
if [ -n "${DATABASE_URL:-}" ]; then
  # pg_dump accepts a connection string directly; never log it (credentials).
  DUMP_DB="$(printf '%s' "$DATABASE_URL" |
    sed -e 's|^[a-z][a-z0-9+.-]*://||' -e 's|^[^/]*/*||' -e 's|[?].*$||')"
  [ -n "$DUMP_DB" ] || die "DATABASE_URL has no database name"
else
  [ -n "${PGDATABASE:-}" ] || die "set DATABASE_URL or PGDATABASE (with PG* vars)"
  DUMP_DB="$PGDATABASE"
fi

SAFE_DB="$(printf '%s' "$DUMP_DB" | tr -c 'A-Za-z0-9._-' '_')"
BASE="$BACKUP_DIR/$SAFE_DB-$(date -u +%Y%m%d-%H%M%S)"
OUT="$BASE.sql.age"
N=1
while [ -e "$OUT" ]; do
  N=$((N + 1))
  OUT="$BASE-$N.sql.age"
done

# ── dump | encrypt (no plaintext on disk: connected through a FIFO) -----------
PIPE="$(mktemp -u "${TMPDIR:-/tmp}/buskplu-dump.XXXXXX")"
mkfifo "$PIPE"
DUMP_ERR="$(mktemp "${TMPDIR:-/tmp}/buskplu-dumperr.XXXXXX")"
trap 'rm -f "$PIPE" "$DUMP_ERR"' EXIT INT TERM

if [ -n "${DATABASE_URL:-}" ]; then
  # shellcheck disable=SC2086 — PGDUMP_EXTRA_ARGS is intentionally word-split.
  pg_dump $PGDUMP_EXTRA_ARGS -d "$DATABASE_URL" >"$PIPE" 2>"$DUMP_ERR" &
else
  # shellcheck disable=SC2086
  pg_dump $PGDUMP_EXTRA_ARGS >"$PIPE" 2>"$DUMP_ERR" &
fi
DUMP_PID=$!

AGE_RC=0
age -r "$AGE_RECIPIENT" <"$PIPE" >"$OUT" || AGE_RC=$?
DUMP_RC=0
wait "$DUMP_PID" || DUMP_RC=$?
DUMP_MSG="$(tail -n 1 "$DUMP_ERR" 2>/dev/null || true)"
rm -f "$DUMP_ERR" "$PIPE"

if [ "$DUMP_RC" -ne 0 ] || [ "$AGE_RC" -ne 0 ]; then
  rm -f "$OUT"
  die "dump/encrypt failed (pg_dump rc=$DUMP_RC: $DUMP_MSG; age rc=$AGE_RC); partial file removed"
fi
[ -s "$OUT" ] || { rm -f "$OUT"; die "empty dump; file removed"; }

# ── retention pruning ─────────────────────────────────────────────────────────
PRUNED=0
if [ "$RETENTION_DAYS" -gt 0 ]; then
  PRUNED="$(find "$BACKUP_DIR" -maxdepth 1 -type f \
    -name "$SAFE_DB-*.sql.age" -mmin "+$((RETENTION_DAYS * 1440))" -print -delete |
    grep -c . || true)"
fi

SIZE="$(du -h "$OUT" | cut -f1)"
msg "created $OUT ($SIZE) [db=$DUMP_DB]"
msg "retention: pruned $PRUNED file(s) older than $RETENTION_DAYS day(s)"
