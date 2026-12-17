# Seeds

Datos de siembra idempotentes (TDD §12). Los aplica el seed runner de
`apps/api/src/db/seed.ts` después de las migraciones.

## `stores.json`

Catálogo real de las 93 tiendas PlusFresc (S4), extraído una sola vez del
bloque `<script type="application/json" id="data">` de
`legacy/BuskPlu_v11.html` (solo lectura). Cada tienda conserva los datos
reales: `shopCode`, `name`, `address`, `city` (derivada de la línea con
código postal de la dirección), `lat`, `lng`, `phone`, `opening` y `hasWifi`.

Extracción usada (Node 22, desde la raíz del repositorio):

```js
const html = fs.readFileSync('legacy/BuskPlu_v11.html', 'utf8');
const match = html.match(/<script type="application\/json" id="data">\s*([\s\S]*?)<\/script>/);
const raw = JSON.parse(match[1]); // { total_shops: 93, shops: [...] }
```

Normalización aplicada: CRLF → LF en `address`; `city` derivada de la
primera línea que empieza por 5 dígitos (`25007 LLEIDA` → `LLEIDA`), nula
si no existe. Ningún otro campo se altera.

La siembra es idempotente: `INSERT … ON CONFLICT (client_id, shop_code)
DO NOTHING`, así que una segunda ejecución no duplica ni altera filas.
