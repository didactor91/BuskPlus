# legacy

Copia de referencia de BuskPlu v11 (`BuskPlu_v11.html`, solo lectura).

El dataset de tiendas incrustado en el HTML (`<script type="application/json" id="data">`)
fue sustituido por datos sintéticos de demostración para poder versionar el repositorio:
los 93 registros conservan `shop_id`, `has_wifi` y la estructura de campos, mientras que
nombre, dirección, coordenadas, teléfono y horario son ficticios. La marca visible se
neutralizó (`Tiendas demo`).

Las funciones de dominio (`parse`, `lneeds`, `lcalc`, `grp`, `sim`) no se tocaron y siguen
siendo la referencia de comportamiento de `docs/03-DOMAIN-PLANNER-SPEC.md`.
