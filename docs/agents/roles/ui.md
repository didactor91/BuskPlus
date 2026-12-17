# Lente: ui

Aplica a `apps/web`.

- Web Components nativos con `BaseElement`; una responsabilidad por componente; eventos `CustomEvent` tipados.
- Light DOM en formularios, Shadow DOM solo en presentación. Escapar siempre los datos al pintar.
- Mobile first 360 px; objetivos ≥ 44 px; foco visible; no solo color; texto ≥ 12 px; `prefers-reduced-motion`.
- Cada acción que abre otra app (`tel:`, mapas) funciona como enlace real; en iOS usar Apple Maps.
- Entrega: componente, prueba de teclado, estados vacío/error/carga, e2e del flujo.
