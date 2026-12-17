# infra/scripts/preflight.sh — T-030: preflight del despliegue. Ejecutar en el
# servidor desde infra/ (el workflow deploy lo lanza antes de tocar servicios):
#   bash scripts/preflight.sh
# Falla ruidosamente sin arrancar ni parar nada si falta configuración; es una
# de las redes de seguridad del punto de control humano (docs/RUNBOOK.md §3).

set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -f .env ]; then
  echo "ERROR: falta infra/.env (copiar env.example y rellenar con valores reales)" >&2
  exit 1
fi
# shellcheck disable=SC1091
. .env

case "${COMPOSE_PROFILES:-}" in
  *standalone*)
    if [ ! -f caddy/sites/buskplu.caddy ]; then
      echo "ERROR: falta caddy/sites/buskplu.caddy — cp caddy/sites/buskplu.caddy.example caddy/sites/buskplu.caddy" >&2
      exit 1
    fi
    if [ -z "${BUSKPLU_DOMAIN:-}" ]; then
      echo "ERROR: define BUSKPLU_DOMAIN en infra/.env" >&2
      exit 1
    fi
    ;;
esac

# Valida la interpolación del compose con el .env real del servidor
# (incluye COMPOSE_FILE/COMPOSE_PROFILES del modo en uso).
docker compose config --quiet
echo "pre-flight OK"
