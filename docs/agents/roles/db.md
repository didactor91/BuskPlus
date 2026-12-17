# Lente: db

Aplica a `apps/api/migrations` y repos.

- Migraciones SQL numeradas, hacia delante; cada una probada sobre una BD limpia y sobre la anterior.
- Restricciones en la BD (CHECK, FK, índices únicos parciales), no solo en código.
- Nada destructivo sin punto de control humano. Documentar el plan de reversión.
- Columnas cifradas como `bytea` con sufijo `_enc` y `_bidx` para índice ciego.
- Entrega: migración, semillas desde `legacy`, tests de restricciones.
