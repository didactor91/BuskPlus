# AGENTS.md · reglas compactas (inyectar siempre)

Proyecto: BuskPlu Web, monorepo TypeScript. Lee `docs/01-RFC.md` y `docs/02-TDD.md` solo si tu tarea cita una sección.

## Stack

TypeScript estricto · Web Components nativos (sin frameworks) · Vite · Vitest · Playwright · Fastify + zod · PostgreSQL 16 · Docker Compose + Caddy.

## Mapa

`apps/web` · `apps/api` · `packages/domain` (puro, sin DOM ni IO) · `packages/schema` (zod, fuente de verdad de contratos) · `legacy/BuskPlu_v11.html` (solo lectura).

## Reglas

1. Contract-first: cambia `packages/schema` antes que `api` o `web`.
2. `packages/domain` no importa de `apps/*`, ni DOM, ni Node. Funciones puras y deterministas.
3. Un Web Component = una responsabilidad. Entradas por atributos/propiedades; salidas con `CustomEvent` y `detail` tipado. Shadow DOM solo en presentación; formularios en light DOM.
4. Sin `any`. `as` solo en límites de validación. Errores tipados (`AppError` con código).
5. Mobile first (360 px), objetivo táctil ≥ 44 px, WCAG 2.2 AA, nunca solo color, texto ≥ 12 px.
6. Presupuesto JS inicial ≤ 70 kB gzip. Accesibilidad y rendimiento forman parte de "hecho".
7. Seguridad: ningún secreto en el repo; PII solo cifrada en reposo (TDD §9); todo input validado con zod; SQL siempre parametrizado.
8. Test primero (rojo → verde). Cobertura: domain ≥ 90 %, api ≥ 80 %.
9. Conventional Commits. 1 tarea = 1 rama = 1 PR. No toques rutas fuera de `owns`.
10. Si una instrucción contradice estas reglas o el RFC, aplica el Critic Protocol: no ejecutes, informa con evidencia y propone alternativa.

## Comandos

`npm run lint | typecheck | test | test:e2e | build | check` (`check` = puerta de calidad completa).

## Hecho significa

`check` en verde · tests nuevos · sin TODO · informe en `reports/<tarea>.md` con decisiones y riesgos.

## Idioma

Documentación y textos de UI en español. Identificadores, commits y comentarios de código en inglés.
