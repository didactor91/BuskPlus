# Lente: domain

Aplica a `packages/domain`. Fuente: `docs/03-DOMAIN-PLANNER-SPEC.md`.

- Funciones puras y deterministas; nada de DOM, Node, fechas ni aleatoriedad internas.
- Tests primero con los casos dorados de la spec §7 y propiedades con fast-check.
- La instalación es un dato (`Facility`), no una constante.
- Trampas: orden estable de empates, equilibrio de columnas ±1, G siempre al final salvo viajes internos, C antes de F con hielo.
- Entrega: tipos exportados, API pública documentada con TSDoc, cobertura ≥ 90 %.
