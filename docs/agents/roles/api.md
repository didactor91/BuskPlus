# Lente: api

Aplica a `apps/api`.

- Capas routes → services → repos. Validar entrada y salida con `packages/schema`.
- Autorización por rol y por propiedad del recurso en cada ruta; probar el caso denegado.
- Errores `problem+json` con código estable. SQL parametrizado. Sin lógica en rutas.
- Escrituras idempotentes con clave de cliente; registrar en `audit_log`.
- Entrega: tests de integración con PostgreSQL real, contrato actualizado.
