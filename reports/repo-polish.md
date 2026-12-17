# Informe · limpieza y pulido del repositorio

- **Rama**: `chore/polish-repo` (sobre `main` tras el formateo de #21)
- **Estado**: verificación local completa en verde; pendiente de CI/revisión y merge

## Qué se hizo

1. **Limpieza de ramas y artefactos**: eliminadas las ramas locales y remotas
   de los intentos de entrega por slices (todo su contenido está en `main`) y
   los artefactos ignorados de build/cobertura.
2. **Formateo**: todo el repositorio pasa `npx prettier --check .` (PR #21 para
   los 155 ficheros de riesgo medio; este PR formatea los 19 ficheros restantes
   de auth, workflows y docs de seguridad/agentes).
3. **Workflow de despliegue** (`deploy.yml`):
   - añadido `npm ci` antes de `npm run check` en el job `build` (fallaba con
     exit 127 en cada push a `main` por falta de dependencias);
   - el job `deploy` solo corre en push a `main` con la variable de repositorio
     `DEPLOY_ENABLED=true`, o siempre con `workflow_dispatch` (manual/rollback);
   - validación del formato `sha-<hash>` de `rollback_image_tag` y comillas en
     el paso a `scripts/deploy.sh` (evita inyección de shell en el dispatch);
   - `docs/RUNBOOK.md` §6 documenta la activación y el `npm ci`.
4. **Documentación y metadatos**:
   - `README.md` reescrito para la plataforma entregada (estructura, comandos,
     CI, despliegue, datos reales, seguimiento y licencia);
   - `LICENSE` MIT (2026 Didac T) y `.nvmrc` con Node 22;
   - `odd/tasks/chained-review-delivery.md` cerrado con el estado final de la
     entrega por slices (17/17 en `main`, `65ffecd`);
   - metadatos de GitHub (descripción, topics y homepage) actualizados.

## Decisiones

- **D1 · Formateo en dos PRs**: el formateo completo (174 ficheros, 556 KB de
  patch) superaba el presupuesto de revisión nativa al incluir rutas de riesgo
  alto (auth, workflows, docs de seguridad). Se separó en un PR de riesgo medio
  (#21, sin revisión nativa por `reviewDue: false`) y este PR con el resto.
- **D2 · Despliegue opt-in**: sin secretos/entorno configurados, `deploy` falla
  en cada push; con `DEPLOY_ENABLED` como variable de repositorio el pipeline
  queda verde por defecto y el despliegue se activa explícitamente, manteniendo
  `workflow_dispatch` para despliegue manual y rollback.
- **D3 · Pages**: sigue sirviendo el build legacy de `main` (demo estática); la
  plataforma nueva (PWA + API) se sirve en el servidor propio vía Caddy.

## Riesgos residuales

- El despliegue en el servidor propio requiere configurar `infra/.env`, los
  secrets `DEPLOY_*`, el environment `production` con revisor y la variable
  `DEPLOY_ENABLED=true`.
- El rollback de frontend usa una única instantánea (`web-dist.prev`); un
  rollback a una etiqueta anterior a la última despliegue restaura el frontend
  inmediatamente previo, no el de esa etiqueta (documentado como seguimiento).
- Los avisos informativos de las revisiones nativas de los slices (por ejemplo
  `updateClient`/`updateTruck` sin mapear conflicto único a 409, límites del
  rate limiter en memoria, CSRF generado en cliente) quedan como trabajo futuro
  fuera del alcance de esta limpieza.

## Verificación

- `npm run check` local → exit 0.
- `npx prettier --check .` → todos los ficheros formateados.
- `bash -n infra/scripts/deploy.sh` → sintaxis correcta.
- CI del PR (check + audit con PostgreSQL 16 y Lighthouse en mediana de 3).
