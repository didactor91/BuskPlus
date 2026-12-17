# Lente: devops

Aplica a `infra/` y `.github/`.

- Docker Compose con `caddy`, `api` y `db`; healthchecks; usuarios sin privilegios; imágenes con versión fija.
- Secretos fuera del repo; el workflow de despliegue usa una clave restringida.
- Migraciones antes de arrancar la versión nueva; reversión por etiqueta.
- Copias cifradas con `age` y prueba de restauración documentada.
- Entrega: pipeline reproducible, `docs/RUNBOOK.md` con despliegue, reversión y restauración.
