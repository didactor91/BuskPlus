# Especificación del dominio · parser y planificador de carga

Fuente de comportamiento: `legacy/BuskPlu_v11.html` (funciones `parse`, `lneeds`, `lcalc`, `grp`, `sim`). Esta especificación manda; el HTML es referencia.

## 1. Tipos y muelles

Tipos base: `S` seco, `V` verdura, `C` carne, `P` pescado, `RC` recogida (no pasa por muelle). `T` = S+V+C+P. `F` = P+V+C. `CH` (charcutería) sin muelle asignado: se ignora y se avisa.

| Tipo | Muelles                                                 |
| ---- | ------------------------------------------------------- |
| S    | A (seco abajo: pesados) y B (seco arriba) siempre ambos |
| V    | E                                                       |
| C    | F                                                       |
| P    | C                                                       |

Muelles restantes: `D` descarga (vacíos, neveras), `G` oficina (Deca de envío: nº de tiendas y de carros).

## 2. Instalación como dato

La plataforma se modela como un camino en C invertida sin carril izquierdo (el bloque central toca la pared). La distancia entre dos puntos es `|pos_a − pos_b|` en metros a lo largo del camino.

```json
{
  "id": "supsa",
  "entry": 160,
  "docks": { "D": 0, "E": 25, "C": 40, "G": 85, "B": 90, "A": 230, "F": 430 }
}
```

De D o E a F siempre se pasa por delante de A. Las dos entradas están separadas 25 m; el cálculo usa una sola (`entry`).

## 3. Gramática del viaje

Texto: `17 + 48 (V) + A0 + 31 (T)`. IDs de 1 o 2 caracteres alfanuméricos (`9` equivale a `09`). Un grupo `(tipos)` se aplica a todos los IDs anteriores aún sin tipo. Dentro del grupo, tipos separados por `+` (`(S+V)`). `RC` marca el ID siguiente como recogida. Palabras largas (`MANDO`, `V-MANDOS`) se ignoran. Un ID debe existir en el catálogo de tiendas; si no, se descarta y se informa.

Ejemplos: `28 (V) + 19 (T)` → 28:V, 19:T · `65 + 23 (S) + RC 22` → 65:S, 23:S, 22:recogida.

## 4. Entradas del planificador

- `stops[]` en orden de reparto, cada una con sus tipos y `carts[dock]` (enteros ≥ 0).
- `capacity`: 30 (3×10) o 34 (girados: columnas 12/11/11).
- `withEmpties`: pasar primero por D. Por defecto verdadero salvo en el primer viaje del turno.
- `ice`: cargar hielo en C y dejarlo en F (C antes que F).
- Viajes internos: `neveras` = D → F; `hielo` sin tiendas = C → F. Ninguno pasa por G ni por D (salvo neveras, que empieza en D).

## 5. Reglas

1. Cada muelle se visita una sola vez. D primero si hay vacíos. G siempre el último, salvo en viajes internos.
2. El camión tiene 3 columnas que se descargan por detrás (pilas). Dentro de una columna, la tienda que se reparte más tarde va más al fondo. Cada columna es compatible si, leída de delante atrás, el índice de reparto es no creciente.
3. Las columnas deben quedar con el mismo número de carros (cincha de pared a pared). Diferencia máxima de 1. Si el total supera la capacidad, el sobrante se informa.
4. Se evalúan todas las permutaciones de muelles necesarios (máximo 5! = 120) × reparto de remanentes × 3 estrategias de asignación: mejor ajuste, mayor hueco y grupos por tienda.
5. Vacíos: en cada parada se sacan los carros de la tienda y se cargan tantos vacíos como se dejan. Van a la columna sin carros pendientes o, si no hay, a la que se descarga más tarde. Cada vacío que estorba cuenta como "vacío a mover".
6. Criterio lexicográfico, de mayor a menor prioridad: sobrantes → carros bloqueados → vacíos a mover → metros → muelle A lo antes posible.
7. Determinismo: a igualdad de clave se mantiene el primer candidato.

## 6. Salida

`{ order: Dock[], meters: number, columns: Cart[][], blocked: number, over: number, emptyMoves: number, deliverySteps: { stop, outFrom: number[], movedEmpties: number, putEmpties: [col, n][] }[] }`

## 7. Casos de referencia (tests dorados)

Distancias con `entry = 160` y las posiciones de §2:

| Caso                                   | Resultado          |
| -------------------------------------- | ------------------ |
| Orden D,E,C,A,F,B,G con vacíos         | 1010 m             |
| Orden D,A,E,F,B,G con vacíos           | 1420 m             |
| Solo carne sin vacíos (F, G)           | 690 m              |
| Hielo sin tiendas: C → F               | 780 m              |
| Viaje de neveras: D → F                | 860 m              |
| Con hielo y tiendas, sin vacíos: C,F,G | 930 m              |
| Distancia D → F                        | 430 m (pasa por A) |

Propiedades (fast-check): suma de carros conservada · columnas dentro de capacidad y equilibradas (±1) · si `blocked = 0` la simulación de reparto nunca saca carros de otra tienda para llegar a una · el resultado no cambia al repetir la llamada.

Caso funcional `17 + 48 (V) + A0 + 31 (T)`: debe necesitar los muelles A, B, C, E, F; con 2 carros por muelle y capacidad 30 debe repartirse sin carros bloqueados.

## 8. Límites conocidos y preguntas

- Un camión aculado en A podría bloquear el paso a F: no modelado; pendiente de confirmar.
- Las distancias son estimaciones del conductor. Medir y ajustar en `facilities.docks`.
- Cantidad de hielo y de neveras: no ocupan columnas en esta versión.
- Mismo número de vacíos que de carros dejados; el conductor puede cargar más.
