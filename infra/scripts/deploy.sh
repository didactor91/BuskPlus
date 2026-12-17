# infra/scripts/deploy.sh — T-030 · despliegue en el servidor (TDD §11):
# `docker compose pull && docker compose up -d`. Las migraciones SIEMPRE
# corren antes de la nueva versión: `up -d` recrea el servicio `migrate` y
# `api` depende de que termine con éxito (service_completed_successfully).
#
# Uso:   bash scripts/deploy.sh            # despliegue normal (etiqueta rolling)
#        bash scripts/deploy.sh sha-abc1234  # rollback por etiqueta de imagen
#
# El rollback mueve la imagen y restaura el frontend estático previo
# (web-dist.prev -> web-dist): las migraciones SQL son solo hacia adelante;
# si una migración es incompatible con la versión anterior, restaura la
# copia de seguridad previa (docs/RUNBOOK.md §7, T-107).

set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -f .env ]; then
  echo "ERROR: falta infra/.env" >&2
  exit 1
fi

tag="${1:-}"
if [ -n "$tag" ]; then
  # Imagen base sin etiqueta a partir de BUSKPLU_API_IMAGE (p. ej.
  # ghcr.io/owner/buskplu-api:main → ghcr.io/owner/buskplu-api).
  base="$(grep -E '^BUSKPLU_API_IMAGE=' .env | head -1 | cut -d= -f2- | cut -d: -f1 || true)"
  if [ -z "$base" ]; then
    echo "ERROR: BUSKPLU_API_IMAGE no está definida en infra/.env" >&2
    exit 1
  fi
  echo "rollback: fijando imagen a ${base}:${tag}"
  if [ -d web-dist.prev ]; then
    rm -rf web-dist
    cp -a web-dist.prev web-dist
    echo "rollback: frontend restaurado desde web-dist.prev"
  else
    echo "aviso: sin web-dist.prev; se conserva el frontend actual" >&2
  fi
  BUSKPLU_API_IMAGE="${base}:${tag}" docker compose pull
  BUSKPLU_API_IMAGE="${base}:${tag}" docker compose up -d --remove-orphans
else
  docker compose pull
  docker compose up -d --remove-orphans
fi

docker compose ps
