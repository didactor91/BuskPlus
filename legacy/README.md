# legacy

Copia de referencia de BuskPlu v11 (`BuskPlu_v11.html`, solo lectura).

El HTML incrusta el dataset de tiendas en `<script type="application/json" id="data">`
(93 registros con `shop_id`, nombre, dirección, coordenadas, teléfono, horario y `has_wifi`).
Las funciones de dominio (`parse`, `lneeds`, `lcalc`, `grp`, `sim`) son la referencia de
comportamiento de `docs/03-DOMAIN-PLANNER-SPEC.md`.

## Origen de los datos

Los datos de tiendas son públicos y proceden de la web de Plusfresc, que expone el detalle
de cada tienda en JSON:

- `https://www.plusfresc.cat/wp-json/plusfresc-api/v1/shop-details/<id>`

El HTML incrusta una instantánea de esos datos.
